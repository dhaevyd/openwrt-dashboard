"use client";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";

type Service = {
  name: string;
  start: number;
  stop?: number;
  enabled: boolean;
  running?: boolean;
};

type ActionKey = "start" | "stop" | "enable" | "disable";

export function ServiceList({ services }: { services: Service[] }) {
  const [states, setStates] = useState<Record<string, Service>>(
    Object.fromEntries(services.map(s => [s.name, s]))
  );
  const [loading, setLoading] = useState<Record<string, ActionKey | null>>({});

  async function doAction(name: string, action: ActionKey) {
    setLoading(l => ({ ...l, [name]: action }));
    try {
      await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "service_action", params: { name, action } }),
      });
      setStates(prev => ({
        ...prev,
        [name]: {
          ...prev[name],
          running: action === "start" ? true : action === "stop" ? false : prev[name].running,
          enabled: action === "enable" ? true : action === "disable" ? false : prev[name].enabled,
        },
      }));
    } finally {
      setLoading(l => ({ ...l, [name]: null }));
    }
  }

  const list = Object.values(states).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="divide-y divide-[var(--border)]">
      {list.map(svc => {
        const busy = loading[svc.name];
        return (
          <div key={svc.name} className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            {/* Name + badges */}
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="font-mono text-xs truncate">{svc.name}</span>
              {svc.running === undefined
                ? <Badge variant="muted">—</Badge>
                : svc.running
                ? <Badge variant="success">Running</Badge>
                : <Badge variant="danger">Stopped</Badge>}
              <Badge variant={svc.enabled ? "accent" : "muted"}>{svc.enabled ? "On" : "Off"}</Badge>
            </div>
            {/* Action buttons */}
            <div className="flex gap-1.5 flex-wrap">
              {svc.running === false && (
                <button onClick={() => doAction(svc.name, "start")} disabled={!!busy}
                  className="px-2.5 py-1 rounded text-xs bg-green-500/15 text-green-400 hover:bg-green-500/25 disabled:opacity-50 transition-colors">
                  {busy === "start" ? "…" : "Start"}
                </button>
              )}
              {svc.running === true && (
                <button onClick={() => doAction(svc.name, "stop")} disabled={!!busy}
                  className="px-2.5 py-1 rounded text-xs bg-red-500/15 text-red-400 hover:bg-red-500/25 disabled:opacity-50 transition-colors">
                  {busy === "stop" ? "…" : "Stop"}
                </button>
              )}
              {!svc.enabled && (
                <button onClick={() => doAction(svc.name, "enable")} disabled={!!busy}
                  className="px-2.5 py-1 rounded text-xs bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 disabled:opacity-50 transition-colors">
                  {busy === "enable" ? "…" : "Enable"}
                </button>
              )}
              {svc.enabled && (
                <button onClick={() => doAction(svc.name, "disable")} disabled={!!busy}
                  className="px-2.5 py-1 rounded text-xs bg-[var(--surface)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] border border-[var(--border)] disabled:opacity-50 transition-colors">
                  {busy === "disable" ? "…" : "Disable"}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
