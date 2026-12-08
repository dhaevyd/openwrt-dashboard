"use client";
import { useMemo, useState } from "react";

type Pt = { x: number; y: number };

function curve(pts: Pt[]): string {
  // Catmull-Rom → cubic bezier. Returns "C..." segments for pts[1..].
  if (pts.length < 2) return "";
  let d = "";
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2.x.toFixed(2)},${p2.y.toFixed(2)}`;
  }
  return d;
}

function band(top: Pt[], bottom: Pt[]): string {
  if (!top.length) return "";
  const bottomRev = [...bottom].reverse();
  const start = bottom[bottom.length - 1];
  return (
    `M${top[0].x.toFixed(2)},${top[0].y.toFixed(2)}` +
    curve(top) +
    ` L${start.x.toFixed(2)},${start.y.toFixed(2)}` +
    curve(bottomRev) +
    " Z"
  );
}

function fmt(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return `${Math.round(n)}`;
}

export function AdGuardHistory({
  queries,
  blocked,
  days,
  height = 64,
}: {
  queries: number[];
  blocked: number[];
  /** number of days to show; omit / 0 = full available stats range */
  days?: number;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const hasData = Array.isArray(queries) && queries.length > 0;
  const n = hasData ? (days && days > 0 ? Math.min(days, queries.length) : queries.length) : 0;
  const q = n > 0 ? queries.slice(-n) : [];
  const b = n > 0 ? blocked.slice(-n).map((v, i) => Math.min(v, q[i] ?? v)) : [];
  const allowed = q.map((v, i) => Math.max(v - (b[i] ?? 0), 0));

  const W = 300;
  const H = height;
  const max = Math.max(...q, 1);
  const step = W / (n - 1 || 1);
  const y = (v: number) => H - (v / max) * H;

  const topPts = q.map((v, i) => ({ x: i * step, y: y(v) }));
  const allowedPts = allowed.map((v, i) => ({ x: i * step, y: y(v) }));
  const zeroPts = q.map((_, i) => ({ x: i * step, y: H }));

  const allowedArea = band(allowedPts, zeroPts);
  const blockedArea = band(topPts, allowedPts);

  const totalQ = q.reduce((a, v) => a + v, 0);
  const totalB = b.reduce((a, v) => a + v, 0);
  const blockPct = totalQ > 0 ? Math.round((totalB / totalQ) * 100) : 0;

  const hoverIdx = hover;
  const hoverX = hoverIdx != null ? hoverIdx * step : 0;

  const labels = useMemo(() => {
    const now = new Date();
    const at = (daysAgo: number) => {
      const d = new Date(now);
      d.setDate(d.getDate() - daysAgo);
      return d.toLocaleDateString([], { month: "short", day: "numeric" });
    };
    return { first: at(n - 1), last: at(0) };
  }, [n]);

  if (!hasData) return null;

  return (
    <div className="pt-2 border-t border-[var(--border)] select-none">
      <div className="flex items-center justify-between text-[10px] text-[var(--foreground-muted)] mb-1.5">
        <span className="uppercase tracking-wider">DNS · {n}d</span>
        <span className="flex items-center gap-2.5">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-green-500/70" />Allowed</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-red-500/80" />Blocked {blockPct}%</span>
        </span>
      </div>

      <div
        className="relative"
        onMouseLeave={() => setHover(null)}
      >
        <svg
          width="100%"
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`DNS queries over last ${n} days, allowed vs blocked`}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = (e.clientX - rect.left) / Math.max(rect.width, 1);
            setHover(Math.min(n - 1, Math.max(0, Math.round(ratio * (n - 1)))));
          }}
        >
          <defs>
            <linearGradient id="agAllowed" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(34,197,94)" stopOpacity="0.55" />
              <stop offset="100%" stopColor="rgb(34,197,94)" stopOpacity="0.08" />
            </linearGradient>
            <linearGradient id="agBlocked" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(239,68,68)" stopOpacity="0.85" />
              <stop offset="100%" stopColor="rgb(239,68,68)" stopOpacity="0.35" />
            </linearGradient>
          </defs>

          {/* mid gridline */}
          <line x1="0" y1={H / 2} x2={W} y2={H / 2} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="2 3" />

          <path d={allowedArea} fill="url(#agAllowed)" />
          <path d={blockedArea} fill="url(#agBlocked)" />
          <path d={`M${topPts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" L")}`} fill="none" stroke="rgb(248,113,113)" strokeWidth="1" strokeOpacity="0.6" vectorEffect="non-scaling-stroke" />

          {hoverIdx != null && (
            <>
              <line x1={hoverX} y1="0" x2={hoverX} y2={H} stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              <circle cx={hoverX} cy={y(q[hoverIdx])} r="2.5" fill="rgb(239,68,68)" />
              <circle cx={hoverX} cy={y(allowed[hoverIdx])} r="2.5" fill="rgb(34,197,94)" />
            </>
          )}
        </svg>

        {hoverIdx != null && (
          <div
            className="pointer-events-none absolute -top-1 z-10 -translate-x-1/2 -translate-y-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-[10px] shadow-lg whitespace-nowrap"
            style={{ left: `${(hoverX / W) * 100}%` }}
          >
            <div className="text-[var(--foreground-muted)] mb-0.5">
              {(() => {
                const d = new Date();
                d.setDate(d.getDate() - (n - 1 - hoverIdx));
                return d.toLocaleDateString([], { month: "short", day: "numeric" });
              })()}
            </div>
            <div className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-green-400" />{fmt(allowed[hoverIdx])} allowed</div>
            <div className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-red-400" />{fmt(b[hoverIdx])} blocked</div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-[10px] text-[var(--foreground-muted)] mt-1">
        <span>{labels.first}</span>
        <span>{labels.last}</span>
      </div>
    </div>
  );
}
