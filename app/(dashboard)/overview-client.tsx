
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BandwidthSparkline } from "@/components/bandwidth-sparkline";
import { AdGuardHistory } from "@/components/adguard-history";
import { MemoryModal } from "@/components/memory-modal";
import { StatRow } from "@/components/dashboard/stat-row";
import { StorageRows } from "@/components/dashboard/storage-rows";
import {
  Cpu,
  MemoryStick,
  Clock,
  Globe,
  Shield,
  Users,
  Wifi,
  Cable,
  ArrowUpRight,
  ArrowDownLeft,
  XCircle,
  Thermometer,
  RefreshCw,
  Loader2,
  ChevronDown,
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OverviewData = Record<string, any>;

type PortInfo = {
  name: string;
  up: boolean;
  carrier: boolean | null;
  speed: number | null;
  duplex: string | null;
  statistics: {
    rx_bytes?: number;
    tx_bytes?: number;
    rx_packets?: number;
    tx_packets?: number;
  } | null;
};

const INTERVALS = [
  { label: "Live", ms: 5_000 },
  { label: "15s", ms: 15_000 },
  { label: "30s", ms: 30_000 },
  { label: "60s", ms: 60_000 },
  { label: "Manual", ms: 0 },
] as const;

type IntervalLabel = (typeof INTERVALS)[number]["label"];

function deriveStats(d: OverviewData) {
  const info = d.info;
  const memTotal = info?.memory?.total ?? 1;
  const memUsed = memTotal - (info?.memory?.available ?? 0);
  const memPct = Math.round((memUsed / memTotal) * 100);
  const load1 = ((info?.load?.[0] ?? 0) / 65536).toFixed(2);

  const clientCount = d.hints
    ? Object.values(d.hints as Record<string, { ipaddrs?: string[] }>).filter(
        (h) => (h.ipaddrs?.length ?? 0) > 0,
      ).length
    : 0;

  const agStats = d.agStats;
  const blockedPct = agStats
    ? Math.round(
        (agStats.num_blocked_filtering /
          Math.max(agStats.num_dns_queries, 1)) *
          100,
      )
    : 0;

  const rewriteCount = Array.isArray(d.agRewrites)
    ? d.agRewrites.length
    : 0;

  const cpuTempC = d.tempRaw?.data
    ? Math.round(parseInt(d.tempRaw.data.trim(), 10) / 1000)
    : null;

  const cpuTempBarColor =
    cpuTempC === null
      ? "bg-indigo-500"
      : cpuTempC > 75
        ? "bg-red-500"
        : cpuTempC > 60
          ? "bg-amber-500"
          : "bg-green-500";

  const cpuTempHint =
    cpuTempC === null
      ? "Unavailable"
      : cpuTempC > 75
        ? "Hot"
        : cpuTempC > 60
          ? "Warm"
          : "Normal";

  type MountInfo = {
    device: string;
    mount: string;
    size: number;
    avail: number;
    free: number;
  };

  const allMounts: MountInfo[] =
    d.mountPoints?.result ?? d.mountPoints?.points ?? [];

  const storageMounts = allMounts
    .filter((m) => m.size > 0 && m.mount !== "/rom" && m.mount !== "/dev")
    .filter((m) => !m.device.startsWith("tmpfs"))
    .filter(
      (m) =>
        !(m.mount === "/overlay" && allMounts.some((o) => o.mount === "/")),
    )
    .map((m) => {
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
        barColor:
          pct > 90
            ? "bg-red-500"
            : pct > 70
              ? "bg-amber-500"
              : "bg-green-500",
      };
    })
    .sort((a, b) => a.mount.localeCompare(b.mount));

  return {
    memTotal,
    memUsed,
    memPct,
    load1,
    clientCount,
    agStats,
    blockedPct,
    rewriteCount,
    cpuTempC,
    cpuTempBarColor,
    cpuTempHint,
    storageMounts,
  };
}

