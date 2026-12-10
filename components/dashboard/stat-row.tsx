import Link from "next/link";

export function StatRow({
  icon,
  label,
  hint,
  value,
  barPct,
  barColor = "bg-indigo-500",
  href,
  onClick,
  expanded,
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  value: React.ReactNode;
  barPct?: number | null;
  barColor?: string;
  href?: string;
  onClick?: () => void;
  expanded?: boolean;
}) {
  const body = (
    <div className="flex items-center justify-between gap-4 py-2.5 w-full text-left">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className={`shrink-0 text-[var(--foreground-muted)] ${expanded ? "text-indigo-400" : ""}`}>{icon}</span>
        <div className="min-w-0">
          <div className="text-sm truncate">{label}</div>
          {hint ? (
            <div className="text-[11px] text-[var(--foreground-muted)] truncate">{hint}</div>
          ) : null}
        </div>
      </div>
      <div className="flex items-center justify-end gap-3 shrink-0">
        {barPct !== undefined && barPct !== null ? (
          <div className="h-2 w-16 rounded-full bg-[var(--nav-hover)] border border-[var(--muted)] overflow-hidden">
            <div
              className={`h-full rounded-full ${barColor}`}
              style={{ width: `${Math.min(Math.max(barPct, 0), 100)}%` }}
            />
          </div>
        ) : null}
        <span className="text-sm font-semibold tabular-nums text-right min-w-[3rem]">{value}</span>
      </div>
    </div>
  );

  if (onClick) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onClick();
          }
        }}
        className="block -mx-2 px-2 rounded-lg transition-colors hover:bg-[var(--nav-hover)] cursor-pointer"
      >
        {body}
      </div>
    );
  }
  if (!href) return body;
  return (
    <Link href={href} className="block -mx-2 px-2 rounded-lg transition-colors hover:bg-[var(--nav-hover)]">
      {body}
    </Link>
  );
}