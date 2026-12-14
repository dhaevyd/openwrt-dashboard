import { getPlatform } from "@/lib/platform";
import { UnifiClients } from "../unifi-views";
import { ubus } from "@/lib/router";
import { getDashboardSettings } from "@/lib/settings";
import { getPresence } from "@/lib/presence";
import { ClientsTable } from "./clients-table";

export type DeviceType =
  | "vm" | "lxc" | "server" | "laptop" | "phone" | "tv" | "printer"
  | "router" | "gateway" | "switch" | "nas" | "game" | "speaker" | "camera" | "pc";

export type RawClient = {
  mac: string; ip: string; hostname: string;
  wifi: boolean; isStatic: boolean; online: boolean;
  leaseSeconds?: number;
  configId?: string;
  deviceType?: DeviceType;
};

type Lease = { ip: string; hostname: string; seconds?: number };

async function getDynamicLeases(): Promise<Map<string, Lease>> {
  const map = new Map<string, Lease>();
  const rpc = await ubus("luci-rpc", "getDHCPLeases", {}).catch(() => null);
  if (rpc?.dhcp_leases?.length) {
    for (const l of rpc.dhcp_leases)
      map.set((l.macaddr ?? "").toLowerCase(), { ip: l.ipaddr, hostname: l.hostname, seconds: typeof l.expires === "number" ? l.expires : undefined });
    return map;
  }
  const raw = await ubus("file", "read", { path: "/tmp/dhcp.leases" }).catch(() => null);
  if (raw?.data) {
    for (const line of raw.data.trim().split("\n").filter(Boolean)) {
      const [expiry, mac, ip, hostname] = line.split(" ");
      const seconds = Number(expiry) ? Math.max(0, Number(expiry) - Math.floor(Date.now() / 1000)) : undefined;
      map.set(mac?.toLowerCase(), { ip, hostname: hostname === "*" ? ip : hostname, seconds });
    }
  }
  return map;
}

async function getStaticLeases() {
  const result = await ubus("uci", "get", { config: "dhcp", type: "host" }).catch(() => null);
  return Object.entries(result?.values ?? {}).map(([id, h]: [string, unknown]) => {
    const host = h as { name?: string; ip?: string; mac?: string | string[] };
    const rawMac = Array.isArray(host.mac) ? host.mac[0] : host.mac;
    return { name: host.name ?? "Unknown", ip: host.ip ?? "", mac: (rawMac ?? "").toLowerCase(), configId: id };
  });
}

type HostHint = { ipaddrs: string[]; ip6addrs: string[]; name: string };

async function getClientOverrides(): Promise<Map<string, { hostname: string; deviceType: DeviceType }>> {
  const map = new Map<string, { hostname: string; deviceType: DeviceType }>();
  const result = await ubus("uci", "get", { config: "d4rknetwork", type: "client" }).catch(() => null);
  for (const entry of Object.values(result?.values ?? {}) as Record<string, string>[]) {
    if (entry.mac) map.set(entry.mac.toLowerCase(), {
      hostname: entry.hostname,
      deviceType: (entry.devicetype ?? "server") as DeviceType,
    });
  }
  return map;
}

// Returns mac -> friendly label for all router interfaces + upstream gateway
async function getRouterInterfaceMap(): Promise<Map<string, string>> {
  const { name: routerNameSetting } = await getDashboardSettings();
  const labelMap = new Map<string, string>();
  const dump = await ubus("network.interface", "dump", {}).catch(() => null);
  if (!dump?.interface) return labelMap;

  const deviceNames = new Set<string>();
  const ifaceByDevice = new Map<string, string>();
  let gatewayIp: string | null = null;

  for (const iface of dump.interface as Record<string, unknown>[]) {
    if (iface.interface === "loopback") continue;
    const dev = (iface.l3_device ?? iface.device) as string | undefined;
    if (!dev) continue;
    deviceNames.add(dev);
    if (!ifaceByDevice.has(dev)) ifaceByDevice.set(dev, iface.interface as string);
    if (!gatewayIp && iface.interface === "wan") {
      const route = (iface.route as { target: string; nexthop: string }[] ?? [])
        .find((r) => r.target === "0.0.0.0");
      if (route?.nexthop) gatewayIp = route.nexthop;
    }
  }

  const devStatuses = await Promise.all(
    [...deviceNames].map(async (dev) => ({
      dev,
      status: await ubus("network.device", "status", { name: dev }).catch(() => null),
    }))
  );

  const routerName = routerNameSetting ?? "Router";
  for (const { dev, status } of devStatuses) {
    const mac = (status?.macaddr as string | undefined)?.toLowerCase();
    if (!mac) continue;
    const ifaceName = ifaceByDevice.get(dev) ?? dev;
    labelMap.set(mac, `${routerName} (${ifaceName.toUpperCase()})`);
  }

  if (gatewayIp) {
    const arp = await ubus("file", "read", { path: "/proc/net/arp" }).catch(() => null);
    if (arp?.data) {
      for (const line of (arp.data as string).trim().split("\n").slice(1)) {
        const parts = line.trim().split(/\s+/);
        // /proc/net/arp columns: IP HWType Flags HWAddr Mask Device
        if (parts[0] === gatewayIp && parts[3] && parts[3] !== "00:00:00:00:00:00") {
          labelMap.set(parts[3].toLowerCase(), "Gateway");
          break;
        }
      }
    }
  }

  return labelMap;
}

