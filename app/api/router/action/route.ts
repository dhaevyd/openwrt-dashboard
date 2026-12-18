import { invalidateRouterAuth, ubus } from "@/lib/router";
import { setRouterPassword } from "@/lib/router-credentials";
import { requireDashboardPassword } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";

// rpcd answers `uci apply` with UBUS_STATUS_NOT_FOUND when nothing is left staged
// (the commit already wrote /etc/config) — that is not an error for us.
async function uciApply() {
  return ubus("uci", "apply", { rollback: false }).catch(() => null);
}

export async function POST(req: NextRequest) {
  const { action, params = {} } = await req.json();

  try {
    let result;
    switch (action) {
      case "reboot": {
        const dashboardPassword =
          (typeof params.dashboardPassword === "string" ? params.dashboardPassword : "") ||
          req.headers.get("x-dashboard-password") ||
          "";
        if (!(await requireDashboardPassword(dashboardPassword))) {
          return NextResponse.json({ error: "Dashboard password required to reboot the router" }, { status: 403 });
        }
        result = await ubus("system", "reboot");
        break;
      }
      case "interface_up":
        result = await ubus(`network.interface.${params.interface}`, "up");
        break;
      case "interface_down":
        result = await ubus(`network.interface.${params.interface}`, "down");
        break;
      case "interface_save": {
        // Edit a UCI network interface section (proto/ipaddr/netmask/gateway/dns/mtu/device)
        const { section, values = {}, unset = [] } = params as {
          section: string;
          values?: Record<string, string>;
          unset?: string[];
        };
        if (!section) throw new Error("Missing interface section");
        const clean: Record<string, string> = {};
        for (const [k, v] of Object.entries(values)) {
          if (v === undefined || v === null) continue;
          const str = String(v).trim();
          if (str !== "") clean[k] = str;
        }
        if (Object.keys(clean).length > 0) {
          await ubus("uci", "set", { config: "network", section, values: clean });
        }
        for (const opt of unset) {
          await ubus("uci", "delete", { config: "network", section, option: opt }).catch(() => null);
        }
        await ubus("uci", "commit", { config: "network" });
        const applied = await uciApply();
        result = { section, applied };
        break;
      }
      case "interface_renew":
        result = await ubus(`network.interface.${params.interface}`, "renew");
        break;
      // LXC containers — lifecycle via rpcd-mod-lxc ubus object "lxc"
      // (`list` replies { name: state }, `info` adds pid/ips). Feature probing
      // lives on the separate "container" object.
      case "container_list":
        result = await ubus("lxc", "list", {}).catch(() => ({}));
        break;
      case "container_state":
        result = await ubus("lxc", "info", { name: params.name as string });
        break;
      case "container_features":
        result = await ubus("container", "get_features");
        break;
      case "container_delete":
        result = await ubus("lxc", "destroy", { name: params.name as string });
        break;
      case "wifi_up":
        result = await ubus("network.wireless", "up", { device: params.device });
        break;
      case "wifi_down":
        result = await ubus("network.wireless", "down", { device: params.device });
        break;
      case "wifi_reconf":
        result = await ubus("network.wireless", "reconf", { device: params.device });
        break;
      case "wifi_scan":
        result = await ubus("iwinfo", "scan", { device: params.device });
        break;
      case "wifi_kick": {
        // Deauth a client from a specific radio — requires hostapd ACL
        const { mac, device: kickDevice } = params as { mac: string; device: string };
        result = await ubus(`hostapd.${kickDevice}`, "del_client", {
          addr: mac,
          reason: 5,     // DISASSOC_STA_HAS_LEFT
          deauth: true,
          ban_time: 0,   // 0 = no ban, just kick; override below if ban=true
        });
        break;
      }
      case "wifi_ban": {
        // Kick + temporary ban (60 seconds)
        const { mac: banMac, device: banDevice } = params as { mac: string; device: string };
        result = await ubus(`hostapd.${banDevice}`, "del_client", {
          addr: banMac,
          reason: 5,
          deauth: true,
          ban_time: 60000, // ms
        });
        break;
      }
      case "wifi_config_save": {
        const { device, ssid, key, channel } = params as { device: string; ssid: string; key?: string; channel?: number };
        const ifaces = await ubus("uci", "get", { config: "wireless", type: "wifi-iface" });
        const section = Object.entries(ifaces?.values ?? {}).find(([, v]: [string, unknown]) => (v as Record<string, string>).device === device)?.[0];
        if (!section) throw new Error("wifi-iface not found for device " + device);
        await ubus("uci", "set", { config: "wireless", section, values: { ssid, ...(key ? { key } : {}) } });
        await ubus("uci", "set", { config: "wireless", section: device, values: { channel: String(channel ?? "auto") } });
        await ubus("uci", "commit", { config: "wireless" });
        result = await uciApply();
        break;
      }
      case "uci_get": {
        const cfg = typeof params.config === "string" ? params.config : "";
        if (!new Set(["firewall"]).has(cfg)) {
          return NextResponse.json({ error: "UCI config not allowed" }, { status: 403 });
        }
        result = await ubus("uci", "get", { config: cfg, section: params.section, option: params.option });
        break;
      }
      case "network_reload":
        result = await ubus("uci", "reload_config");
        break;
      case "password_set": {
        const dashboardPassword =
          (typeof params.dashboardPassword === "string" ? params.dashboardPassword : "") ||
          req.headers.get("x-dashboard-password") ||
          "";
        if (!(await requireDashboardPassword(dashboardPassword))) {
          return NextResponse.json({ error: "Dashboard password required to change the router password" }, { status: 403 });
        }
        result = await ubus("luci", "setPassword", { username: params.user ?? "root", password: params.password });
        // Keep the dashboard's own router access working without editing .env.
        await setRouterPassword(String(params.password));
        invalidateRouterAuth();
        break;
      }
      case "timezone_set": {
        await ubus("uci", "set", { config: "system", section: "@system[0]", values: { timezone: params.timezone, zonename: params.zonename } });
        await ubus("uci", "commit", { config: "system" });
        result = await uciApply();
        break;
      }

      // Service control
      case "service_action": {
        const { name, action: svcAction } = params as { name: string; action: string };
        if (typeof name !== "string" || !/^[a-zA-Z0-9._-]{1,64}$/.test(name)) {
          return NextResponse.json({ error: "Invalid service name" }, { status: 400 });
        }
        if (!new Set(["start", "stop", "restart", "reload", "enable", "disable"]).has(svcAction)) {
          return NextResponse.json({ error: "Invalid service action" }, { status: 400 });
        }
        result = await ubus("rc", "init", { name, action: svcAction });
        break;
      }

      // Port forwarding
      case "port_forward_add": {
        // Handles both create (no configId) and edit (configId = existing redirect section)
        const { configId, name, src_dport, dest_ip, dest_port, proto } = params as {
          configId?: string; name: string; src_dport: string; dest_ip: string; dest_port: string; proto?: string;
        };
        let section = configId;
        if (!section) {
          const added = await ubus("uci", "add", { config: "firewall", type: "redirect" });
          section = added?.section;
          if (!section) throw new Error("Failed to create firewall section");
        }
        await ubus("uci", "set", {
          config: "firewall", section,
          values: { name, src: "wan", dest: "lan", target: "DNAT", src_dport, dest_ip, dest_port, ...(proto ? { proto } : {}) },
        });
        await ubus("uci", "commit", { config: "firewall" });
        const applied = await uciApply();
        result = { section, applied };
        break;
      }
      case "port_forward_delete": {
        const { configId } = params as { configId: string };
        await ubus("uci", "delete", { config: "firewall", section: configId });
        await ubus("uci", "commit", { config: "firewall" });
        result = await uciApply();
        break;
      }

      // Static DHCP host entries
      case "client_save": {
        const { configId, name, ip, mac } = params as {
          configId?: string; name: string; ip: string; mac: string;
        };
        let section = configId;
        if (!section) {
          const added = await ubus("uci", "add", { config: "dhcp", type: "host" });
          section = added?.section;
          if (!section) throw new Error("Failed to create UCI section");
        }
        await ubus("uci", "set", {
          config: "dhcp", section,
          values: { name, ip, mac, leasetime: "infinite" },
        });
        await ubus("uci", "commit", { config: "dhcp" });
        result = await uciApply();
        break;
      }
      case "dhcp_pool_save": {
        const { section, start, limit, leasetime } = params as Record<string, string>;
        await ubus("uci", "set", { config: "dhcp", section, values: { start, limit, leasetime } });
        await ubus("uci", "commit", { config: "dhcp" });
        result = await uciApply();
        break;
      }

      case "client_delete": {
        const { configId } = params as { configId: string };
        await ubus("uci", "delete", { config: "dhcp", section: configId });
        await ubus("uci", "commit", { config: "dhcp" });
        result = await uciApply();
        break;
      }

      // Client display overrides — stored in /etc/config/d4rknetwork on router
      case "client_override_save": {
        const { mac, hostname, deviceType } = params as {
          mac: string; hostname: string; deviceType: string;
        };
        const section = mac.replace(/:/g, "");
        // ubus `uci add` returns "Not found" when /etc/config/d4rknetwork does not
        // exist yet, so check first and fail loudly instead of silently no-op'ing.
        await ubus("uci", "get", { config: "d4rknetwork", type: "client" }).catch((e) => {
          throw new Error(
            `Override config missing on router (${String(e)}). Create it once: ssh root@192.168.2.1 'touch /etc/config/d4rknetwork && chmod 600 /etc/config/d4rknetwork'`,
          );
        });
        // Ignore "already exists" when re-adding the section
        await ubus("uci", "add", { config: "d4rknetwork", type: "client", name: section }).catch(() => null);
        await ubus("uci", "set", {
          config: "d4rknetwork", section,
          values: { mac, hostname, devicetype: deviceType },
        });
        await ubus("uci", "commit", { config: "d4rknetwork" });
        result = { ok: true };
        break;
      }
      case "wol_send": {
        const { mac } = params as { mac: string };
        if (typeof mac !== "string" || !/^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/.test(mac)) {
          return NextResponse.json({ error: "Invalid MAC address" }, { status: 400 });
        }
        await ubus("file", "exec", { command: "/usr/bin/etherwake", params: [mac] }).catch(() => null)
          ?? await ubus("file", "exec", { command: "/usr/bin/wol", params: ["-i", "192.168.2.255", mac] }).catch(() => null);
        // Even if null, the magic packet may have been sent — treat as ok
        result = { ok: true };
        break;
      }

      case "client_override_delete": {
        const { mac } = params as { mac: string };
        const section = mac.replace(/:/g, "");
        await ubus("uci", "delete", { config: "d4rknetwork", section });
        await ubus("uci", "commit", { config: "d4rknetwork" });
        result = { ok: true };
        break;
      }

      case "container_start":
        result = await ubus("lxc", "start", { name: params.name as string });
        break;
      case "container_stop":
        result = await ubus("lxc", "shutdown", {
          name: params.name as string,
          timeout: (params.timeout as number) ?? 30,
        });
        break;
      case "container_restart":
        result = await ubus("lxc", "reboot", { name: params.name as string });
        break;
      case "container_freeze":
        result = await ubus("lxc", "freeze", { name: params.name as string });
        break;
      case "container_unfreeze":
        result = await ubus("lxc", "unfreeze", { name: params.name as string });
        break;
      case "container_create": {
        const { name, template, flags, args } = params as {
          name: string;
          template?: string;
          flags?: number;
          args?: string[];
        };
        result = await ubus("lxc", "create", {
          name,
          ...(template ? { template } : {}),
          ...(typeof flags === "number" ? { flags } : {}),
          ...(Array.isArray(args) ? { args } : {}),
        });
        break;
      }

      // Firewall rules
      case "firewall_rule_add": {
        const { name, src, dest, proto, target, src_port, dest_port } = params as Record<string, string>;
        const added = await ubus("uci", "add", { config: "firewall", type: "rule" });
        const section = added?.section;
        if (!section) throw new Error("Failed to create rule section");
        await ubus("uci", "set", { config: "firewall", section, values: { name, src, dest, proto, target, ...(src_port ? { src_port } : {}), ...(dest_port ? { dest_port } : {}) } });
        await ubus("uci", "commit", { config: "firewall" });
        result = await uciApply();
        break;
      }
      case "firewall_rule_delete": {
        await ubus("uci", "delete", { config: "firewall", section: params.configId as string });
        await ubus("uci", "commit", { config: "firewall" });
        result = await uciApply();
        break;
      }

      // Static routes
      case "route_add": {
        const { target, netmask, gateway, interface: iface, metric } = params as Record<string, string>;
        const added = await ubus("uci", "add", { config: "network", type: "route" });
        const section = added?.section;
        if (!section) throw new Error("Failed to create route section");
        await ubus("uci", "set", { config: "network", section, values: { target, netmask, gateway, interface: iface, ...(metric ? { metric } : {}) } });
        await ubus("uci", "commit", { config: "network" });
        result = await uciApply();
        break;
      }
      case "route_delete": {
        await ubus("uci", "delete", { config: "network", section: params.configId as string });
        await ubus("uci", "commit", { config: "network" });
        result = await uciApply();
        break;
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
