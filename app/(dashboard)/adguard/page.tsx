import { adguard, adguardUrl } from "@/lib/router";
import { Badge } from "@/components/ui/badge";
import { Lock, ExternalLink } from "lucide-react";
import { AdGuardView } from "./adguard-view";

export const revalidate = 60;

function toEntries(val: unknown): [string, number][] {
  if (!val) return [];
  if (Array.isArray(val)) return val.flatMap((x: Record<string, number>) => Object.entries(x) as [string, number][]);
  if (typeof val === "object") return Object.entries(val as Record<string, number>);
  return [];
}

export default async function AdGuardPage() {
  const agUrl = adguardUrl();
  const [stats, status, rewrites, filtering, querylog] = await Promise.all([
    adguard("/control/stats"),
    adguard("/control/status"),
    adguard("/control/rewrite/list").catch(() => null),
    adguard("/control/filtering/status").catch(() => null),
    adguard("/control/querylog?limit=200").catch(() => null),
  ]);

  if (!stats || !status) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">AdGuard Home</h1>
          <p className="text-sm text-[var(--foreground-muted)] mt-0.5">DNS filtering, rewrites and blocklists</p>
        </div>
        <div className="flex items-center gap-3 p-6 rounded-xl border border-amber-500/20 bg-amber-500/5">
          <Lock className="w-5 h-5 text-amber-400" />
          <div>
            <p className="font-medium">AdGuard credentials required</p>
            <p className="text-sm text-[var(--foreground-muted)]">Set ADGUARD_USER and ADGUARD_PASS in .env and restart</p>
          </div>
        </div>
      </div>
    );
  }

  const blockedPct = Math.round((stats.num_blocked_filtering / Math.max(stats.num_dns_queries, 1)) * 100);
  const topBlocked = toEntries(stats.top_blocked_domains).slice(0, 10);
  const topQueried = toEntries(stats.top_queried_domains).slice(0, 10);
  const topClients = toEntries(stats.top_clients).slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">AdGuard Home</h1>
          <p className="text-sm text-[var(--foreground-muted)] mt-0.5">DNS filtering, rewrites and blocklists</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {agUrl && (
            <a
              href={agUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 hover:bg-green-500 px-3 py-1.5 text-sm font-medium text-white transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Manage AdGuard
            </a>
          )}
          <Badge variant={status.running ? "success" : "danger"}>
            <span className={`w-1.5 h-1.5 rounded-full mr-1.5 inline-block ${status.running ? "bg-green-400" : "bg-red-400"}`} />
            {status.running ? "Running" : "Stopped"}
          </Badge>
        </div>
      </div>
      <AdGuardView
        stats={stats}
        blockedPct={blockedPct}
        topBlocked={topBlocked}
        topQueried={topQueried}
        topClients={topClients}
        rewrites={Array.isArray(rewrites) ? rewrites : []}
        filters={filtering?.filters ?? []}
        querylog={querylog?.data ?? []}
      />
    </div>
  );
}
