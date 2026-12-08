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
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider py-2 pr-4">Service</th>
            <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider py-2 pr-4">Status</th>
            <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider py-2 pr-4 hidden sm:table-cell">Enabled</th>
            <th className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider py-2">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {list.map(svc => {
            const busy = loading[svc.name];
            return (
              <tr key={svc.name} className="hover:bg-white/[0.02]">
                <td className="py-2 pr-4 font-mono text-xs">{svc.name}</td>
                <td className="py-2 pr-4">
                  {svc.running === undefined
                    ? <Badge variant="muted">—</Badge>
                    : svc.running
                    ? <Badge variant="success">Running</Badge>
                    : <Badge variant="danger">Stopped</Badge>}
                </td>
                <td className="py-2 pr-4 hidden sm:table-cell">
                  <Badge variant={svc.enabled ? "accent" : "muted"}>{svc.enabled ? "Enabled" : "Disabled"}</Badge>
                </td>
                <td className="py-2">
                  <div className="flex gap-1.5 flex-wrap">
                    {svc.running === false && (
                      <button
                        onClick={() => doAction(svc.name, "start")}
                        disabled={!!busy}
                        className="px-2.5 py-1 rounded text-xs bg-green-500/15 text-green-400 hover:bg-green-500/25 disabled:opacity-50 transition-colors"
                      >
                        {busy === "start" ? "…" : "Start"}
                      </button>
                    )}
                    {svc.running === true && (
                      <button
                        onClick={() => doAction(svc.name, "stop")}
                        disabled={!!busy}
                        className="px-2.5 py-1 rounded text-xs bg-red-500/15 text-red-400 hover:bg-red-500/25 disabled:opacity-50 transition-colors"
                      >
                        {busy === "stop" ? "…" : "Stop"}
                      </button>
                    )}
                    {!svc.enabled && (
                      <button
                        onClick={() => doAction(svc.name, "enable")}
                        disabled={!!busy}
                        className="px-2.5 py-1 rounded text-xs bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 disabled:opacity-50 transition-colors"
                      >
                        {busy === "enable" ? "…" : "Enable"}
                      </button>
                    )}
                    {svc.enabled && (
                      <button
                        onClick={() => doAction(svc.name, "disable")}
                        disabled={!!busy}
                        className="px-2.5 py-1 rounded text-xs bg-[var(--surface)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] border border-[var(--border)] disabled:opacity-50 transition-colors"
                      >
                        {busy === "disable" ? "…" : "Disable"}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
