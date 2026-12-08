"use client";
import { useCallback, useEffect, useState } from "react";
import { MemoryStick, X, RefreshCw, Loader2, AlertCircle } from "lucide-react";

type Memory = {
  total: number;
  free: number;
  available: number;
  cached: number;
  buffered: number;
  shared: number;
};
type Proc = { pid?: number | string; user: string; command: string; memPct: number; vsz: number };
type Data = { memory: Memory; processes: Proc[]; updatedAt?: string };

function fmt(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function MemoryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/router/memory", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData(json);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void load();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, load, onClose]);

  if (!open) return null;

  const m = data?.memory;
  const used = m ? Math.max(m.total - m.free, 0) : 0;
  const usedPct = m && m.total ? Math.round((used / m.total) * 100) : 0;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-lg max-h-[85vh] flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2">
            <MemoryStick className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm font-semibold">Memory Usage</h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => void load()}
              disabled={loading}
              title="Refresh"
              className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={onClose}
              title="Close"
              className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-words">{error}</span>
            </div>
          )}

          {/* Aggregate */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--foreground-muted)]">Used</span>
              <span className="font-semibold tabular-nums">
                {fmt(used)} <span className="text-[var(--foreground-muted)] font-normal">/ {fmt(m?.total ?? 0)} ({usedPct}%)</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full ${usedPct > 80 ? "bg-red-500" : usedPct > 60 ? "bg-amber-500" : "bg-indigo-500"}`}
                style={{ width: `${Math.min(usedPct, 100)}%` }}
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              {[
                ["Available", m?.available],
                ["Free", m?.free],
                ["Cached", m?.cached],
                ["Buffered", m?.buffered],
              ].map(([label, val]) => (
                <div key={label as string} className="rounded-lg border border-[var(--border)] bg-white/[0.02] px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--foreground-muted)]">{label as string}</div>
                  <div className="text-xs font-mono mt-0.5">{fmt((val as number) ?? 0)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Top RAM users */}
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--foreground-muted)]">Top RAM users</h3>
              <span className="text-[10px] text-[var(--foreground-muted)]">by virtual size (VSZ)</span>
            </div>
            {!data && loading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-8 rounded-lg bg-white/5 animate-pulse" />
                ))}
              </div>
            ) : data && data.processes.length === 0 ? (
              <p className="text-sm text-[var(--foreground-muted)]">No process data.</p>
            ) : (
              <div className="rounded-lg border border-[var(--border)] overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--foreground-muted)]">
                      <th className="text-left font-medium px-2.5 py-1.5">User</th>
                      <th className="text-left font-medium px-2.5 py-1.5">Command</th>
                      <th className="text-right font-medium px-2.5 py-1.5">RAM%</th>
                      <th className="text-right font-medium px-2.5 py-1.5">VSZ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data?.processes.map((p, i) => (
                      <tr key={`${p.pid ?? i}`} className="hover:bg-white/[0.02]">
                        <td className="px-2.5 py-1.5 text-[var(--foreground-muted)] whitespace-nowrap">{p.user || "—"}</td>
                        <td className="px-2.5 py-1.5">
                          <span className="font-mono text-indigo-300 break-all line-clamp-1">{p.command || "—"}</span>
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums">
                          <span className={`font-semibold ${p.memPct >= 5 ? "text-red-400" : p.memPct >= 2 ? "text-amber-400" : ""}`}>
                            {p.memPct}%
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums text-[var(--foreground-muted)]">{fmt(p.vsz)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <p className="text-[10px] text-[var(--foreground-muted)] leading-relaxed">
            Per-process RSS is not exposed by rpcd. VSZ = virtual memory size, so RAM% is an
            upper bound and can exceed 100% of physical RAM (AdGuard/vpn-manager map large
            address spaces). Aggregate numbers come from <span className="font-mono">system.info</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
