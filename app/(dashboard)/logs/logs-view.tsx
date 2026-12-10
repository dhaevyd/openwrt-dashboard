"use client";
import { useState, useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ChevronUp, ChevronDown } from "lucide-react";

type Query = {
  time: string;
  question: { name: string; type: string };
  client: string;
  reason: string;
  status: string;
  elapsedMs: string;
};

type Process = {
  PID: string;
  PPID: string;
  USER: string;
  STAT: string;
  VSZ: string;
  "%MEM": string;
  "%CPU": string;
  COMMAND: string;
};

type Connection = {
  bytes: number;
  packets: number;
  layer3: string;
  layer4: string;
  timeout: number;
  src: string;
  dst: string;
  sport: number;
  dport: number;
};

type SortKey = "%CPU" | "%MEM";

function fmtBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}

export function LogsView({
  queries,
  processes,
  connections,
  syslog,
}: {
  queries: Query[];
  processes: Process[];
  connections: Connection[];
  syslog: string[];
}) {
  const [tab, setTab] = useState<"dns" | "processes" | "connections" | "syslog">("dns");
  const [sortKey, setSortKey] = useState<SortKey>("%CPU");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [syslogSearch, setSyslogSearch] = useState("");

  const tabs = [
    { id: "dns" as const, label: `DNS Log (${queries.length})` },
    { id: "processes" as const, label: `Processes (${processes.length})` },
    { id: "connections" as const, label: `Connections (${connections.filter(c => !c.src.startsWith("127.")).length})` },
    { id: "syslog" as const, label: `Syslog (${syslog.length})` },
  ];

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("desc"); }
  }

  const sortedProcs = [...processes].sort((a, b) => {
    const av = parseFloat(a[sortKey]) || 0;
    const bv = parseFloat(b[sortKey]) || 0;
    return sortDir === "desc" ? bv - av : av - bv;
  });

  const sortedConns = connections
    .filter(c => !c.src.startsWith("127.") && !c.dst.startsWith("127."))
    .sort((a, b) => b.bytes - a.bytes);

  const SortIcon = ({ k }: { k: SortKey }) =>
    sortKey === k
      ? sortDir === "desc" ? <ChevronDown className="w-3 h-3 inline ml-0.5" /> : <ChevronUp className="w-3 h-3 inline ml-0.5" />
      : null;

  const filteredSyslog = useMemo(() => {
    if (!syslogSearch.trim()) return syslog;
    const q = syslogSearch.toLowerCase();
    return syslog.filter(l => l.toLowerCase().includes(q));
  }, [syslog, syslogSearch]);

  function syslogLineClass(line: string): string {
    const l = line.toLowerCase();
    if (/\b(emerg|alert|crit|error|err)\b/.test(l)) return "text-red-400/90";
    if (/\b(warn|warning)\b/.test(l)) return "text-amber-400/90";
    if (/\bdebug\b/.test(l)) return "text-[var(--foreground-muted)]";
    return "";
  }

  return (
    <div className="space-y-4">
      {/* Tab switcher — scrolls horizontally on mobile */}
      <div className="flex gap-1 overflow-x-auto pb-1 scrollbar-none -mx-1 px-1">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id
                ? "bg-indigo-500/20 text-indigo-400 border border-indigo-500/40"
                : "text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/5"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* DNS Log */}
      {tab === "dns" && (
        <Card className="p-0">
          {/* Mobile rows */}
          <div className="sm:hidden divide-y divide-[var(--border)]">
            {queries.length === 0 && <p className="px-4 py-8 text-center text-sm text-[var(--foreground-muted)]">No query log available</p>}
            {queries.map((e, i) => {
              const blocked = e.reason?.includes("filter") || e.reason?.includes("blocked");
              const t = new Date(e.time);
              return (
                <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <span className={`text-xs block truncate ${blocked ? "text-red-400" : ""}`}>{e.question?.name}</span>
                    <span className="text-[10px] text-[var(--foreground-muted)] font-mono">{t.toLocaleTimeString()}</span>
                  </div>
                  <Badge variant={blocked ? "danger" : "success"}>{blocked ? "Blocked" : "OK"}</Badge>
                </div>
              );
            })}
          </div>
          {/* Desktop table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full table-fixed text-sm">
              <colgroup>
                <col className="w-24" />
                <col className="w-auto" />
                <col className="w-16" />
                <col className="hidden md:table-column w-28" />
                <col className="w-20" />
                <col className="w-14" />
              </colgroup>
              <thead>
                <tr className="border-b border-[var(--border)]">
                  {["Time","Domain","Type","Client","Status","ms"].map((h,i) => (
                    <th key={h} className={`text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3 ${i===3 ? "hidden md:table-cell" : ""}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {queries.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-[var(--foreground-muted)]">No query log available</td></tr>
                )}
                {queries.map((e, i) => {
                  const blocked = e.reason?.includes("filter") || e.reason?.includes("blocked");
                  const t = new Date(e.time);
                  return (
                    <tr key={i} className="hover:bg-white/[0.02] transition-colors">
                      <td className="px-4 py-2.5 text-xs text-[var(--foreground-muted)] font-mono whitespace-nowrap">{t.toLocaleTimeString()}</td>
                      <td className="px-4 py-2.5 text-xs overflow-hidden">
                        <span className={`block truncate ${blocked ? "text-red-400" : ""}`}>{e.question?.name}</span>
                      </td>
                      <td className="px-4 py-2.5"><Badge variant="muted">{e.question?.type}</Badge></td>
                      <td className="px-4 py-2.5 text-xs text-indigo-300 hidden md:table-cell truncate">{e.client}</td>
                      <td className="px-4 py-2.5"><Badge variant={blocked ? "danger" : "success"}>{blocked ? "Blocked" : "Allowed"}</Badge></td>
                      <td className="px-4 py-2.5 text-xs text-[var(--foreground-muted)] font-mono">{parseFloat(e.elapsedMs ?? "0").toFixed(1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Processes */}
      {tab === "processes" && (
        <Card className="p-0">
          {/* Mobile sort bar */}
          <div className="sm:hidden flex items-center gap-2 px-4 py-2 border-b border-[var(--border)]">
            <span className="text-[10px] uppercase tracking-wider text-[var(--foreground-muted)]">Sort:</span>
            {(["%CPU", "%MEM"] as SortKey[]).map(k => (
              <button key={k} onClick={() => toggleSort(k)}
                className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${sortKey === k ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-400" : "border-[var(--border)] text-[var(--foreground-muted)]"}`}>
                {k} <SortIcon k={k} />
              </button>
            ))}
          </div>
          {/* Mobile rows */}
          <div className="sm:hidden divide-y divide-[var(--border)]">
            {sortedProcs.length === 0 && <p className="px-4 py-8 text-center text-sm text-[var(--foreground-muted)]">No process data</p>}
            {sortedProcs.map((p, i) => {
              const isKernel = p.COMMAND?.startsWith("[");
              return (
                <div key={i} className={`flex items-center gap-3 px-4 py-2.5 ${isKernel ? "opacity-40" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-mono block truncate">{p.COMMAND}</span>
                    <span className="text-[10px] text-[var(--foreground-muted)]">{p.USER} · PID {p.PID}</span>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`text-xs font-mono tabular-nums ${parseFloat(p["%CPU"]) > 10 ? "text-amber-400" : ""}`}>{p["%CPU"]}% cpu</div>
                    <div className={`text-xs font-mono tabular-nums ${parseFloat(p["%MEM"]) > 20 ? "text-red-400" : "text-[var(--foreground-muted)]"}`}>{p["%MEM"]}% mem</div>
                  </div>
                </div>
              );
            })}
          </div>
          {/* Desktop table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">PID</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">User</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3 cursor-pointer hover:text-[var(--foreground)]" onClick={() => toggleSort("%CPU")}>CPU% <SortIcon k="%CPU" /></th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3 cursor-pointer hover:text-[var(--foreground)]" onClick={() => toggleSort("%MEM")}>MEM% <SortIcon k="%MEM" /></th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3 hidden md:table-cell">VSZ</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">Command</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {sortedProcs.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-[var(--foreground-muted)]">No process data</td></tr>}
                {sortedProcs.map((p, i) => {
                  const isKernel = p.COMMAND?.startsWith("[");
                  return (
                    <tr key={i} className={`hover:bg-white/[0.02] transition-colors ${isKernel ? "opacity-40" : ""}`}>
                      <td className="px-4 py-2 text-xs font-mono text-[var(--foreground-muted)]">{p.PID}</td>
                      <td className="px-4 py-2 text-xs">{p.USER}</td>
                      <td className="px-4 py-2 text-xs font-mono"><span className={parseFloat(p["%CPU"]) > 10 ? "text-amber-400" : ""}>{p["%CPU"]}</span></td>
                      <td className="px-4 py-2 text-xs font-mono"><span className={parseFloat(p["%MEM"]) > 20 ? "text-red-400" : ""}>{p["%MEM"]}</span></td>
                      <td className="px-4 py-2 text-xs font-mono text-[var(--foreground-muted)] hidden md:table-cell">{p.VSZ}</td>
                      <td className="px-4 py-2 text-xs font-mono truncate max-w-xs">{p.COMMAND}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Connections */}
      {tab === "connections" && (
        <Card className="p-0">
          {/* Mobile rows */}
          <div className="sm:hidden divide-y divide-[var(--border)]">
            {sortedConns.length === 0 && <p className="px-4 py-8 text-center text-sm text-[var(--foreground-muted)]">No connection data</p>}
            {sortedConns.map((c, i) => (
              <div key={i} className="px-4 py-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-indigo-300 truncate">{c.src}:{c.sport}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant="muted">{c.layer4?.toUpperCase()}</Badge>
                    <span className="text-xs font-mono text-[var(--foreground-muted)]">{fmtBytes(c.bytes)}</span>
                  </div>
                </div>
                <span className="text-xs font-mono text-[var(--foreground-muted)]">→ {c.dst}:{c.dport}</span>
              </div>
            ))}
          </div>
          {/* Desktop table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">Source</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">Destination</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">Proto</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">Bytes</th>
                  <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3 hidden md:table-cell">TTL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {sortedConns.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-[var(--foreground-muted)]">No connection data</td></tr>}
                {sortedConns.map((c, i) => (
                  <tr key={i} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-4 py-2 text-xs font-mono text-indigo-300">{c.src}:{c.sport}</td>
                    <td className="px-4 py-2 text-xs font-mono">{c.dst}:<span className="text-[var(--foreground-muted)]">{c.dport}</span></td>
                    <td className="px-4 py-2"><Badge variant="muted">{c.layer4?.toUpperCase()}</Badge></td>
                    <td className="px-4 py-2 text-xs font-mono">{fmtBytes(c.bytes)}</td>
                    <td className="px-4 py-2 text-xs text-[var(--foreground-muted)] hidden md:table-cell">{c.timeout}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {/* Syslog */}
      {tab === "syslog" && (
        <div className="space-y-3">
          <input
            type="text"
            placeholder="Filter log lines…"
            value={syslogSearch}
            onChange={e => setSyslogSearch(e.target.value)}
            className="w-full max-w-sm px-3 py-1.5 text-sm rounded-md bg-[var(--surface)] border border-[var(--border)] text-[var(--foreground)] placeholder-[var(--foreground-muted)] focus:outline-none focus:ring-1 focus:ring-indigo-500/50"
          />
          <Card className="p-3 overflow-auto max-h-[70vh]">
            {filteredSyslog.length === 0 ? (
              <p className="text-sm text-[var(--foreground-muted)] text-center py-6">No log lines{syslogSearch ? " matching filter" : ""}</p>
            ) : (
              <div className="space-y-0.5">
                {filteredSyslog.map((line, i) => (
                  <div
                    key={i}
                    className={`font-mono text-xs leading-5 whitespace-pre-wrap break-all ${syslogLineClass(line) || "text-[var(--foreground)]"}`}
                  >
                    {line}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