// getHostHints returns MAC->hint map; entries with ipaddrs populated are online (ARP present)
async function getHostHints(): Promise<Map<string, HostHint>> {
  const map = new Map<string, HostHint>();
  const res = await ubus("luci-rpc", "getHostHints", {}).catch(() => null);
  if (res) {
    for (const [mac, hint] of Object.entries(res as Record<string, HostHint>))
      map.set(mac.toLowerCase(), hint);
  }
  return map;
}

export default async function ClientsPage() {
  if ((await getPlatform()) === "unifi") return <UnifiClients />;

  const [dynamic, statics, hints, routerMap, overrides, assoc1, assoc2] = await Promise.all([
    getDynamicLeases(),
    getStaticLeases(),
    getHostHints(),
    getRouterInterfaceMap(),
    getClientOverrides(),
    ubus("iwinfo", "assoclist", { device: "phy1-ap0" }).catch(() => null),
    ubus("iwinfo", "assoclist", { device: "phy0-ap0" }).catch(() => null),
  ]);

  const presence = await getPresence([
    ...[...dynamic.values()].map((l) => l.ip),
    ...statics.map((s) => s.ip),
    ...[...hints.values()].flatMap((h) => h.ipaddrs ?? []),
  ]);
  const wifiMacs = new Set<string>(presence.wifi);
  const isOnline = (mac: string) => wifiMacs.has(mac) || presence.online.has(mac);
  for (const assoc of [assoc1, assoc2])
    for (const r of assoc?.results ?? []) wifiMacs.add((r.mac ?? "").toLowerCase());

  const clientMap = new Map<string, RawClient>();

  // Priority: dynamic lease hostname > hostHints name > static reservation name
  for (const s of statics) {
    const dyn = dynamic.get(s.mac);
    const hint = hints.get(s.mac);
    clientMap.set(s.mac, {
      mac: s.mac,
      ip: presence.online.get(s.mac) ?? dyn?.ip ?? hint?.ipaddrs?.[0] ?? s.ip,
      hostname: dyn?.hostname ?? hint?.name ?? s.name,
      wifi: wifiMacs.has(s.mac),
      isStatic: true,
      online: isOnline(s.mac),
      leaseSeconds: dyn?.seconds,
      configId: s.configId,
    });
  }

  // Add dynamic-only and hints-only clients not in static list
  const allMacs = new Set([...dynamic.keys(), ...hints.keys()]);
  for (const mac of allMacs) {
    if (clientMap.has(mac)) continue;
    const dyn = dynamic.get(mac);
    const hint = hints.get(mac);
    clientMap.set(mac, {
      mac,
      ip: presence.online.get(mac) ?? dyn?.ip ?? hint?.ipaddrs?.[0] ?? "",
      hostname: dyn?.hostname ?? hint?.name ?? mac,
      wifi: wifiMacs.has(mac),
      isStatic: false,
      online: isOnline(mac),
      leaseSeconds: dyn?.seconds,
    });
  }

  // Auto-label router interfaces and gateway
  for (const [mac, label] of routerMap) {
    const entry = clientMap.get(mac);
    if (entry) {
      entry.hostname = label;
      // The router itself answered us, so its interfaces are up.
      if (label !== "Gateway") entry.online = true;
      entry.deviceType = label === "Gateway" ? "gateway" : "router";
    } else {
      // Interface exists but wasn't in ARP/DHCP — add it anyway
      clientMap.set(mac, {
        mac, ip: "", hostname: label,
        wifi: false, isStatic: false, online: label !== "Gateway",
        deviceType: label === "Gateway" ? "gateway" : "router",
      });
    }
  }

  // Apply user-saved overrides last — highest priority
  for (const [mac, ov] of overrides) {
    const entry = clientMap.get(mac);
    if (entry) {
      entry.hostname = ov.hostname;
      entry.deviceType = ov.deviceType;
    }
  }

  const clients = Array.from(clientMap.values())
    .sort((a, b) => Number(b.online) - Number(a.online) || a.hostname.localeCompare(b.hostname));

  return <ClientsTable clients={clients} presenceChecked={presence.checked} />;
}
