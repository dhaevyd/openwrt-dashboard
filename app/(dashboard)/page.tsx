import Link from "next/link";
import { ubus, adguard } from "@/lib/router";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BandwidthSparkline } from "@/components/bandwidth-sparkline";
import { StatRow } from "@/components/dashboard/stat-row";
import { StorageRows } from "@/components/dashboard/storage-rows";
import {
  Cpu, MemoryStick, Clock, Globe, Shield, Users,
  Wifi, ArrowUpRight, ArrowDownLeft, CheckCircle2, XCircle,
  Thermometer, HardDrive,
} from "lucide-react";

function fmt(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes < 1024 ** 4) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 4).toFixed(2)} TB`;
}

function fmtUptime(secs: number) {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function LoadBar({ value, max, color = "bg-indigo-500" }: { value: number; max: number; color?: string }) {
  const pct = Math.min((value / max) * 100, 100);
  return (
    <div className="h-1.5 w-full rounded-full bg-white/5">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export default async function OverviewPage() {
  const [board, info, interfaces, wifi1, wifi2, agStats, agStatus, hints, agRewrites, tempRaw, mountPoints, wanStats] = await Promise.all([
    ubus("system", "board"),
    ubus("system", "info"),
    ubus("network.interface", "dump"),
    ubus("iwinfo", "info", { device: "phy1-ap0" }).catch(() => null),
    ubus("iwinfo", "info", { device: "phy0-ap0" }).catch(() => null),
    adguard("/control/stats"),
    adguard("/control/status"),
    ubus("luci-rpc", "getHostHints", {}).catch(() => null),
    adguard("/control/rewrite/list").catch(() => null),
    ubus("file", "read", { path: "/sys/class/thermal/thermal_zone0/temp" }).catch(() => null),
    ubus("luci", "getMountPoints", {}).catch(() => null),
    // WAN device counters (rx_bytes / tx_bytes since boot) — name resolved below
    ubus("network.device", "status", { name: "wan" }).catch(() => null),
  ]);

  const wan = interfaces?.interface?.find((i: { interface: string }) =>
    i.interface === "wan" || i.interface === "pppoe-wan"
  );
  const lan = interfaces?.interface?.find((i: { interface: string }) => i.interface === "lan");

  // WAN counters hang off the L3 device (differs for pppoe, e.g. pppoe-wan)
  const wanDevName: string = wan?.l3_device ?? "wan";
  const wanCounters = wanStats?.statistics
    ? wanStats
    : wanDevName !== "wan"
      ? await ubus("network.device", "status", { name: wanDevName }).catch(() => null)
      : null;

  const memTotal = info?.memory?.total ?? 1;
  const memUsed = memTotal - (info?.memory?.available ?? 0);
  const memPct = Math.round((memUsed / memTotal) * 100);
  const load1 = ((info?.load?.[0] ?? 0) / 65536).toFixed(2);
  const clientCount = hints
    ? Object.values(hints as Record<string, { ipaddrs?: string[] }>).filter(h => (h.ipaddrs?.length ?? 0) > 0).length
    : 0;

  const blockedPct = agStats
    ? Math.round((agStats.num_blocked_filtering / Math.max(agStats.num_dns_queries, 1)) * 100)
    : 0;
  const rewriteCount = Array.isArray(agRewrites) ? agRewrites.length : 0;

  // CPU temperature
  const cpuTempC = tempRaw?.data ? Math.round(parseInt(tempRaw.data.trim(), 10) / 1000) : null;
  const cpuTempColor = cpuTempC === null ? "text-[var(--foreground-muted)]"
    : cpuTempC > 75 ? "text-red-400"
    : cpuTempC > 60 ? "text-amber-400"
    : "text-green-400";
  const cpuTempBarColor = cpuTempC === null ? "bg-indigo-500"
    : cpuTempC > 75 ? "bg-red-500"
    : cpuTempC > 60 ? "bg-amber-500"
    : "bg-green-500";

  // Mounted filesystems — luci.getMountPoints returns { result: [{device,mount,size,avail,free}] }
  type MountInfo = { device: string; mount: string; size: number; avail: number; free: number };
  const allMounts: MountInfo[] = mountPoints?.result ?? mountPoints?.points ?? [];
  const storageMounts = allMounts
    .filter((m) => m.size > 0 && m.mount !== "/rom" && m.mount !== "/dev")
    .filter((m) => !m.device.startsWith("tmpfs"))
    // overlay root shows up twice (/ and /overlay) — keep the "/" entry
    .filter((m) => !(m.mount === "/overlay" && allMounts.some((o) => o.mount === "/")))
    .map((m) => {
      // `free` matches df "Used"; `avail` excludes reserved blocks (what you can actually write)
      const freeSpace = m.free || m.avail;
      const used = Math.max(m.size - freeSpace, 0);
      const pct = Math.round((used / Math.max(m.size, 1)) * 100);
      return {
        mount: m.mount,
        device: m.device,
        size: m.size,
        used,
        free: m.avail || freeSpace,
        pct,
        barColor: pct > 90 ? "bg-red-500" : pct > 70 ? "bg-amber-500" : "bg-green-500",
      };
    })
    .sort((a, b) => a.mount.localeCompare(b.mount));

  const wifis = [wifi1, wifi2].filter(Boolean);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">
            {process.env.NEXT_PUBLIC_ROUTER_NAME || "d4rknetwork"}
          </h1>
          <p className="text-sm text-[var(--foreground-muted)] mt-0.5">
            {[board?.model, board?.release ? `${board.release.distribution ?? "OpenWrt"} ${board.release.version ?? ""}`.trim() : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {wan?.up ? (
            <Badge variant="success">
              <span className="w-1.5 h-1.5 rounded-full bg-green-400 mr-1.5 inline-block" />
              Online
            </Badge>
          ) : (
            <Badge variant="danger">
              <span className="w-1.5 h-1.5 rounded-full bg-red-400 mr-1.5 inline-block" />
              WAN Down
            </Badge>
          )}
          <Badge variant="muted">
            <Clock className="w-3 h-3 mr-1" />
            {fmtUptime(info?.uptime ?? 0)}
          </Badge>
        </div>
      </div>

      {/* Stat rows — 4 left / 3 right */}
      <div className="grid grid-cols-1 lg:grid-cols-[4fr_3fr] gap-4 items-start">
        <Card>
          <div className="divide-y divide-[var(--border)]">
            <StatRow
              icon={<Cpu className="w-4 h-4" />}
              label="CPU Load"
              hint="1-min avg · 2 cores"
              value={load1}
              barPct={(parseFloat(load1) / 4) * 100}
              barColor="bg-indigo-500"
            />
            <StatRow
              icon={<MemoryStick className="w-4 h-4" />}
              label="Memory"
              hint={`${fmt(memUsed)} / ${fmt(memTotal)}`}
              value={`${memPct}%`}
              barPct={memPct}
              barColor={memPct > 80 ? "bg-red-500" : memPct > 60 ? "bg-amber-500" : "bg-indigo-500"}
            />
            <StatRow
              icon={<Users className="w-4 h-4" />}
              label="Clients"
              hint="Online devices"
              value={clientCount}
              href="/clients"
            />
            <StatRow
              icon={<Shield className="w-4 h-4" />}
              label="DNS Blocked"
              hint={`${agStats?.num_blocked_filtering?.toLocaleString() ?? "—"} / ${agStats?.num_dns_queries?.toLocaleString() ?? "—"} queries`}
              value={`${blockedPct}%`}
              barPct={blockedPct}
              barColor="bg-green-500"
              href="/adguard"
            />
          </div>
        </Card>

        <Card>
          <div className="divide-y divide-[var(--border)]">
            <StatRow
              icon={<Globe className="w-4 h-4" />}
              label="DNS Rewrites"
              hint="Custom DNS rules"
              value={rewriteCount}
              href="/adguard"
            />
            <StatRow
              icon={<Thermometer className="w-4 h-4" />}
              label="CPU Temp"
              hint={cpuTempC !== null ? (cpuTempC > 75 ? "Hot" : cpuTempC > 60 ? "Warm" : "Normal") : "Unavailable"}
              value={cpuTempC !== null ? `${cpuTempC}°C` : "N/A"}
              barPct={cpuTempC}
              barColor={cpuTempBarColor}
            />
            <StorageRows mounts={storageMounts} />
          </div>
        </Card>
      </div>

      {/* WAN + AdGuard row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Link href="/network" className="block group">
        <Card className="transition-colors group-hover:border-indigo-500/40">
          <CardHeader>
            <CardTitle>WAN</CardTitle>
            <Globe className="w-4 h-4 text-[var(--foreground-muted)]" />
          </CardHeader>
          {wan?.up ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--foreground-muted)]">IP Address</span>
                <span className="text-sm font-mono">{wan?.["ipv4-address"]?.[0]?.address ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--foreground-muted)]">Protocol</span>
                <Badge variant="accent">{wan?.proto?.toUpperCase() ?? "—"}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--foreground-muted)]">Uptime</span>
                <span className="text-sm">{fmtUptime(wan?.uptime ?? 0)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--foreground-muted)] flex items-center gap-1">
                  <ArrowDownLeft className="w-3 h-3 text-green-400" /> Total received
                </span>
                <span className="text-sm font-mono" title="rx bytes since boot">
                  {wanCounters?.statistics?.rx_bytes !== undefined ? fmt(wanCounters.statistics.rx_bytes) : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--foreground-muted)] flex items-center gap-1">
                  <ArrowUpRight className="w-3 h-3 text-indigo-400" /> Total sent
                </span>
                <span className="text-sm font-mono" title="tx bytes since boot">
                  {wanCounters?.statistics?.tx_bytes !== undefined ? fmt(wanCounters.statistics.tx_bytes) : "—"}
                </span>
              </div>
              <div className="pt-1 border-t border-[var(--border)]">
                <BandwidthSparkline device="br-lan" label="Bandwidth" />
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-red-400">
              <XCircle className="w-4 h-4" />
              <span className="text-sm">WAN interface is down</span>
            </div>
          )}
        </Card>
        </Link>

        <Link href="/adguard" className="block group">
        <Card className="transition-colors group-hover:border-indigo-500/40">
          <CardHeader>
            <CardTitle>AdGuard Home</CardTitle>
            <Shield className="w-4 h-4 text-[var(--foreground-muted)]" />
          </CardHeader>
          {agStats ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--foreground-muted)]">Queries today</span>
                <span className="text-sm font-semibold">{agStats.num_dns_queries?.toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--foreground-muted)]">Blocked</span>
                <span className="text-sm text-green-400 font-semibold">
                  {agStats.num_blocked_filtering?.toLocaleString()} ({blockedPct}%)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--foreground-muted)]">Avg response</span>
                <span className="text-sm font-mono">{agStats.avg_processing_time?.toFixed(0) ?? "—"} ms</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[var(--foreground-muted)]">
              <XCircle className="w-4 h-4" />
              <span className="text-sm">AdGuard not reachable</span>
            </div>
          )}
        </Card>
        </Link>
      </div>

      {/* WiFi cards */}
      {wifis.length > 0 && (
        <div>
          <h2 className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">WiFi Radios</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {wifis.map((w, i) => (
              <Link key={i} href="/wifi" className="block group">
              <Card className="transition-colors group-hover:border-indigo-500/40">
                <CardHeader>
                  <CardTitle>{w.frequency >= 5000 ? "5 GHz" : "2.4 GHz"} · {w.ssid}</CardTitle>
                  <Wifi className="w-4 h-4 text-[var(--foreground-muted)]" />
                </CardHeader>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[var(--foreground-muted)]">Channel</span>
                    <span className="text-sm">{w.channel} ({w.frequency} MHz)</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[var(--foreground-muted)]">TX Power</span>
                    <span className="text-sm">{w.txpower} dBm</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[var(--foreground-muted)]">Mode</span>
                    <Badge variant="accent">{w.hwmodes_text}</Badge>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[var(--foreground-muted)]">Security</span>
                    {w.encryption?.enabled ? (
                      <Badge variant="success">WPA2</Badge>
                    ) : (
                      <Badge variant="warning">Open</Badge>
                    )}
                  </div>
                </div>
              </Card>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
