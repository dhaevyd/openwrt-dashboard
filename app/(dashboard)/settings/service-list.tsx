"use client";
import { useState } from "react";
import { Play, Square, Power, PowerOff, Loader2, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type Service = {
  name: string;
  start: number;
  stop?: number;
  enabled: boolean;
  running?: boolean;
};

type ActionKey = "start" | "stop" | "enable" | "disable";

// Desktop text buttons
const btnBase = "px-2.5 py-1 rounded text-xs disabled:opacity-50 transition-colors";
// Mobile icon buttons (36px tap target)
const iconBtn =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg disabled:opacity-50 transition-colors active:scale-95";

export function ServiceList({ services }: { services: Service[] }) {
  const [states, setStates] = useState<Record<string, Service>>(
    Object.fromEntries(services.map(s => [s.name, s]))
  );
  const [loading, setLoading] = useState<Record<string, ActionKey | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  async function doAction(name: string, action: ActionKey) {
    setLoading(l => ({ ...l, [name]: action }));
    setError(null);
    try {
      const res = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "service_action", params: { name, action } }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || data.error) {
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }

      // Only update the UI once the router confirmed the action
      setStates(prev => ({
        ...prev,
        [name]: {
          ...prev[name],
          running: action === "start" ? true : action === "stop" ? false : prev[name].running,
          enabled: action === "enable" ? true : action === "disable" ? false : prev[name].enabled,
        },
      }));
    } catch (e) {
      setError(`${name}: ${action} failed. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(l => ({ ...l, [name]: null }));
    }
  }

  const q = query.trim().toLowerCase();
  const list = Object.values(states)
    .filter(s => !q || s.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));

  // ---------- shared pieces ----------

  function statusBadge(svc: Service) {
    if (svc.running === undefined) return <Badge variant="muted">—</Badge>;
    return svc.running
      ? <Badge variant="success">Running</Badge>
      : <Badge variant="danger">Stopped</Badge>;
  }

  function enabledBadge(svc: Service) {
    return (
      <Badge variant={svc.enabled ? "accent" : "muted"}>
        {svc.enabled ? "Enabled" : "Disabled"}
      </Badge>
    );
  }

  // ---------- desktop: text buttons ----------

  function renderTextActions(svc: Service) {
    const busy = loading[svc.name];
    return (
      <div className="flex gap-1.5 flex-wrap">
        {svc.running === false && (
          <button
            onClick={() => doAction(svc.name, "start")}
            disabled={!!busy}
            className={`${btnBase} bg-green-500/15 text-green-400 hover:bg-green-500/25`}
          >
            {busy === "start" ? "…" : "Start"}
          </button>
        )}
        {svc.running === true && (
          <button
            onClick={() => doAction(svc.name, "stop")}
            disabled={!!busy}
            className={`${btnBase} bg-red-500/15 text-red-400 hover:bg-red-500/25`}
          >
            {busy === "stop" ? "…" : "Stop"}
          </button>
        )}
        {!svc.enabled && (
          <button
            onClick={() => doAction(svc.name, "enable")}
            disabled={!!busy}
            className={`${btnBase} bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25`}
          >
            {busy === "enable" ? "…" : "Enable"}
          </button>
        )}
        {svc.enabled && (
          <button
            onClick={() => doAction(svc.name, "disable")}
            disabled={!!busy}
            className={`${btnBase} bg-[var(--surface)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] border border-[var(--border)]`}
          >
            {busy === "disable" ? "…" : "Disable"}
          </button>
        )}
      </div>
    );
  }

  // ---------- mobile: icon buttons ----------

  function renderIconActions(svc: Service) {
    const busy = loading[svc.name];
    const spinner = <Loader2 className="h-4 w-4 animate-spin" />;

    return (
      <div className="flex shrink-0 items-center gap-1.5">
        {/* Run / stop. Placeholder keeps the power icon aligned when state is unknown */}
        {svc.running === false && (
          <button
            onClick={() => doAction(svc.name, "start")}
            disabled={!!busy}
            aria-label={`Start ${svc.name}`}
            title="Start"
            className={`${iconBtn} bg-green-500/15 text-green-400 active:bg-green-500/30`}
          >
            {busy === "start" ? spinner : <Play className="h-4 w-4" />}
          </button>
        )}
        {svc.running === true && (
          <button
            onClick={() => doAction(svc.name, "stop")}
            disabled={!!busy}
            aria-label={`Stop ${svc.name}`}
            title="Stop"
            className={`${iconBtn} bg-red-500/15 text-red-400 active:bg-red-500/30`}
          >
            {busy === "stop" ? spinner : <Square className="h-4 w-4" />}
          </button>
        )}
        {svc.running === undefined && <span className="h-9 w-9 shrink-0" aria-hidden />}

        {/* Start at boot toggle */}
        {svc.enabled ? (
          <button
            onClick={() => doAction(svc.name, "disable")}
            disabled={!!busy}
            aria-label={`Disable ${svc.name} at boot`}
            title="Disable at boot"
            className={`${iconBtn} bg-indigo-500/15 text-indigo-400 active:bg-indigo-500/30`}
          >
            {busy === "disable" ? spinner : <Power className="h-4 w-4" />}
          </button>
        ) : (
          <button
            onClick={() => doAction(svc.name, "enable")}
            disabled={!!busy}
            aria-label={`Enable ${svc.name} at boot`}
            title="Enable at boot"
            className={`${iconBtn} border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground-muted)] active:bg-white/10`}
          >
            {busy === "enable" ? spinner : <PowerOff className="h-4 w-4" />}
          </button>
        )}
      </div>
    );
  }

  function dotClass(svc: Service) {
    if (svc.running === undefined) return "bg-[var(--foreground-muted)]";
    return svc.running ? "bg-green-400" : "bg-red-400";
  }

  function statusText(svc: Service) {
    const run = svc.running === undefined ? "Unknown" : svc.running ? "Running" : "Stopped";
    return `${run} · ${svc.enabled ? "Starts at boot" : "Boot disabled"}`;
  }

  const thClass =
    "text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider py-2";

  return (
    <div>
      {error && (
        <div className="mb-3 rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400 break-words">
          {error}
        </div>
      )}

      {/* Filter */}
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--foreground-muted)]" />
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Filter services…"
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] py-2 pl-9 pr-3 text-sm outline-none placeholder:text-[var(--foreground-muted)] focus:border-indigo-500/50"
        />
      </div>

      {list.length === 0 && (
        <p className="py-6 text-center text-sm text-[var(--foreground-muted)]">
          No matching services
        </p>
      )}

      {/* Mobile: compact rows, name left / icons right */}
      <ul className="sm:hidden divide-y divide-[var(--border)]">
        {list.map(svc => (
          <li key={svc.name} className="flex items-center gap-3 py-2.5">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass(svc)}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-sm">{svc.name}</div>
              <div className="truncate text-[11px] text-[var(--foreground-muted)]">
                {statusText(svc)}
              </div>
            </div>
            {renderIconActions(svc)}
          </li>
        ))}
      </ul>

      {/* Desktop / tablet: table */}
      {list.length > 0 && (
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className={`${thClass} pr-4`}>Service</th>
                <th className={`${thClass} pr-4`}>Status</th>
                <th className={`${thClass} pr-4`}>Enabled</th>
                <th className={thClass}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {list.map(svc => (
                <tr key={svc.name} className="hover:bg-white/[0.02]">
                  <td className="py-2 pr-4 font-mono text-xs">{svc.name}</td>
                  <td className="py-2 pr-4">{statusBadge(svc)}</td>
                  <td className="py-2 pr-4">{enabledBadge(svc)}</td>
                  <td className="py-2">{renderTextActions(svc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}