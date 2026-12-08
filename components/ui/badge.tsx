import { clsx } from "clsx";

type Variant = "success" | "warning" | "danger" | "muted" | "accent";

const styles: Record<Variant, string> = {
  success: "bg-green-500/10 text-green-400 border-green-500/20",
  warning: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  danger: "bg-red-500/10 text-red-400 border-red-500/20",
  muted: "bg-white/5 text-[var(--foreground-muted)] border-white/10",
  accent: "bg-indigo-500/10 text-indigo-400 border-indigo-500/20",
};

export function Badge({ children, variant = "muted", className }: { children: React.ReactNode; variant?: Variant; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border", styles[variant], className)}>
      {children}
    </span>
  );
}
