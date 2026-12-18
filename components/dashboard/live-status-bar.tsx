"use client";

import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Search } from "lucide-react";

function fmtRate(bytesPerSec: number) {
  const bits = bytesPerSec * 8;
  if (bits < 1_000) return `${bits} bps`;
  if (bits < 1_000_000) return `${(bits / 1_000).toFixed(0)} Kbps`;
  return `${(bits / 1_000_000).toFixed(1)} Mbps`;
}

export function LiveStatusBar({ platform }: { platform: "openwrt" | "unifi" }) {
  const [rate, setRate] = useState<{ rx: number; tx: number } | null>(null);

  useEffect(() => {
    if (platform !== "openwrt") return;
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch("/api/router/bandwidth?device=br-lan", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { samples?: { rx: number; tx: number }[] };
        const last = data.samples?.[data.samples.length - 1];
        if (alive && last) setRate({ rx: last.rx, tx: last.tx });
      } catch {
        /* ignore transient errors */
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 10_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [platform]);

  return (
    <div className="hidden md:flex items-center justify-between h-11 px-8 border-b border-[var(--border)] bg-[var(--surface)]/70 backdrop-blur-sm sticky top-0 z-20">
      <div className="flex items-center gap-4 text-xs font-mono text-[var(--foreground-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span className="text-[var(--foreground)] font-sans font-medium">
            {platform === "unifi" ? "UniFi OS" : "OpenWrt"}
          </span>
        </span>
        {platform === "openwrt" && rate && (
          <>
            <span className="inline-flex items-center gap-1 text-emerald-400/90" title="Live download throughput">
              <ArrowDownLeft className="w-3.5 h-3.5" />
              {fmtRate(rate.rx)}
            </span>
            <span className="inline-flex items-center gap-1 text-blue-400/90" title="Live upload throughput">
              <ArrowUpRight className="w-3.5 h-3.5" />
              {fmtRate(rate.tx)}
            </span>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event("d4rk:open-palette"))}
        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)]/70 text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:border-blue-500/40 transition-colors"
      >
        <Search className="w-3.5 h-3.5" />
        <span>Quick jump</span>
        <kbd className="text-[10px] font-mono opacity-70">⌘K</kbd>
      </button>
    </div>
  );
}
