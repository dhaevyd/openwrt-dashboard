"use client";
import { useEffect, useRef, useState } from "react";
import { HardDrive, ChevronDown, ChevronRight, Layers, ExternalLink, Usb, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { MountPoint, BlockDevice, UsbDevice, StorageData } from "@/lib/storage";

function fmt(bytes: number): string {
  if (bytes === 0) return "0 B";
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes < 1024 ** 4) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 4).toFixed(2)} TB`;
}

function barColor(pct: number) {
  return pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-400" : "bg-emerald-500";
}

function UsageBar({ pct, className = "" }: { pct: number; className?: string }) {
  return (
    <div className={`w-full h-1.5 rounded-full bg-white/10 overflow-hidden ${className}`}>
      <div className={`h-full rounded-full transition-all ${barColor(pct)}`} style={{ width: `${Math.min(pct, 100)}%` }} />
    </div>
  );
}

function MountRow({ m, usbInfo }: { m: MountPoint; usbInfo?: UsbDevice }) {
  const label = usbInfo
    ? [usbInfo.vendor, usbInfo.name ?? usbInfo.product].filter(Boolean).join(" ") || null
    : null;

  return (
    <div className="rounded-lg border border-[var(--border)] bg-white/[0.02] p-3 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-mono text-sm text-[var(--foreground)] truncate">{m.target}</div>
          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
            <span className="text-xs text-[var(--foreground-muted)] truncate">{m.device}</span>
            {m.fs && <Badge variant="muted" className="text-[10px] px-1.5 py-0">{m.fs}</Badge>}
            {label && (
              <span className="flex items-center gap-1 text-xs text-indigo-400">
                <Usb className="w-3 h-3" />{label}
              </span>
            )}
          </div>
        </div>
        <div className="text-right shrink-0">
          <span className={`text-sm font-semibold ${m.percent >= 90 ? "text-red-400" : m.percent >= 70 ? "text-amber-400" : "text-[var(--foreground)]"}`}>
            {m.percent}%
          </span>
          <div className="text-xs text-[var(--foreground-muted)] mt-0.5">{fmt(m.used)} / {fmt(m.size)}</div>
        </div>
      </div>
      <UsageBar pct={m.percent} />
      <div className="flex justify-between text-xs text-[var(--foreground-muted)]">
        <span>{fmt(m.used)} used</span>
        <span className="font-medium text-[var(--foreground)]">{fmt(m.free)} free</span>
      </div>
    </div>
  );
}

/** USB device that is plugged in but has no matching mount point */
function UnmountedUsbRow({ usb }: { usb: UsbDevice }) {
  const label = [usb.vendor, usb.name ?? usb.product].filter(Boolean).join(" ") || "Unknown USB device";
  return (
    <div className="rounded-lg border border-dashed border-[var(--border)] bg-white/[0.01] p-3 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <Usb className="w-4 h-4 text-[var(--foreground-muted)] shrink-0" />
        <div>
          <div className="text-sm text-[var(--foreground)]">{label}</div>
          {usb.id && <div className="text-xs text-[var(--foreground-muted)] font-mono">{usb.id}</div>}
        </div>
      </div>
      <Badge variant="muted" className="text-[10px] shrink-0">physical drive</Badge>
    </div>
  );
}

type Group = {
  id: string;
  label: string;
  icon: React.ReactNode;
  mounts: MountPoint[];
  unmountedUsb: UsbDevice[];
  usbByDevice: Map<string, UsbDevice>;
  totalFree: number;
  totalSize: number;
  totalUsed: number;
  pct: number;
  empty: boolean;
};

function GroupSection({ group, defaultOpen }: { group: Group; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const Chevron = open ? ChevronDown : ChevronRight;
  const itemCount = group.mounts.length + group.unmountedUsb.length;

  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between gap-3 px-1 py-2 group">
        <div className="flex items-center gap-2 min-w-0">
          <Chevron className="w-3.5 h-3.5 text-[var(--foreground-muted)] group-hover:text-[var(--foreground)] transition-colors shrink-0" />
          <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--foreground)]">
            {group.icon}
            {group.label}
          </span>
          <span className="text-xs text-[var(--foreground-muted)]">
            {group.empty ? "empty" : `${itemCount} ${itemCount === 1 ? "mount" : "mounts"}`}
          </span>
        </div>
        {!group.empty && (
          <div className="hidden sm:flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <div className="w-24 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className={`h-full rounded-full ${barColor(group.pct)}`} style={{ width: `${Math.min(group.pct, 100)}%` }} />
              </div>
              <span className="text-xs text-[var(--foreground-muted)]">{group.pct}%</span>
            </div>
            <span className="text-xs text-[var(--foreground-muted)]">
              <span className="text-[var(--foreground)] font-medium">{fmt(group.totalFree)}</span> free of {fmt(group.totalSize)}
            </span>
          </div>
        )}
      </button>

      {open && (
        <div className="mt-2 space-y-2 pl-2 sm:pl-5">
          {!group.empty && (
            <div className="sm:hidden rounded-lg border border-[var(--border)] bg-white/[0.02] px-3 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--foreground-muted)]">{group.pct}% used</span>
                <span className="text-[var(--foreground-muted)]">
                  <span className="text-[var(--foreground)] font-medium">{fmt(group.totalFree)}</span> free of {fmt(group.totalSize)}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className={`h-full rounded-full ${barColor(group.pct)}`} style={{ width: `${Math.min(group.pct, 100)}%` }} />
              </div>
            </div>
          )}
          {group.empty && <p className="text-xs text-[var(--foreground-muted)] py-1">Nothing here.</p>}
          {group.mounts.map((m) => (
            <MountRow key={m.target} m={m} usbInfo={group.usbByDevice.get(m.device)} />
          ))}
          {group.unmountedUsb.map((u, i) => (
            <UnmountedUsbRow key={u.id ?? i} usb={u} />
          ))}
        </div>
      )}
    </div>
  );
}

function BlockSection({ devices }: { devices: BlockDevice[] }) {
  const [open, setOpen] = useState(devices.length > 0);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-2 px-1 py-2 group">
        <Chevron className="w-3.5 h-3.5 text-[var(--foreground-muted)] group-hover:text-[var(--foreground)] transition-colors" />
        <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--foreground)]">
          <HardDrive className="w-3.5 h-3.5 text-[var(--foreground-muted)]" />
          Block Devices
        </span>
        <span className="text-xs text-[var(--foreground-muted)]">
          {devices.length === 0 ? "none" : `${devices.length} device${devices.length !== 1 ? "s" : ""}`}
        </span>
      </button>
      {open && (
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 pl-2 sm:pl-5">
          {devices.length === 0 ? (
            <p className="text-xs text-[var(--foreground-muted)] py-1">No block devices found.</p>
          ) : (
            devices.map((dev, i) => (
              <div key={i} className="rounded-lg border border-[var(--border)] bg-white/[0.02] p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm text-[var(--foreground)]">{dev.dev}</span>
                  {dev.removable && <Badge variant="muted" className="text-[10px] px-1.5 py-0 border-indigo-400/40 text-indigo-400">Removable</Badge>}
                </div>
                {(dev.vendor || dev.model) && (
                  <div className="text-xs text-[var(--foreground-muted)]">{[dev.vendor, dev.model].filter(Boolean).join(" ")}</div>
                )}
                {dev.size != null && <div className="text-xs font-medium text-[var(--foreground-muted)]">{fmt(dev.size)}</div>}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function StorageClient({ initial }: { initial: StorageData }) {
  const [data, setData] = useState<StorageData>(initial);
  const [updatedAt, setUpdatedAt] = useState<Date>(new Date());
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      const res = await fetch("/api/router/storage", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData({ mounts: json.mounts, blockDevices: json.blockDevices, usbDevices: json.usbDevices });
      setUpdatedAt(new Date());
    } catch {
      // keep last good snapshot on transient errors
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    timer.current = setInterval(refresh, 15000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { mounts, blockDevices, usbDevices } = data;
  const systemFs = new Set(["tmpfs", "overlayfs", "rootfs", "proc", "sysfs", "devtmpfs", "debugfs", "cgroup", "none"]);
  const systemPrefixes = ["/rom", "/overlay", "/tmp", "/dev", "/sys", "/proc"];

  const isSystem = (m: MountPoint) =>
    m.target === "/" ||
    systemPrefixes.some((p) => m.target === p || m.target.startsWith(p + "/")) ||
    systemFs.has(m.fs);

  const systemMounts = mounts.filter(isSystem);
  const externalMounts = mounts.filter((m) => !isSystem(m));

  // Map USB devices by their block dev path (e.g. /dev/sda) for inline display
  const usbByDev = new Map<string, UsbDevice>();
  for (const u of usbDevices) {
    if (u.dev) usbByDev.set(u.dev, u);
  }

  // Find USB devices that have no matching mount (plugged but unmounted)
  const mountedDevices = new Set(externalMounts.map((m) => m.device));
  const unmountedUsb = usbDevices.filter((u) => !u.dev || !mountedDevices.has(u.dev));

  function groupStats(ms: MountPoint[]) {
    const totalSize = ms.reduce((a, m) => a + m.size, 0);
    const totalUsed = ms.reduce((a, m) => a + m.used, 0);
    const totalFree = ms.reduce((a, m) => a + m.free, 0);
    return { totalSize, totalUsed, totalFree, pct: totalSize > 0 ? Math.round((totalUsed / totalSize) * 100) : 0 };
  }

  const allStats = groupStats(mounts);
  const extStats = groupStats(externalMounts);
  const sysStats = groupStats(systemMounts);

  const groups: Group[] = [
    {
      id: "external",
      label: "External Storage",
      icon: <ExternalLink className="w-3.5 h-3.5 text-indigo-400" />,
      mounts: externalMounts,
      unmountedUsb,
      usbByDevice: usbByDev,
      ...extStats,
      empty: externalMounts.length === 0 && unmountedUsb.length === 0,
    },
    {
      id: "system",
      label: "System",
      icon: <Layers className="w-3.5 h-3.5 text-[var(--foreground-muted)]" />,
      mounts: systemMounts,
      unmountedUsb: [],
      usbByDevice: new Map(),
      ...sysStats,
      empty: systemMounts.length === 0,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold">Storage</h1>
          <button
            onClick={refresh}
            disabled={loading}
            className="flex items-center gap-1.5 text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors disabled:opacity-50 shrink-0 mt-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            {updatedAt.toLocaleTimeString()}
          </button>
        </div>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">
          Disks, mount points and connected USB devices
        </p>
      </div>

      {/* Total summary */}
      {mounts.length > 0 && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-[var(--foreground)]">Total across all mounts</span>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-[var(--foreground-muted)]">{fmt(allStats.totalUsed)} used</span>
              <span className="font-semibold text-[var(--foreground)]">{fmt(allStats.totalFree)} free</span>
              <span className="text-[var(--foreground-muted)]">of {fmt(allStats.totalSize)}</span>
            </div>
          </div>
          <UsageBar pct={allStats.pct} />
          <div className="flex gap-4 text-xs text-[var(--foreground-muted)]">
            {externalMounts.length > 0 && (
              <span>External: <span className="text-[var(--foreground)]">{fmt(extStats.totalFree)} free</span></span>
            )}
            {systemMounts.length > 0 && (
              <span>System: <span className="text-[var(--foreground)]">{fmt(sysStats.totalFree)} free</span></span>
            )}
          </div>
        </Card>
      )}

      {/* Mount groups */}
      <Card className="p-4 divide-y divide-[var(--border)]">
        {groups.map((g, i) => (
          <div key={g.id} className={i > 0 ? "pt-4" : ""}>
            <GroupSection group={g} defaultOpen={!g.empty} />
          </div>
        ))}
      </Card>

      {/* Block Devices */}
      <Card className="p-4">
        <BlockSection devices={blockDevices} />
      </Card>
    </div>
  );
}
