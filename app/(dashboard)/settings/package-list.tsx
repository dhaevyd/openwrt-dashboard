"use client";
import { useState, useMemo } from "react";
import { Search } from "lucide-react";

type Props = { packages: Record<string, string> }; // { name: version }

export function PackageList({ packages }: Props) {
  const [query, setQuery] = useState("");

  const entries = useMemo(
    () =>
      Object.entries(packages)
        .filter(([name]) => name.toLowerCase().includes(query.toLowerCase()))
        .sort(([a], [b]) => a.localeCompare(b)),
    [packages, query]
  );

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)]" />
        <input
          type="text"
          placeholder="Filter packages…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          className="w-full pl-8 pr-3 py-1.5 text-sm rounded-lg bg-white/5 border border-[var(--border)] focus:outline-none focus:border-indigo-500/50 text-[var(--foreground)]"
        />
      </div>

      <div className="max-h-72 overflow-x-auto overflow-y-auto rounded-lg border border-[var(--border)]">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-[var(--surface)] border-b border-[var(--border)]">
            <tr>
              <th className="text-left font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-3 py-2">Package</th>
              <th className="text-right font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-3 py-2">Version</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {entries.map(([name, version]) => (
              <tr key={name} className="hover:bg-white/[0.02]">
                <td className="px-3 py-1.5 font-mono">{name}</td>
                <td className="px-3 py-1.5 font-mono text-right text-[var(--foreground-muted)]">{version}</td>
              </tr>
            ))}
            {entries.length === 0 && (
              <tr>
                <td colSpan={2} className="px-3 py-4 text-center text-[var(--foreground-muted)]">No packages match</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
