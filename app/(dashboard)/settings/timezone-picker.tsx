"use client";
import { useState, useMemo } from "react";
import { Check, Search } from "lucide-react";

type Props = {
  timezones: Record<string, string>; // { zonename: "UTC offset string" }
  currentTz: string; // current timezone value e.g. "UTC" or "America/New_York"
};

export function TimezonePicker({ timezones, currentTz }: Props) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(currentTz);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entries = useMemo(
    () =>
      Object.entries(timezones)
        .filter(([name]) => name.toLowerCase().includes(query.toLowerCase()))
        .sort(([a], [b]) => a.localeCompare(b)),
    [timezones, query]
  );

  async function save() {
    const offset = timezones[selected];
    if (!offset) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "timezone_set",
          params: { timezone: offset, zonename: selected },
        }),
      });
      if (!res.ok) throw new Error("Request failed");
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)]" />
        <input
          type="text"
          placeholder="Search timezone…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          className="w-full pl-8 pr-3 py-1.5 text-sm rounded-lg bg-white/5 border border-[var(--border)] focus:outline-none focus:border-indigo-500/50 text-[var(--foreground)]"
        />
      </div>

      <div className="max-h-48 overflow-y-auto rounded-lg border border-[var(--border)] divide-y divide-[var(--border)]">
        {entries.map(([name, offset]) => (
          <button
            key={name}
            onClick={() => setSelected(name)}
            className={`w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-white/[0.04] transition-colors ${
              selected === name ? "bg-indigo-500/10 text-indigo-300" : "text-[var(--foreground)]"
            }`}
          >
            <span className="font-mono">{name}</span>
            <span className="text-[var(--foreground-muted)]">{offset}</span>
          </button>
        ))}
        {entries.length === 0 && (
          <div className="px-3 py-4 text-xs text-center text-[var(--foreground-muted)]">No results</div>
        )}
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={saving || selected === currentTz}
          className="px-4 py-1.5 rounded-lg bg-indigo-500/15 text-indigo-300 text-sm hover:bg-indigo-500/25 disabled:opacity-50 transition-colors"
        >
          {saving ? "Saving…" : "Apply Timezone"}
        </button>
        {saved && (
          <span className="flex items-center gap-1 text-green-400 text-xs">
            <Check className="w-3.5 h-3.5" /> Saved
          </span>
        )}
        {error && <span className="text-red-400 text-xs">{error}</span>}
        <span className="ml-auto text-xs text-[var(--foreground-muted)] font-mono">{selected}</span>
      </div>
    </div>
  );
}
