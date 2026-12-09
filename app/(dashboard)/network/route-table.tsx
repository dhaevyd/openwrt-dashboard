"use client";
import { useState } from "react";
import { Trash2, Plus, Route } from "lucide-react";
import { Card } from "@/components/ui/card";

type StaticRoute = { id: string; target: string; netmask: string; gateway: string; interface: string; metric?: string };

async function routerAction(action: string, params: object) {
  const res = await fetch("/api/router/action", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, params }),
  });
  return res.json();
}

export function RouteTable({ routes: initial }: { routes: StaticRoute[] }) {
  const [routes, setRoutes] = useState(initial);
  const [loading, setLoading] = useState<string | null>(null);
  const [form, setForm] = useState({ target: "", netmask: "", gateway: "", interface: "", metric: "" });
  const [adding, setAdding] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  async function deleteRoute(id: string) {
    setLoading(id);
    const res = await routerAction("route_delete", { configId: id });
    if (res.ok) setRoutes((r) => r.filter((x) => x.id !== id));
    setLoading(null);
  }

  async function addRoute() {
    if (!form.target || !form.netmask || !form.gateway || !form.interface) return;
    setAdding(true);
    const res = await routerAction("route_add", form);
    if (res.ok) {
      setRoutes((r) => [...r, { id: Date.now().toString(), ...form }]);
      setForm({ target: "", netmask: "", gateway: "", interface: "", metric: "" });
      setShowAdd(false);
    }
    setAdding(false);
  }

  function displayTarget(r: StaticRoute) {
    return r.netmask ? `${r.target}/${r.netmask}` : r.target;
  }

  return (
    <Card className="p-0 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border)]">
            {[
              { label: "Target", cls: "" },
              { label: "Gateway", cls: "" },
              { label: "Interface", cls: "hidden sm:table-cell" },
              { label: "Metric", cls: "hidden sm:table-cell" },
              { label: "", cls: "" },
            ].map(({ label, cls }) => (
              <th key={label} className={`text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3 ${cls}`}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {routes.length === 0 && !showAdd && (
            <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">No static routes</td></tr>
          )}
          {routes.map((r) => (
            <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
              <td className="px-4 py-3 font-mono text-xs text-indigo-400">{displayTarget(r)}</td>
              <td className="px-4 py-3 font-mono text-xs">{r.gateway}</td>
              <td className="px-4 py-3 font-mono text-xs hidden sm:table-cell">{r.interface}</td>
              <td className="px-4 py-3 font-mono text-xs text-[var(--foreground-muted)] hidden sm:table-cell">{r.metric ?? "—"}</td>
              <td className="px-4 py-3">
                <button
                  onClick={() => deleteRoute(r.id)}
                  disabled={loading === r.id}
                  className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </td>
            </tr>
          ))}
          {showAdd && (
            <tr className="bg-indigo-500/5">
              <td className="px-3 py-2">
                <input value={form.target} onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))}
                  placeholder="10.0.0.0" className="w-full bg-transparent border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500" />
                <input value={form.netmask} onChange={(e) => setForm((f) => ({ ...f, netmask: e.target.value }))}
                  placeholder="255.0.0.0" className="mt-1 w-full bg-transparent border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500" />
              </td>
              <td className="px-3 py-2">
                <input value={form.gateway} onChange={(e) => setForm((f) => ({ ...f, gateway: e.target.value }))}
                  placeholder="192.168.1.1" className="w-full bg-transparent border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500" />
              </td>
              <td className="px-3 py-2 hidden sm:table-cell">
                <input value={form.interface} onChange={(e) => setForm((f) => ({ ...f, interface: e.target.value }))}
                  placeholder="lan" className="w-full bg-transparent border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500" />
              </td>
              <td className="px-3 py-2 hidden sm:table-cell">
                <input value={form.metric} onChange={(e) => setForm((f) => ({ ...f, metric: e.target.value }))}
                  placeholder="0" type="number" className="w-full bg-transparent border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500" />
              </td>
              <td className="px-3 py-2 flex items-center gap-2 pt-5">
                <button onClick={addRoute} disabled={adding}
                  className="text-xs bg-indigo-500 hover:bg-indigo-600 text-white px-3 py-1 rounded disabled:opacity-50 transition-colors">
                  {adding ? "…" : "Add"}
                </button>
                <button onClick={() => setShowAdd(false)} className="text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)]">✕</button>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {!showAdd && (
        <div className="px-4 py-3 border-t border-[var(--border)]">
          <button onClick={() => setShowAdd(true)}
            className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 transition-colors">
            <Plus className="w-3.5 h-3.5" /> Add route
          </button>
        </div>
      )}
    </Card>
  );
}
