"use client";
import { useState } from "react";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity } from "lucide-react";
import { AdGuardHistory } from "@/components/adguard-history";

const RANGES = [
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
  { label: "All", days: 0 },
] as const;

export function AdGuardHistoryCard({ queries, blocked }: { queries: number[]; blocked: number[] }) {
  const [days, setDays] = useState<number>(0);
  const available = Array.isArray(queries) ? queries.length : 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[var(--foreground-muted)]" />
          <CardTitle>Query History</CardTitle>
        </div>
        <div className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r.label}
              onClick={() => setDays(r.days)}
              className={`px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                days === r.days
                  ? "bg-indigo-500/15 text-indigo-400"
                  : "text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </CardHeader>
      <AdGuardHistory queries={queries} blocked={blocked} days={days || undefined} height={140} />
      <p className="text-[10px] text-[var(--foreground-muted)] mt-2 text-right">
        {days === 0 ? `all ${available} days` : `last ${Math.min(days, available)} days`}
      </p>
    </Card>
  );
}
