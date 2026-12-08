"use client";
import { useState } from "react";
import { HardDrive, ChevronDown, ChevronRight } from "lucide-react";
import { StatRow } from "./stat-row";

export type StorageMount = {
  mount: string;
  device: string;
  size: number;
  used: number;
  free: number;
  pct: number;
  barColor: string;
};

function fmt(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes < 1024 ** 4) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 4).toFixed(2)} TB`;
}

export function StorageRows({ mounts }: { mounts: StorageMount[] }) {
  const [open, setOpen] = useState(false);

  if (mounts.length === 0) {
    return <StatRow icon={<HardDrive className="w-4 h-4" />} label="Storage" hint="No mounts reported" value="N/A" />;
  }

  const totalSize = mounts.reduce((a, m) => a + m.size, 0);
  const totalUsed = mounts.reduce((a, m) => a + m.used, 0);
  const totalFree = mounts.reduce((a, m) => a + m.free, 0);
  const totalPct = Math.round((totalUsed / Math.max(totalSize, 1)) * 100);
  const totalBar = totalPct > 90 ? "bg-red-500" : totalPct > 70 ? "bg-amber-500" : "bg-green-500";

  return (
    <div>
      <StatRow
        icon={open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        label="Storage"
        hint={`${mounts.length} ${mounts.length === 1 ? "mount" : "mounts"} · ${fmt(totalFree)} free`}
        value={`${fmt(totalUsed)} / ${fmt(totalSize)}`}
        barPct={totalPct}
        barColor={totalBar}
        onClick={() => setOpen((o) => !o)}
        expanded={open}
      />
      {open && (
        <div className="pl-4 ml-2 border-l border-[var(--border)]">
          {mounts.map((m) => (
            <StatRow
              key={m.mount}
              icon={<HardDrive className="w-3.5 h-3.5" />}
              label={m.mount}
              hint={`${fmt(m.used)} used of ${fmt(m.size)} · ${m.device}`}
              value={`${fmt(m.free)} free`}
              barPct={m.pct}
              barColor={m.barColor}
            />
          ))}
        </div>
      )}
    </div>
  );
}
