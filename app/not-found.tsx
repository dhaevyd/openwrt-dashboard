import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center space-y-3">
        <p className="text-5xl font-bold text-[var(--foreground-muted)]">404</p>
        <p className="text-sm text-[var(--foreground-muted)]">Page not found</p>
        <Link href="/" className="text-sm text-indigo-400 hover:text-indigo-300 transition-colors">
          ← Back to overview
        </Link>
      </div>
    </div>
  );
}
