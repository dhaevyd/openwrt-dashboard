"use client";
import { useEscape } from "@/lib/use-escape";
import { useState } from "react";
import { Trash2, Plus, X, Route } from "lucide-react";
import { Card } from "@/components/ui/card";

type StaticRoute = { id: string; target: string; netmask: string; gateway: string; interface: string; metric?: string };
const EMPTY = { target: "", netmask: "", gateway: "", interface: "", metric: "" };

async function routerAction(action: string, params: object) {
  const res = await fetch("/api/router/action", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, params }),
  });
  return res.json();
}

const inputCls = "w-full bg-[var(--surface-2,var(--surface))] border border-[var(--border)] rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-blue-500/50 text-[var(--foreground)] placeholder:text-[var(--foreground-muted)]";

export function RouteTable({ routes: initial }: { routes: StaticRoute[] }) {
  const [routes, setRoutes] = useState(initial);
  const [loading, setLoading] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [adding, setAdding] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [error, setError] = useState("");

  function openModal() { setForm(EMPTY); setError(""); setShowModal(true); }
  function closeModal() { setShowModal(false); setError(""); }
  useEscape(showModal, closeModal);

  async function deleteRoute(id: string) {
    setLoading(id);
    const res = await routerAction("route_delete", { configId: id });
    if (res.ok) setRoutes((r) => r.filter((x) => x.id !== id));
    setLoading(null);
  }

  async function addRoute() {
    if (!form.target || !form.netmask || !form.gateway || !form.interface) {
      setError("Target, netmask, gateway and interface are required.");
      return;
    }
    setAdding(true);
    setError("");
    const res = await routerAction("route_add", form);
    if (res.ok) {
      setRoutes((r) => [...r, { id: Date.now().toString(), ...form }]);
      closeModal();
    } else {
      setError(res.error ?? "Add failed");
    }
    setAdding(false);
  }

  function displayTarget(r: StaticRoute) {
    return r.netmask ? `${r.target}/${r.netmask}` : r.target;
  }

  return (
    <div className="space-y-3">
      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
          <div className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <Route className="w-4 h-4 text-blue-400" />
                <h2 className="font-semibold text-sm">Add Static Route</h2>
              </div>
              <button onClick={closeModal} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              {error && <p className="text-xs text-red-400 bg-red-500/10 rounded-lg px-3 py-2">{error}</p>}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Target network</label>
                  <input value={form.target} onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))} placeholder="10.0.0.0" className={inputCls} />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Netmask</label>
                  <input value={form.netmask} onChange={(e) => setForm((f) => ({ ...f, netmask: e.target.value }))} placeholder="255.0.0.0" className={inputCls} />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Gateway</label>
                  <input value={form.gateway} onChange={(e) => setForm((f) => ({ ...f, gateway: e.target.value }))} placeholder="192.168.1.1" className={inputCls} />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Interface</label>
                  <input value={form.interface} onChange={(e) => setForm((f) => ({ ...f, interface: e.target.value }))} placeholder="lan" className={inputCls} />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Metric (optional)</label>
                  <input value={form.metric} onChange={(e) => setForm((f) => ({ ...f, metric: e.target.value }))} placeholder="0" type="number" className={inputCls} />
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-[var(--border)]">
              <button onClick={closeModal} className="px-4 py-2 text-xs rounded-lg border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">Cancel</button>
              <button onClick={addRoute} disabled={adding} className="px-4 py-2 text-xs rounded-lg bg-blue-500 hover:bg-blue-600 text-white font-medium transition-colors disabled:opacity-50">
                {adding ? "Adding…" : "Add Route"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Table — desktop + mobile cards */}
      <Card className="p-0 overflow-x-auto hidden sm:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)]">
              {["Target", "Gateway", "Interface", "Metric", ""].map((label) => (
                <th key={label} className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {routes.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">No static routes</td></tr>
            )}
            {routes.map((r) => (
              <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
                <td className="px-4 py-3 font-mono text-xs text-blue-400">{displayTarget(r)}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.gateway}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.interface}</td>
                <td className="px-4 py-3 font-mono text-xs text-[var(--foreground-muted)]">{r.metric ?? "—"}</td>
                <td className="px-4 py-3">
                  <button onClick={() => deleteRoute(r.id)} disabled={loading === r.id} className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="px-4 py-3 border-t border-[var(--border)]">
          <button onClick={openModal} className="flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 transition-colors">
            <Plus className="w-3.5 h-3.5" /> Add route
          </button>
        </div>
      </Card>

      {/* Mobile cards */}
      <div className="sm:hidden space-y-2">
        {routes.length === 0 && (
          <Card className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">No static routes</Card>
        )}
        {routes.map((r) => (
          <Card key={r.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="font-mono text-xs text-blue-400">{displayTarget(r)}</div>
                <div className="text-xs text-[var(--foreground-muted)]">via <span className="font-mono">{r.gateway}</span></div>
                <div className="text-xs text-[var(--foreground-muted)]">{r.interface}{r.metric ? ` · metric ${r.metric}` : ""}</div>
              </div>
              <button onClick={() => deleteRoute(r.id)} disabled={loading === r.id}
                className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40 shrink-0">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </Card>
        ))}
        <button onClick={openModal} className="flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 transition-colors px-1">
          <Plus className="w-3.5 h-3.5" /> Add route
        </button>
      </div>
    </div>
  );
}
