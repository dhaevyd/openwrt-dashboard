
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DropdownItem, DropdownMenu } from "@/components/ui/dropdown-menu";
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
  Check,
  Router,
} from "lucide-react";

function fmt(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes < 1024 ** 4) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 4).toFixed(2)} TB`;
}

function fmtCompact(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)}K`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(0)}M`;
  if (bytes < 1024 ** 4) return `${(bytes / 1024 ** 3).toFixed(1)}G`;
  return `${(bytes / 1024 ** 4).toFixed(1)}T`;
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
  type: "lan" | "wan";
  up: boolean;
  carrier: boolean | null;
  speed: number | null;
  duplex: string | null;
  statistics: {
    rx_bytes?: number;
    tx_bytes?: number;
    rx_packets?: number;
    tx_packets?: number;
    rx_errors?: number;
    tx_errors?: number;
    rx_dropped?: number;
    tx_dropped?: number;
    multicast?: number;
    collisions?: number;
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
      ? "bg-blue-500"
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

function RJ45Icon({ connected, wan }: { connected: boolean; wan?: boolean }) {
  const activeColor = wan ? "#60a5fa" : "#4ade80";
  const activeDim   = wan ? "#93c5fd" : "#86efac";
  const activeBg    = wan ? "#1e3a5f" : "#14532d";
  const activeStroke= wan ? "#3b82f6" : "#16a34a";
  const glowColor   = wan ? "#60a5fa" : "#4ade80";
  return (
    <svg width="42" height="30" viewBox="0 0 34 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="3" width="32" height="18" rx="2"
        fill={connected ? activeBg : "var(--surface-hover)"}
        stroke={connected ? activeStroke : "var(--border)"} strokeWidth="1.2" />
      <rect x="5" y="6" width="24" height="13" rx="1"
        fill="var(--surface)" stroke={connected ? activeStroke : "var(--border)"} strokeWidth="0.8" />
      {[0,1,2,3,4,5,6,7].map((i) => (
        <rect key={i} x={6.5 + i * 2.6} y={7} width={1.5} height={6} rx={0.3}
          fill={connected ? (i % 2 === 0 ? activeColor : activeDim) : "var(--border)"}
          opacity={connected ? 1 : 0.3} />
      ))}
      <rect x="13" y="1" width="8" height="3" rx="0.6"
        fill={connected ? activeBg : "var(--surface-hover)"}
        stroke={connected ? activeStroke : "var(--border)"} strokeWidth="0.8" />
      {connected && <rect x="1" y="3" width="32" height="18" rx="2" fill={glowColor} fillOpacity="0.06" />}
    </svg>
  );
}

function PortCard({ port }: { port: PortInfo }) {
  const isWan = port.type === "wan";
  const hasTraffic = (port.statistics?.rx_bytes ?? 0) > 0 || (port.statistics?.tx_bytes ?? 0) > 0;
  const connected = port.carrier || (port.speed ?? 0) > 0 || hasTraffic;
  const speedLabel = port.speed != null
    ? port.speed >= 1000 ? `${port.speed / 1000}G` : `${port.speed}M`
    : null;
  const s = port.statistics;

  const activeBorder = isWan ? "border-blue-500/30" : "border-green-500/25";
  const activeText   = isWan ? "text-blue-400" : "text-green-400";
  const activeDot    = isWan ? "bg-blue-500" : "bg-green-500";
  const label        = isWan ? "WAN" : port.name.toUpperCase();

  return (
    <Card className={`overflow-hidden ${connected ? activeBorder : ""}`}>
      <div className="px-4 py-4 flex flex-col items-center gap-2">
        <div className="w-full flex items-center justify-between mb-0.5">
          <span className="text-[11px] font-bold tracking-wide">{label}</span>
          <span className={`w-1.5 h-1.5 rounded-full ${connected ? activeDot : "bg-[var(--border)]"}`} />
        </div>

        <RJ45Icon connected={connected} wan={isWan} />

        <span className={`text-[10px] font-semibold leading-none ${connected ? activeText : "text-[var(--foreground-muted)]"}`}>
          {connected ? (speedLabel ?? "linked") : "no link"}
        </span>

        <div className="w-full border-t border-[var(--border)] mt-1 pt-2 grid grid-cols-2 gap-2 text-center">
          <div className="min-w-0">
            <p className="text-[10px] text-[var(--foreground-muted)] flex items-center justify-center gap-1">
              <ArrowUpRight className="w-3 h-3 text-indigo-400 shrink-0" /> TX
            </p>
            <p className="text-[11px] font-semibold tabular-nums mt-1">
              <span className="sm:hidden">{s?.tx_bytes != null ? fmtCompact(s.tx_bytes) : "—"}</span>
              <span className="hidden sm:inline">{s?.tx_bytes != null ? fmt(s.tx_bytes) : "—"}</span>
            </p>
          </div>

          <div className="min-w-0">
            <p className="text-[10px] text-[var(--foreground-muted)] flex items-center justify-center gap-1">
              <ArrowDownLeft className="w-3 h-3 text-green-400 shrink-0" /> RX
            </p>
            <p className="text-[11px] font-semibold tabular-nums mt-1">
              <span className="sm:hidden">{s?.rx_bytes != null ? fmtCompact(s.rx_bytes) : "—"}</span>
              <span className="hidden sm:inline">{s?.rx_bytes != null ? fmt(s.rx_bytes) : "—"}</span>
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}


function PortStatus({ ports }: { ports: PortInfo[] }) {
  return (
    <section className="w-full min-w-0">
      <h2 className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">
        Port Status
      </h2>

      {ports.length > 0 ? (
        <div
          className="grid grid-cols-2 gap-3 w-full"
          style={{ ["--cols" as string]: Math.min(ports.length, 6) }}
          ref={(el) => {
            if (!el) return;
            const apply = () => {
              el.style.gridTemplateColumns = window.innerWidth >= 640
                ? `repeat(${Math.min(ports.length, 6)}, minmax(0, 1fr))`
                : "";
            };
            apply();
            window.addEventListener("resize", apply);
            return () => window.removeEventListener("resize", apply);
          }}
        >
          {ports.map((port) => (
            <PortCard key={port.name} port={port} />
          ))}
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
  const [pollOpen, setPollOpen] = useState(false);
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
            <DropdownMenu
              open={pollOpen}
              onOpenChange={setPollOpen}
              align="right"
              minWidth={136}
              trigger={
                <button
                  type="button"
                  aria-label="Polling interval"
                  aria-expanded={pollOpen}
                  onClick={() => setPollOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs pl-2.5 pr-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:border-blue-500/50 focus:outline-none focus:border-blue-500 cursor-pointer transition-colors"
                >
                  <span>{interval === "Manual" || interval === "Live" ? interval : `Every ${interval}`}</span>
                  <ChevronDown className={`w-3 h-3 transition-transform ${pollOpen ? "rotate-180" : ""}`} />
                </button>
              }
            >
              {INTERVALS.map(({ label }) => {
                const selected = label === interval;
                return (
                  <DropdownItem
                    key={label}
                    onClick={() => {
                      setPollOpen(false);
                      setInterval_(label);
                      if (label !== "Manual") void refresh();
                    }}
                  >
                    <span className="flex-1">{label === "Manual" || label === "Live" ? label : `Every ${label}`}</span>
                    {selected && <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
                  </DropdownItem>
                );
              })}
            </DropdownMenu>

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

      {/* UniFi-style Live Topology & Health Strip */}
      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--foreground-muted)]">
            Network Topology
          </span>
          <span className="text-[11px] font-mono text-[var(--foreground-muted)]">
            {wan?.up ? "ISP Healthy" : "ISP Disconnected"} · {s.blockedPct}% DNS blocked
          </span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] items-center gap-2.5">
          <Link
            href="/network"
            className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)]/60 hover:border-blue-500/40 transition-colors min-w-0"
          >
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 ${wan?.up ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400" : "bg-red-500/15 border-red-500/30 text-red-400"}`}>
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">Internet</div>
              <div className="text-[11px] font-mono text-[var(--foreground-muted)] truncate">
                {wan?.["ipv4-address"]?.[0]?.address ?? (wan?.up ? "Connected" : "Offline")}
              </div>
            </div>
          </Link>

          <div className={`hidden md:block w-6 h-0.5 rounded-full ${wan?.up ? "bg-emerald-500/60" : "bg-red-500/40"}`} />

          <Link
            href="/settings"
            className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)]/60 hover:border-blue-500/40 transition-colors min-w-0"
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center border bg-blue-500/15 border-blue-500/30 text-blue-400 shrink-0">
              <Router className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{routerName}</div>
              <div className="text-[11px] font-mono text-[var(--foreground-muted)] truncate">
                CPU {s.load1} · RAM {s.memPct}%
              </div>
            </div>
          </Link>

          <div className="hidden md:block w-6 h-0.5 rounded-full bg-blue-500/50" />

          <Link
            href="/wifi"
            className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)]/60 hover:border-blue-500/40 transition-colors min-w-0"
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center border bg-indigo-500/15 border-indigo-500/30 text-indigo-400 shrink-0">
              <Wifi className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">WiFi & LAN</div>
              <div className="text-[11px] font-mono text-[var(--foreground-muted)] truncate">
                {wifis.length} radios · {ports.filter((p) => p.up).length}/{ports.length} ports
              </div>
            </div>
          </Link>

          <div className="hidden md:block w-6 h-0.5 rounded-full bg-indigo-500/50" />

          <Link
            href="/clients"
            className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)]/60 hover:border-blue-500/40 transition-colors min-w-0"
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center border bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">Clients</div>
              <div className="text-[11px] font-mono text-[var(--foreground-muted)] truncate">
                {s.clientCount} online
              </div>
            </div>
          </Link>
        </div>
      </Card>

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
              barColor="bg-blue-500"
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
                    : "bg-blue-500"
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
          <Card className="transition-colors group-hover:border-blue-500/40">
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
          <Card className="transition-colors group-hover:border-blue-500/40">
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
                <Card className="transition-colors group-hover:border-blue-500/40">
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
