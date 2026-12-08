"use client";
import { useEffect, useState } from "react";

function fmt(bps: number) {
  if (bps < 1024) return `${bps} B/s`;
  if (bps < 1024 ** 2) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${(bps / 1024 ** 2).toFixed(2)} MB/s`;
}

function Sparkline({ data, color, height = 32 }: { data: number[]; color: string; height?: number }) {
  if (!data.length) return <svg width="100%" height={height} />;
  const max = Math.max(...data, 1);
  const w = 120, h = height;
  const step = w / (data.length - 1 || 1);
  const pts = data.map((v, i) => `${i * step},${h - (v / max) * h}`).join(" ");
  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <polyline fill="none" stroke={color} strokeWidth="1.5" points={pts} />
    </svg>
  );
}

export function BandwidthSparkline({ device = "br-lan", label = "LAN" }: { device?: string; label?: string }) {
  const [samples, setSamples] = useState<{ rx: number; tx: number }[]>([]);

  useEffect(() => {
    const poll = async () => {
      const res = await fetch(`/api/router/bandwidth?device=${device}`).catch(() => null);
      if (!res?.ok) return;
      const data = await res.json();
      setSamples(data.samples ?? []);
    };
    poll();
    const id = setInterval(poll, 3000);
    return () => clearInterval(id);
  }, [device]);

  const latest = samples[samples.length - 1];
  const rxData = samples.map((s) => s.rx);
  const txData = samples.map((s) => s.tx);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs text-[var(--foreground-muted)]">
        <span>{label}</span>
        {latest && (
          <span className="font-mono">
            ↓ {fmt(latest.rx)} · ↑ {fmt(latest.tx)}
          </span>
        )}
      </div>
      <div className="flex gap-1">
        <div className="flex-1"><Sparkline data={rxData} color="#34d399" /></div>
        <div className="flex-1"><Sparkline data={txData} color="#818cf8" /></div>
      </div>
      <div className="flex justify-between text-[10px] text-[var(--foreground-muted)]">
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-0.5 bg-green-400" /> RX</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-0.5 bg-indigo-400" /> TX</span>
      </div>
    </div>
  );
}