function PortStatus({ ports }: { ports: PortInfo[] }) {
  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2 className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">
            Port Status
          </h2>
          <p className="text-xs text-[var(--foreground-muted)] mt-1">
            Physical LAN connections and negotiated link speeds
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] text-[var(--foreground-muted)]">
          <span className="w-2 h-2 rounded-full bg-green-500" />
          Connected
          <span className="w-2 h-2 rounded-full bg-[var(--border)] ml-2" />
          Disconnected
        </div>
      </div>

      {ports.length > 0 ? (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {ports.map((port) => {
            const connected =
              port.carrier !== null
                ? port.carrier
                : port.speed !== null && port.speed > 0;

            const speedLabel =
              port.speed !== null
                ? port.speed >= 1000
                  ? `${port.speed / 1000} Gbps`
                  : `${port.speed} Mbps`
                : "Speed unavailable";

            return (
              <Card
                key={port.name}
                className={`min-w-[220px] flex-1 overflow-hidden ${
                  connected
                    ? "border-green-500/30"
                    : "border-[var(--border)]"
                }`}
              >
                <div className="p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          connected
                            ? "bg-green-500/10 text-green-400"
                            : "bg-[var(--surface-hover)] text-[var(--foreground-muted)]"
                        }`}
                      >
                        <Cable className="w-5 h-5" />
                      </div>

                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">
                          {port.name.toUpperCase()}
                        </p>
                        <p className="text-[10px] text-[var(--foreground-muted)]">
                          LAN port
                        </p>
                      </div>
                    </div>

                    <span
                      className={`flex items-center gap-1.5 text-[10px] font-medium shrink-0 ${
                        connected ? "text-green-400" : "text-[var(--foreground-muted)]"
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          connected ? "bg-green-500 animate-pulse" : "bg-[var(--border)]"
                        }`}
                      />
                      {connected ? "Connected" : "Disconnected"}
                    </span>
                  </div>

                  {/* Horizontal port/link graphic */}
                  <div className="flex items-center gap-1.5">
                    <div
                      className={`h-2 flex-1 rounded-sm ${
                        connected ? "bg-green-500" : "bg-[var(--border)]"
                      }`}
                    />
                    <div
                      className={`h-2 w-3 rounded-sm ${
                        connected ? "bg-green-500/70" : "bg-[var(--border)]"
                      }`}
                    />
                    <div
                      className={`h-2 w-3 rounded-sm ${
                        connected ? "bg-green-500/40" : "bg-[var(--border)]"
                      }`}
                    />
                    <div
                      className={`h-2 w-3 rounded-sm ${
                        connected ? "bg-green-500/20" : "bg-[var(--border)]"
                      }`}
                    />
                  </div>

                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <p className="text-[10px] text-[var(--foreground-muted)]">
                        Link speed
                      </p>
                      <p
                        className={`text-lg font-semibold tabular-nums ${
                          connected
                            ? "text-green-400"
                            : "text-[var(--foreground-muted)]"
                        }`}
                      >
                        {connected ? speedLabel : "—"}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-[10px] text-[var(--foreground-muted)]">
                        Duplex
                      </p>
                      <p className="text-xs font-medium capitalize">
                        {connected ? port.duplex ?? "—" : "—"}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-2">
                    <div className="min-w-0">
                      <p className="text-[10px] text-[var(--foreground-muted)] flex items-center gap-1">
                        <ArrowDownLeft className="w-3 h-3 text-green-400" />
                        Received
                      </p>
                      <p className="text-xs font-mono truncate mt-0.5">
                        {port.statistics?.rx_bytes != null
                          ? fmt(port.statistics.rx_bytes)
                          : "—"}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <p className="text-[10px] text-[var(--foreground-muted)] flex items-center gap-1">
                        <ArrowUpRight className="w-3 h-3 text-indigo-400" />
                        Sent
                      </p>
                      <p className="text-xs font-mono truncate mt-0.5">
                        {port.statistics?.tx_bytes != null
                          ? fmt(port.statistics.tx_bytes)
                          : "—"}
                      </p>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <div className="flex items-center gap-3 p-4">
            <Cable className="w-5 h-5 text-[var(--foreground-muted)]" />
            <div>
              <p className="text-sm font-medium">No physical LAN ports detected</p>
              <p className="text-xs text-[var(--foreground-muted)] mt-1">
                The router has not reported bridge member ports through OpenWrt.
              </p>
            </div>
          </div>
        </Card>
      )}
    </section>
  );
}

export function OverviewClient({
  initial,
  routerName,
}: {
  initial: OverviewData;
  routerName: string;
}) {
  const [memOpen, setMemOpen] = useState(false);
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [interval, setInterval_] = useState<IntervalLabel>("30s");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);

    try {
      const res = await fetch("/api/overview", { cache: "no-store" });

      if (res.ok) {
        setData(await res.json());
        setLastUpdated(new Date());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);

    const ms = INTERVALS.find((i) => i.label === interval)?.ms ?? 0;

    if (ms === 0) return;

    timerRef.current = setTimeout(async () => {
      await refresh();
    }, ms);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interval, lastUpdated]);

  const s = deriveStats(data);
  const wan = data.wan;
  const board = data.board;
  const info = data.info;
  const wanCounters = data.wanCounters;
  const agStats = s.agStats;
  const wifis: OverviewData[] = data.wifi ?? [];
  const ports: PortInfo[] = data.portStatus ?? [];

  const timeFmt = lastUpdated.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon.png"
            alt=""
            className="logo-mark hidden md:block w-12 h-12 shrink-0 rounded-xl object-cover"
          />

          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-[var(--foreground)] truncate">
              {routerName}
            </h1>
            <p className="text-sm text-[var(--foreground-muted)] mt-0.5">
              {[
                board?.model,
                board?.release
                  ? `${board.release.distribution ?? "OpenWrt"} ${board.release.version ?? ""}`.trim()
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-2">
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

          {/* Polling dropdown */}
          <div className="flex items-center gap-1">
            <div className="relative">
              <select
                value={interval}
                onChange={(e) => {
                  const v = e.target.value as IntervalLabel;
                  setInterval_(v);
                  if (v !== "Manual") void refresh();
                }}
                className="appearance-none text-xs pl-2.5 pr-6 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground-muted)] hover:border-indigo-500/50 focus:outline-none focus:border-indigo-500 cursor-pointer transition-colors"
              >
                {INTERVALS.map(({ label }) => (
                  <option key={label} value={label}>
                    {label === "Manual" || label === "Live"
                      ? label
                      : `Every ${label}`}
                  </option>
                ))}
              </select>

              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 text-[var(--foreground-muted)]" />
            </div>

            <button
              onClick={() => void refresh()}
              disabled={loading}
              title={`Last updated ${timeFmt}`}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Stat rows */}
      <div className="grid grid-cols-1 lg:grid-cols-[4fr_3fr] gap-4 items-start">
        <Card>
          <div className="divide-y divide-[var(--border)]">
            <StatRow
              icon={<Cpu className="w-4 h-4" />}
              label="CPU Load"
              hint="1-min avg · 2 cores"
              value={s.load1}
              barPct={(parseFloat(s.load1) / 4) * 100}
              barColor="bg-indigo-500"
            />

            <StatRow
              icon={<MemoryStick className="w-4 h-4" />}
              label="Memory"
              hint={`${fmt(s.memUsed)} / ${fmt(s.memTotal)}`}
              value={`${s.memPct}%`}
              barPct={s.memPct}
              barColor={
                s.memPct > 80
                  ? "bg-red-500"
                  : s.memPct > 60
                    ? "bg-amber-500"
                    : "bg-indigo-500"
              }
              onClick={() => setMemOpen(true)}
            />

            <StatRow
              icon={<Users className="w-4 h-4" />}
              label="Clients"
              hint="Online devices"
              value={s.clientCount}
              href="/clients"
            />

            <StatRow
              icon={<Shield className="w-4 h-4" />}
              label="DNS Blocked"
              hint={`${agStats?.num_blocked_filtering?.toLocaleString() ?? "—"} / ${agStats?.num_dns_queries?.toLocaleString() ?? "—"} queries`}
              value={`${s.blockedPct}%`}
              barPct={s.blockedPct}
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
              value={s.rewriteCount}
              href="/adguard"
            />

            <StatRow
              icon={<Thermometer className="w-4 h-4" />}
              label="CPU Temp"
              hint={s.cpuTempHint}
              value={s.cpuTempC !== null ? `${s.cpuTempC}°C` : "N/A"}
              barPct={s.cpuTempC}
              barColor={s.cpuTempBarColor}
            />

            <StorageRows mounts={s.storageMounts} />
          </div>
        </Card>
      </div>

      {/* WAN + AdGuard */}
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
                  <span className="text-xs text-[var(--foreground-muted)]">
                    IP Address
                  </span>
                  <span className="text-sm font-mono">
                    {wan?.["ipv4-address"]?.[0]?.address ?? "—"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--foreground-muted)]">
                    Protocol
                  </span>
                  <Badge variant="accent">
                    {wan?.proto?.toUpperCase() ?? "—"}
                  </Badge>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--foreground-muted)]">
                    Uptime
                  </span>
                  <span className="text-sm">
                    {fmtUptime(wan?.uptime ?? 0)}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--foreground-muted)] flex items-center gap-1">
                    <ArrowDownLeft className="w-3 h-3 text-green-400" />
                    Total received
                  </span>
                  <span className="text-sm font-mono">
                    {wanCounters?.statistics?.rx_bytes !== undefined
                      ? fmt(wanCounters.statistics.rx_bytes)
                      : "—"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--foreground-muted)] flex items-center gap-1">
                    <ArrowUpRight className="w-3 h-3 text-indigo-400" />
                    Total sent
                  </span>
                  <span className="text-sm font-mono">
                    {wanCounters?.statistics?.tx_bytes !== undefined
                      ? fmt(wanCounters.statistics.tx_bytes)
                      : "—"}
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
                  <span className="text-xs text-[var(--foreground-muted)]">
                    Queries today
                  </span>
                  <span className="text-sm font-semibold text-green-400">
                    {agStats.num_dns_queries?.toLocaleString()}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--foreground-muted)]">
                    Blocked
                  </span>
                  <span className="text-sm text-red-400 font-semibold">
                    {agStats.num_blocked_filtering?.toLocaleString()} ({s.blockedPct}%)
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--foreground-muted)]">
                    Avg response
                  </span>
                  <span className="text-sm font-mono text-amber-400">
                    {agStats.avg_processing_time?.toFixed(0) ?? "—"} ms
                  </span>
                </div>

                <AdGuardHistory
                  queries={agStats.dns_queries ?? []}
                  blocked={agStats.blocked_filtering ?? []}
                />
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

      {/* Port Status - directly above WiFi radios */}
      <PortStatus ports={ports} />

      {/* WiFi */}
      {wifis.length > 0 && (
        <div>
          <h2 className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">
            WiFi Radios
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {wifis.map((w, i) => (
              <Link key={i} href="/wifi" className="block group">
                <Card className="transition-colors group-hover:border-indigo-500/40">
                  <CardHeader>
                    <CardTitle>
                      {w.frequency >= 5000 ? "5 GHz" : "2.4 GHz"} · {w.ssid}
                    </CardTitle>
                    <Wifi className="w-4 h-4 text-[var(--foreground-muted)]" />
                  </CardHeader>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[var(--foreground-muted)]">
                        Channel
                      </span>
                      <span className="text-sm">
                        {w.channel} ({w.frequency} MHz)
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[var(--foreground-muted)]">
                        TX Power
                      </span>
                      <span className="text-sm">{w.txpower} dBm</span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[var(--foreground-muted)]">
                        Mode
                      </span>
                      <Badge variant="accent">{w.hwmodes_text}</Badge>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[var(--foreground-muted)]">
                        Security
                      </span>
                      {w.encryption?.enabled ? (
                        <Badge variant="success">WPA2</Badge>
                      ) : (
                        <Badge variant="warning">Open</Badge>
                      )}
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[var(--foreground-muted)]">
                        Data received
                      </span>
                      <span className="text-sm font-mono">
                        {w.stats?.rx_bytes != null
                          ? fmt(w.stats.rx_bytes)
                          : "—"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[var(--foreground-muted)]">
                        Data sent
                      </span>
                      <span className="text-sm font-mono">
                        {w.stats?.tx_bytes != null
                          ? fmt(w.stats.tx_bytes)
                          : "—"}
                      </span>
                    </div>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      )}

      <p className="text-[10px] text-[var(--foreground-muted)] text-right">
        Updated {timeFmt}
      </p>

      <MemoryModal open={memOpen} onClose={() => setMemOpen(false)} />
    </div>
  );
}
