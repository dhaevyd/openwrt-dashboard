import { getPlatform } from "@/lib/platform";
import { UnifiNetworkView } from "../unifi-views";
import { ubus } from "@/lib/router";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Globe, Link2, Server, Clock, Shield } from "lucide-react";
import { InterfaceActions } from "./interface-actions";
import { InterfaceEdit, type InterfaceConfig } from "./interface-edit";
import { PortForward } from "./port-forward";
import { RouteTable } from "./route-table";
import { BandwidthSparkline } from "@/components/bandwidth-sparkline";
import { DhcpConfig } from "./dhcp-config";

function fmtUptime(secs: number) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default async function NetworkPage() {
  if ((await getPlatform()) === "unifi") return <UnifiNetworkView />;

  const [result, fwResult, routeResult, dhcpResult, netResult] = await Promise.all([
    ubus("network.interface", "dump"),
    ubus("uci", "get", { config: "firewall", type: "redirect" }).catch(() => null),
    ubus("uci", "get", { config: "network", type: "route" }).catch(() => null),
    ubus("uci", "get", { config: "dhcp", type: "dhcp" }).catch(() => null),
    ubus("uci", "get", { config: "network" }).catch(() => null),
  ]);

  // UCI config per interface section, used by the edit modal
  const netConfigs = new Map<string, InterfaceConfig>();
  for (const [section, raw] of Object.entries((netResult?.values ?? {}) as Record<string, Record<string, unknown>>)) {
    if (raw[".type"] !== "interface") continue;
    netConfigs.set(section, {
      section,
      proto: raw.proto as string | undefined,
      device: raw.device as string | undefined,
      ipaddr: raw.ipaddr as string | undefined,
      netmask: raw.netmask as string | undefined,
      gateway: raw.gateway as string | undefined,
      dns: Array.isArray(raw.dns) ? (raw.dns as string[]).join(" ") : (raw.dns as string | undefined),
      mtu: raw.mtu as string | undefined,
    });
  }

  const interfaces: {
    interface: string; up: boolean; proto: string; uptime?: number;
    l3_device?: string;
    "ipv4-address"?: { address: string; mask: number }[];
    "ipv6-address"?: { address: string; mask: number }[];
    "dns-server"?: string[];
  }[] = result?.interface ?? [];

  const filtered = interfaces.filter((i) => !i.interface.startsWith("loopback"));

  const portForwards = Object.entries(fwResult?.values ?? {}).map(([id, r]: [string, unknown]) => {
    const rule = r as { name?: string; src_dport?: string; dest_ip?: string; dest_port?: string; proto?: string; target?: string };
    return { id, name: rule.name ?? id, src_dport: rule.src_dport ?? "", dest_ip: rule.dest_ip ?? "", dest_port: rule.dest_port ?? "", proto: rule.proto ?? "tcp udp" };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const staticRoutes = Object.entries(routeResult?.values ?? {}).map(([id, r]: [string, unknown]) => {
    const route = r as { interface?: string; target?: string; netmask?: string; gateway?: string; metric?: string };
    return { id, target: route.target ?? "", netmask: route.netmask ?? "", gateway: route.gateway ?? "", interface: route.interface ?? "", metric: route.metric };
  });

  const dhcpPools = Object.entries(dhcpResult?.values ?? {}).map(([configId, v]: [string, unknown]) => {
    const pool = v as { interface?: string; start?: string; limit?: string; leasetime?: string; ignore?: string };
    return { configId, interface: pool.interface ?? configId, start: pool.start ?? "", limit: pool.limit ?? "", leasetime: pool.leasetime ?? "", ignore: pool.ignore };
  });

  const wanIface = filtered.find((i) => i.interface === "wan" || i.interface === "pppoe-wan");
  const wanDevice = wanIface?.l3_device ?? "eth0.2";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Network</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">Interfaces, bandwidth and port forwarding</p>
      </div>

      {/* Bandwidth */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>WAN Bandwidth</CardTitle><Globe className="w-4 h-4 text-[var(--foreground-muted)]" /></CardHeader>
          <BandwidthSparkline device={wanDevice} label="WAN" />
        </Card>
        <Card>
          <CardHeader><CardTitle>LAN Bandwidth</CardTitle><Link2 className="w-4 h-4 text-[var(--foreground-muted)]" /></CardHeader>
          <BandwidthSparkline device="br-lan" label="LAN" />
        </Card>
      </div>

      {/* Interfaces */}
      <div>
        <h2 className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">Interfaces</h2>
        <div className="grid gap-3">
          {filtered.map((iface) => {
            const ipv4 = iface["ipv4-address"] ?? [];
            const ipv6 = iface["ipv6-address"] ?? [];
            const dns = iface["dns-server"] ?? [];
            return (
              <div key={iface.interface} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border)]">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-base font-semibold text-[var(--foreground)] font-mono">{iface.interface}</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant={iface.up ? "success" : "danger"}>{iface.up ? "Up" : "Down"}</Badge>
                      <Badge variant="accent">{iface.proto?.toUpperCase()}</Badge>
                      {iface.uptime && iface.up && (
                        <Badge variant="muted"><Clock className="w-3 h-3 mr-1" />{fmtUptime(iface.uptime)}</Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <InterfaceEdit iface={netConfigs.get(iface.interface) ?? { section: iface.interface, proto: iface.proto }} />
                    <InterfaceActions name={iface.interface} up={iface.up} />
                  </div>
                </div>
                {(ipv4.length > 0 || ipv6.length > 0 || dns.length > 0 || iface.l3_device) && (
                  <div className="px-5 py-4 space-y-2.5">
                    {iface.l3_device && (
                      <div className="flex items-center gap-3">
                        <Link2 className="w-3.5 h-3.5 text-[var(--foreground-muted)] shrink-0" />
                        <span className="text-xs font-mono text-[var(--foreground-muted)]">{iface.l3_device}</span>
                      </div>
                    )}
                    {ipv4.map((addr, i) => (
                      <div key={i} className="flex items-center gap-3">
                        <Globe className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span className="text-sm font-mono">{addr.address}/{addr.mask}</span>
                      </div>
                    ))}
                    {ipv6.map((addr, i) => (
                      <div key={i} className="flex items-center gap-3">
                        <Globe className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                        <span className="text-xs font-mono text-[var(--foreground-muted)] break-all">{addr.address}/{addr.mask}</span>
                      </div>
                    ))}
                    {dns.length > 0 && (
                      <div className="flex items-start gap-3">
                        <Server className="w-3.5 h-3.5 text-[var(--foreground-muted)] shrink-0 mt-0.5" />
                        <span className="text-xs font-mono text-[var(--foreground-muted)]">{dns.join(" · ")}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Port Forwarding */}
      <div>
        <h2 className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">Port Forwarding</h2>
        <PortForward rules={portForwards} />
      </div>

      {/* DHCP Server */}
      <div>
        <h2 className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">DHCP Server</h2>
        <DhcpConfig pools={dhcpPools} />
      </div>

      {/* Static Routes */}
      <div>
        <h2 className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">Static Routes</h2>
        <RouteTable routes={staticRoutes} />
      </div>
    </div>
  );
}
