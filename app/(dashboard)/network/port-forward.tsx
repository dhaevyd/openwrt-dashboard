"use client";
import { useState } from "react";
import { Trash2, Plus, Pencil, Check, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

type Rule = { id: string; name: string; src_dport: string; dest_ip: string; dest_port: string; proto: string };
type FormState = { name: string; src_dport: string; dest_ip: string; dest_port: string; proto: string };

const EMPTY: FormState = { name: "", src_dport: "", dest_ip: "", dest_port: "", proto: "tcp udp" };

async function routerAction(action: string, params: object) {
  const res = await fetch("/api/router/action", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, params }),
  });
  return res.json();
}

const inputCls = "w-full bg-transparent border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500";

function ProtoSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}
      className="w-full bg-[var(--surface)] border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500">
      <option value="tcp udp">TCP+UDP</option>
      <option value="tcp">TCP</option>
      <option value="udp">UDP</option>
    </select>
  );
}

export function PortForward({ rules: initial }: { rules: Rule[] }) {
  const [rules, setRules] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<FormState>(EMPTY);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(EMPTY);

  function startEdit(r: Rule) {
    setError("");
    setEditingId(r.id);
    setEditForm({ name: r.name, src_dport: r.src_dport, dest_ip: r.dest_ip, dest_port: r.dest_port, proto: r.proto || "tcp udp" });
  }

  async function saveEdit(id: string) {
    if (!editForm.name || !editForm.src_dport || !editForm.dest_ip || !editForm.dest_port) {
      setError("All fields are required");
      return;
    }
    setBusy(id);
    setError("");
    const res = await routerAction("port_forward_add", { ...editForm, configId: id });
    if (res.ok) {
      const newId: string = res.result?.section ?? id;
      setRules((rs) => rs.map((x) => (x.id === id ? { id: newId, ...editForm } : x)));
      setEditingId(null);
    } else {
      setError(res.error ?? "Save failed");
    }
    setBusy(null);
  }

  async function deleteRule(id: string) {
    if (!confirm("Delete this port forwarding rule?")) return;
    setBusy(id);
    setError("");
    const res = await routerAction("port_forward_delete", { configId: id });
    if (res.ok) setRules((r) => r.filter((x) => x.id !== id));
    else setError(res.error ?? "Delete failed");
    setBusy(null);
  }

  async function addRule() {
    if (!form.name || !form.src_dport || !form.dest_ip || !form.dest_port) {
      setError("All fields are required");
      return;
    }
    setBusy("new");
    setError("");
    const res = await routerAction("port_forward_add", form);
    if (res.ok) {
      const newId: string = res.result?.section ?? `tmp-${Date.now()}`;
      setRules((r) => [...r, { id: newId, ...form }]);
      setForm(EMPTY);
      setShowAdd(false);
    } else {
      setError(res.error ?? "Add failed");
    }
    setBusy(null);
  }

  return (
    <Card className="p-0 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border)]">
            {[
              { label: "Name", cls: "" },
              { label: "Ext Port", cls: "" },
              { label: "Internal IP", cls: "" },
              { label: "Int Port", cls: "hidden sm:table-cell" },
              { label: "Proto", cls: "hidden sm:table-cell" },
              { label: "", cls: "" },
            ].map(({ label, cls }) => (
              <th key={label} className={`text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3 ${cls}`}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {rules.length === 0 && !showAdd && (
            <tr><td colSpan={6} className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">No port forwarding rules</td></tr>
          )}
          {rules.map((r) =>
            editingId === r.id ? (
              <tr key={r.id} className="bg-indigo-500/5">
                <td className="px-3 py-2">
                  <input value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} placeholder="Name" className={inputCls} />
                </td>
                <td className="px-3 py-2">
                  <input value={editForm.src_dport} onChange={(e) => setEditForm((f) => ({ ...f, src_dport: e.target.value }))} placeholder="8080" className={inputCls} />
                </td>
                <td className="px-3 py-2">
                  <input value={editForm.dest_ip} onChange={(e) => setEditForm((f) => ({ ...f, dest_ip: e.target.value }))} placeholder="192.168.2.x" className={inputCls} />
                </td>
                <td className="px-3 py-2 hidden sm:table-cell">
                  <input value={editForm.dest_port} onChange={(e) => setEditForm((f) => ({ ...f, dest_port: e.target.value }))} placeholder="8080" className={inputCls} />
                </td>
                <td className="px-3 py-2 hidden sm:table-cell">
                  <ProtoSelect value={editForm.proto} onChange={(v) => setEditForm((f) => ({ ...f, proto: v }))} />
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <button onClick={() => saveEdit(r.id)} disabled={busy === r.id}
                      title="Save" className="text-green-400 hover:text-green-300 disabled:opacity-40 transition-colors">
                      <Check className="w-4 h-4" />
                    </button>
                    <button onClick={() => setEditingId(null)} title="Cancel"
                      className="text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ) : (
              <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
                <td className="px-4 py-3 font-medium">{r.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-indigo-400">{r.src_dport}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.dest_ip}</td>
                <td className="px-4 py-3 font-mono text-xs hidden sm:table-cell">{r.dest_port}</td>
                <td className="px-4 py-3 hidden sm:table-cell"><Badge variant="muted">{r.proto}</Badge></td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <button onClick={() => startEdit(r)} disabled={busy === r.id} title="Edit"
                      className="text-[var(--foreground-muted)] hover:text-indigo-400 transition-colors disabled:opacity-40">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => deleteRule(r.id)} disabled={busy === r.id} title="Delete"
                      className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            )
          )}
          {showAdd && (
            <tr className="bg-indigo-500/5">
              <td className="px-3 py-2">
                <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Name" className={inputCls} />
              </td>
              <td className="px-3 py-2">
                <input value={form.src_dport} onChange={(e) => setForm((f) => ({ ...f, src_dport: e.target.value }))} placeholder="8080" className={inputCls} />
              </td>
              <td className="px-3 py-2">
                <input value={form.dest_ip} onChange={(e) => setForm((f) => ({ ...f, dest_ip: e.target.value }))} placeholder="192.168.2.x" className={inputCls} />
              </td>
              <td className="px-3 py-2 hidden sm:table-cell">
                <input value={form.dest_port} onChange={(e) => setForm((f) => ({ ...f, dest_port: e.target.value }))} placeholder="8080" className={inputCls} />
              </td>
              <td className="px-3 py-2 hidden sm:table-cell">
                <ProtoSelect value={form.proto} onChange={(v) => setForm((f) => ({ ...f, proto: v }))} />
              </td>
              <td className="px-3 py-2">
                <div className="flex items-center gap-2">
                  <button onClick={addRule} disabled={busy === "new"}
                    className="text-xs bg-indigo-500 hover:bg-indigo-600 text-white px-3 py-1 rounded disabled:opacity-50 transition-colors">
                    {busy === "new" ? "…" : "Add"}
                  </button>
                  <button onClick={() => setShowAdd(false)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {error && <div className="px-4 py-2 border-t border-red-500/30 text-xs text-red-400">{error}</div>}
      {!showAdd && (
        <div className="px-4 py-3 border-t border-[var(--border)]">
          <button onClick={() => { setShowAdd(true); setError(""); }}
            className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 transition-colors">
            <Plus className="w-3.5 h-3.5" /> Add rule
          </button>
        </div>
      )}
    </Card>
  );
}
