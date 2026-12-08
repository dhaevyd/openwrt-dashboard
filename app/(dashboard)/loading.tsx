export default function Loading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="space-y-2">
        <div className="h-7 w-48 rounded-md bg-white/10" />
        <div className="h-4 w-72 rounded-md bg-white/5" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="h-4 w-24 rounded bg-white/10" />
            <div className="h-8 w-32 rounded bg-white/5" />
            <div className="h-1.5 w-full rounded-full bg-white/5" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
        <div className="h-4 w-40 rounded bg-white/10" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-10 w-full rounded-lg bg-white/5" />
        ))}
      </div>
    </div>
  );
}
