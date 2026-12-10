"use client";
import { useState } from "react";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Shield, TrendingUp, TrendingDown, Trash2, Plus, Search } from "lucide-react";
import { AdGuardHistoryCard } from "@/components/adguard-history-card";

type Rewrite = { domain: string; answer: string; enabled: boolean };
type Filter = { id: number; url: string; name: string; last_updated: string; rules_count: number; enabled: boolean };
type QueryEntry = {
  time: string;
  question: { name: string; type: string };
  client: string;
  client_info?: { name: string };
  reason: string;
  elapsedMs: string;
  answer?: { type: string; value: string }[];
};

interface Props {
  stats: Record<string, number>;
  blockedPct: number;
  topBlocked: [string, number][];
  topQueried: [string, number][];
  topClients: [string, number][];
  rewrites: Rewrite[];
  filters: Filter[];
  querylog: QueryEntry[];
}

const TABS = ["Overview", "Query Log", "DNS Rewrites", "Blocklists"] as const;
type Tab = typeof TABS[number];

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 1) return `${Math.floor(diff / 60000)}m ago`;
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

async function adguardAction(action: string, params: Record<string, unknown>) {
  const res = await fetch("/api/adguard/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, params }),
  });
  return res.json();
}

export function AdGuardView({ stats, blockedPct, topBlocked, topQueried, topClients, rewrites: initRewrites, filters: initFilters, querylog }: Props) {
  const [tab, setTab] = useState<Tab>("Overview");
  const [rewrites, setRewrites] = useState<Rewrite[]>(initRewrites);
  const [filters, setFilters] = useState<Filter[]>(initFilters);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);
  const [newDomain, setNewDomain] = useState("");
  const [newAnswer, setNewAnswer] = useState("");
  const [newFilterUrl, setNewFilterUrl] = useState("");
  const [newFilterName, setNewFilterName] = useState("");
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");

  async function deleteRewrite(r: Rewrite) {
    setDeleting(r.domain);
    await adguardAction("rewrite_delete", { domain: r.domain, answer: r.answer });
    setRewrites(rs => rs.filter(x => !(x.domain === r.domain && x.answer === r.answer)));
    setDeleting(null);
  }

  async function addRewrite() {
    if (!newDomain || !newAnswer) return;
    setAdding(true);
    await adguardAction("rewrite_add", { domain: newDomain, answer: newAnswer });
    setRewrites(rs => [...rs, { domain: newDomain, answer: newAnswer, enabled: true }]);
    setNewDomain(""); setNewAnswer("");
    setAdding(false);
  }

  async function toggleFilter(f: Filter) {
    setToggling(f.id);
    await adguardAction("filter_set_enabled", { url: f.url, name: f.name, enabled: !f.enabled });
    setFilters(fs => fs.map(x => x.id === f.id ? { ...x, enabled: !x.enabled } : x));
    setToggling(null);
  }

  async function addFilter() {
    if (!newFilterUrl || !newFilterName) return;
    setAdding(true);
    await adguardAction("filter_add", { url: newFilterUrl, name: newFilterName });
    setFilters(fs => [...fs, { id: Date.now(), url: newFilterUrl, name: newFilterName, last_updated: new Date().toISOString(), rules_count: 0, enabled: true }]);
    setNewFilterUrl(""); setNewFilterName("");
    setAdding(false);
  }

  const filteredLog = querylog.filter(e =>
    !search ||
    e.question?.name?.includes(search) ||
    e.client?.includes(search) ||
    (e.client_info?.name ?? "").includes(search)
  );

  const inputCls = "text-xs bg-[var(--surface-2,var(--surface))] border border-[var(--border)] rounded-lg px-3 py-2 text-[var(--foreground)] placeholder:text-[var(--foreground-muted)] focus:outline-none focus:border-blue-500/50 w-full";
  const btnCls = "px-3 py-2 rounded-lg text-xs font-medium bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 transition-colors disabled:opacity-50";

  return (
    <div className="space-y-5">
      {/* Tab switcher */}
      <div className="flex gap-1 flex-wrap">
        {TABS.map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              tab === t
                ? "bg-blue-500/15 text-blue-400"
                : "text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Overview */}
      {tab === "Overview" && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: "Total Queries", value: stats.num_dns_queries?.toLocaleString(), color: "text-green-400" },
              { label: "Blocked", value: `${stats.num_blocked_filtering?.toLocaleString()} (${blockedPct}%)`, color: "text-red-400" },
              { label: "Safe Browsing", value: stats.num_replaced_safebrowsing?.toLocaleString(), color: "text-amber-400" },
              { label: "Avg Response", value: `${stats.avg_processing_time?.toFixed(1) ?? "—"} ms`, color: "text-blue-400" },
            ].map(({ label, value, color }) => (
              <Card key={label}>
                <p className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider mb-1">{label}</p>
                <p className={`text-2xl font-semibold ${color}`}>{value ?? "—"}</p>
              </Card>
            ))}
          </div>
          <AdGuardHistoryCard
            queries={(stats as unknown as { dns_queries?: number[] }).dns_queries ?? []}
            blocked={(stats as unknown as { blocked_filtering?: number[] }).blocked_filtering ?? []}
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card>
              <CardHeader><CardTitle>Top Blocked Domains</CardTitle><Shield className="w-4 h-4 text-[var(--foreground-muted)]" /></CardHeader>
              <div className="space-y-2">
                {topBlocked.length === 0 && <p className="text-sm text-[var(--foreground-muted)]">No data</p>}
                {topBlocked.map(([domain, count]) => (
                  <div key={domain} className="flex items-center justify-between gap-4">
                    <span className="text-xs font-mono truncate text-red-300">{domain}</span>
                    <span className="text-xs text-[var(--foreground-muted)] shrink-0">{count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card>
              <CardHeader><CardTitle>Top Queried Domains</CardTitle><TrendingUp className="w-4 h-4 text-[var(--foreground-muted)]" /></CardHeader>
              <div className="space-y-2">
                {topQueried.length === 0 && <p className="text-sm text-[var(--foreground-muted)]">No data</p>}
                {topQueried.map(([domain, count]) => (
                  <div key={domain} className="flex items-center justify-between gap-4">
                    <span className="text-xs font-mono truncate">{domain}</span>
                    <span className="text-xs text-[var(--foreground-muted)] shrink-0">{count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card>
              <CardHeader><CardTitle>Top Clients</CardTitle><TrendingDown className="w-4 h-4 text-[var(--foreground-muted)]" /></CardHeader>
              <div className="space-y-2">
                {topClients.length === 0 && <p className="text-sm text-[var(--foreground-muted)]">No data</p>}
                {topClients.map(([client, count]) => (
                  <div key={client} className="flex items-center justify-between gap-4">
                    <span className="text-xs font-mono truncate text-blue-300">{client}</span>
                    <span className="text-xs text-[var(--foreground-muted)] shrink-0">{count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}

      {/* Query Log */}
      {tab === "Query Log" && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)]" />
            <input
              className={`${inputCls} pl-8`}
              placeholder="Filter by domain or client…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          {/* Desktop table */}
          <Card className="p-0 overflow-x-auto hidden sm:block">
            <table className="w-full table-fixed text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  {["Time", "Domain", "Type", "Client", "Status", "ms"].map(h => (
                    <th key={h} className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredLog.slice(0, 200).map((e, i) => {
                  const blocked = e.reason?.toLowerCase().includes("filter") || e.reason?.toLowerCase().includes("block");
                  const rewrite = e.reason?.toLowerCase().includes("rewrite");
                  const t = new Date(e.time);
                  const clientLabel = e.client_info?.name || e.client;
                  return (
                    <tr key={i} className="hover:bg-white/[0.02] transition-colors">
                      <td className="px-4 py-2.5 text-xs text-[var(--foreground-muted)] font-mono whitespace-nowrap">{t.toLocaleTimeString()}</td>
                      <td className="px-4 py-2.5 text-xs font-mono truncate max-w-[200px]">
                        <span className={blocked ? "text-red-400" : rewrite ? "text-blue-300" : ""}>{e.question?.name}</span>
                      </td>
                      <td className="px-4 py-2.5"><Badge variant="muted">{e.question?.type}</Badge></td>
                      <td className="px-4 py-2.5 text-xs text-blue-300 truncate">{clientLabel}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={blocked ? "danger" : rewrite ? "accent" : "success"}>
                          {blocked ? "Blocked" : rewrite ? "Rewrite" : "Allowed"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[var(--foreground-muted)] font-mono">
                        {parseFloat(e.elapsedMs ?? "0").toFixed(1)}
                      </td>
                    </tr>
                  );
                })}
                {filteredLog.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-[var(--foreground-muted)]">No entries</td></tr>
                )}
              </tbody>
            </table>
          </Card>

          {/* Mobile cards */}
          <div className="sm:hidden space-y-2">
            {filteredLog.slice(0, 100).map((e, i) => {
              const blocked = e.reason?.toLowerCase().includes("filter") || e.reason?.toLowerCase().includes("block");
              const rewrite = e.reason?.toLowerCase().includes("rewrite");
              const clientLabel = e.client_info?.name || e.client;
              return (
                <Card key={i}>
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <span className={`text-xs font-mono truncate ${blocked ? "text-red-400" : rewrite ? "text-blue-300" : "text-[var(--foreground)]"}`}>
                      {e.question?.name}
                    </span>
                    <Badge variant={blocked ? "danger" : rewrite ? "accent" : "success"} className="shrink-0">
                      {blocked ? "Blocked" : rewrite ? "Rewrite" : "Allowed"}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[var(--foreground-muted)]">
                    <span className="text-blue-300">{clientLabel}</span>
                    <span className="font-mono">{new Date(e.time).toLocaleTimeString()} · {parseFloat(e.elapsedMs ?? "0").toFixed(1)}ms</span>
                  </div>
                </Card>
              );
            })}
            {filteredLog.length === 0 && (
              <p className="text-center text-sm text-[var(--foreground-muted)] py-6">No entries</p>
            )}
          </div>
        </div>
      )}

      {/* DNS Rewrites */}
      {tab === "DNS Rewrites" && (
        <div className="space-y-4">
          {/* Desktop table */}
          <Card className="p-0 overflow-x-auto hidden sm:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-5 py-3">Domain</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-5 py-3">Answer</th>
                  <th className="w-16 px-5 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rewrites.map(r => (
                  <tr key={r.domain + r.answer} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3 text-xs font-mono text-blue-300">{r.domain}</td>
                    <td className="px-5 py-3 text-xs font-mono text-[var(--foreground-muted)]">{r.answer}</td>
                    <td className="px-5 py-3">
                      <button disabled={deleting === r.domain} onClick={() => deleteRewrite(r)}
                        className="p-1.5 rounded text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
                {rewrites.length === 0 && (
                  <tr><td colSpan={3} className="px-5 py-6 text-center text-[var(--foreground-muted)] text-sm">No rewrites</td></tr>
                )}
              </tbody>
            </table>
          </Card>

          {/* Mobile cards */}
          <div className="sm:hidden space-y-2">
            {rewrites.map(r => (
              <Card key={r.domain + r.answer}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-blue-300 truncate">{r.domain}</p>
                    <p className="text-[10px] font-mono text-[var(--foreground-muted)] truncate mt-0.5">{r.answer}</p>
                  </div>
                  <button disabled={deleting === r.domain} onClick={() => deleteRewrite(r)}
                    className="p-1.5 rounded text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50 shrink-0">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Card>
            ))}
            {rewrites.length === 0 && (
              <p className="text-center text-sm text-[var(--foreground-muted)] py-6">No rewrites</p>
            )}
          </div>

          <Card>
            <p className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">Add Rewrite</p>
            <div className="flex gap-2 flex-wrap">
              <input className={inputCls} style={{flex:"1 1 160px"}} placeholder="domain.local" value={newDomain} onChange={e => setNewDomain(e.target.value)} />
              <input className={inputCls} style={{flex:"1 1 160px"}} placeholder="192.168.2.x or CNAME" value={newAnswer} onChange={e => setNewAnswer(e.target.value)} />
              <button className={btnCls} disabled={adding || !newDomain || !newAnswer} onClick={addRewrite}>
                <Plus className="w-3.5 h-3.5 inline mr-1" />Add
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* Blocklists */}
      {tab === "Blocklists" && (
        <div className="space-y-4">
          {/* Desktop table */}
          <Card className="p-0 overflow-x-auto hidden sm:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-5 py-3">Name</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-5 py-3">Rules</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-5 py-3 hidden md:table-cell">Updated</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filters.map(f => (
                  <tr key={f.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3">
                      <p className="text-xs font-medium truncate max-w-[200px]">{f.name}</p>
                      <p className="text-[10px] text-[var(--foreground-muted)] font-mono truncate max-w-[200px]">{f.url}</p>
                    </td>
                    <td className="px-5 py-3 text-xs text-[var(--foreground-muted)]">{f.rules_count.toLocaleString()}</td>
                    <td className="px-5 py-3 text-xs text-[var(--foreground-muted)] hidden md:table-cell">{relativeTime(f.last_updated)}</td>
                    <td className="px-5 py-3">
                      <button disabled={toggling === f.id} onClick={() => toggleFilter(f)}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors disabled:opacity-50 ${
                          f.enabled ? "bg-green-500/15 text-green-400 hover:bg-green-500/25" : "bg-[var(--surface)] text-[var(--foreground-muted)] hover:bg-white/5"
                        }`}>
                        {toggling === f.id ? "…" : f.enabled ? "Enabled" : "Disabled"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* Mobile cards */}
          <div className="sm:hidden space-y-2">
            {filters.map(f => (
              <Card key={f.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate">{f.name}</p>
                    <p className="text-[10px] text-[var(--foreground-muted)] mt-0.5">{f.rules_count.toLocaleString()} rules · {relativeTime(f.last_updated)}</p>
                  </div>
                  <button disabled={toggling === f.id} onClick={() => toggleFilter(f)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-medium transition-colors disabled:opacity-50 ${
                      f.enabled ? "bg-green-500/15 text-green-400 hover:bg-green-500/25" : "bg-[var(--surface)] text-[var(--foreground-muted)] hover:bg-white/5"
                    }`}>
                    {toggling === f.id ? "…" : f.enabled ? "Enabled" : "Disabled"}
                  </button>
                </div>
              </Card>
            ))}
          </div>

          <Card>
            <p className="text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider mb-3">Add Blocklist</p>
            <div className="flex gap-2 flex-wrap">
              <input className={inputCls} style={{flex:"1 1 200px"}} placeholder="https://…/list.txt" value={newFilterUrl} onChange={e => setNewFilterUrl(e.target.value)} />
              <input className={inputCls} style={{flex:"1 1 140px"}} placeholder="List name" value={newFilterName} onChange={e => setNewFilterName(e.target.value)} />
              <button className={btnCls} disabled={adding || !newFilterUrl || !newFilterName} onClick={addFilter}>
                <Plus className="w-3.5 h-3.5 inline mr-1" />Add
              </button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
