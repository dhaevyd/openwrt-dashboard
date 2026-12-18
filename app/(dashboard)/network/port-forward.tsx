"use client";
import { useState } from "react";
import { Trash2, Plus, Pencil, Check, X, ArrowRightLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useConfirm, useToast } from "@/components/dashboard/ui-feedback";
import { useEscape } from "@/lib/use-escape";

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

const inputCls = "w-full bg-[var(--surface-2,var(--surface))] border border-[var(--border)] rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-blue-500/50 text-[var(--foreground)] placeholder:text-[var(--foreground-muted)]";
const selectCls = "w-full bg-[var(--surface-2,var(--surface))] border border-[var(--border)] rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-blue-500/50 text-[var(--foreground)]";

function RuleFormFields({ form, onChange }: { form: FormState; onChange: (f: FormState) => void }) {
  return (
    <div className="space-y-3">
      <div>
        <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Rule name</label>
        <input value={form.name} onChange={(e) => onChange({ ...form, name: e.target.value })} placeholder="e.g. Plex" className={inputCls} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">External port</label>
          <input value={form.src_dport} onChange={(e) => onChange({ ...form, src_dport: e.target.value })} placeholder="8080" className={inputCls} />
        </div>
        <div>
          <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Protocol</label>
          <select value={form.proto} onChange={(e) => onChange({ ...form, proto: e.target.value })} className={selectCls}>
            <option value="tcp udp">TCP+UDP</option>
            <option value="tcp">TCP</option>
            <option value="udp">UDP</option>
          </select>
        </div>
        <div>
          <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Internal IP</label>
          <input value={form.dest_ip} onChange={(e) => onChange({ ...form, dest_ip: e.target.value })} placeholder="192.168.2.x" className={inputCls} />
        </div>
        <div>
          <label className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider mb-1 block">Internal port</label>
          <input value={form.dest_port} onChange={(e) => onChange({ ...form, dest_port: e.target.value })} placeholder="8080" className={inputCls} />
        </div>
      </div>
    </div>
  );
}

export function PortForward({ rules: initial }: { rules: Rule[] }) {
  const askConfirm = useConfirm();
  const toast = useToast();
  const [rules, setRules] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(EMPTY);

  useEscape(showAdd || Boolean(editingId), () => {
    setShowAdd(false);
    setEditingId(null);
    setError("");
  });

  function openAdd() { setForm(EMPTY); setError(""); setShowAdd(true); }
  function closeAdd() { setShowAdd(false); setError(""); }
  function openEdit(r: Rule) {
    setError("");
    setEditingId(r.id);
    setEditForm({ name: r.name, src_dport: r.src_dport, dest_ip: r.dest_ip, dest_port: r.dest_port, proto: r.proto || "tcp udp" });
  }
  function closeEdit() { setEditingId(null); setError(""); }

  async function addRule() {
    if (!form.name || !form.src_dport || !form.dest_ip || !form.dest_port) {
      setError("All fields are required"); return;
    }
    setBusy("new"); setError("");
    const res = await routerAction("port_forward_add", form);
    if (res.ok) {
      setRules((r) => [...r, { id: res.result?.section ?? `tmp-${Date.now()}`, ...form }]);
      closeAdd();
    } else {
      setError(res.error ?? "Add failed");
    }
    setBusy(null);
  }

  async function saveEdit(id: string) {
    if (!editForm.name || !editForm.src_dport || !editForm.dest_ip || !editForm.dest_port) {
      setError("All fields are required"); return;
    }
    setBusy(id); setError("");
    const res = await routerAction("port_forward_add", { ...editForm, configId: id });
    if (res.ok) {
      setRules((rs) => rs.map((x) => (x.id === id ? { id: res.result?.section ?? id, ...editForm } : x)));
      closeEdit();
    } else {
      setError(res.error ?? "Save failed");
    }
    setBusy(null);
  }

  async function deleteRule(id: string) {
    if (!(await askConfirm({ title: "Delete port forwarding rule?", confirmLabel: "Delete", danger: true }))) return;
    setBusy(id); setError("");
    const res = await routerAction("port_forward_delete", { configId: id });
    if (res.ok) {
      setRules((r) => r.filter((x) => x.id !== id));
      toast.success("Port forwarding rule deleted");
    } else {
      setError(res.error ?? "Delete failed");
      toast.error(res.error ?? "Delete failed");
    }
    setBusy(null);
  }

  const RuleModal = ({ title, formVal, onChange, onSave, onClose, saveLabel, saving }: {
    title: string; formVal: FormState; onChange: (f: FormState) => void;
    onSave: () => void; onClose: () => void; saveLabel: string; saving: boolean;
  }) => (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-blue-400" />
            <h2 className="font-semibold text-sm">{title}</h2>
          </div>
          <button onClick={onClose} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">
          {error && <p className="text-xs text-red-400 bg-red-500/10 rounded-lg px-3 py-2 mb-3">{error}</p>}
          <RuleFormFields form={formVal} onChange={onChange} />
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-[var(--border)]">
          <button onClick={onClose} className="px-4 py-2 text-xs rounded-lg border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">Cancel</button>
          <button onClick={onSave} disabled={saving} className="px-4 py-2 text-xs rounded-lg bg-blue-500 hover:bg-blue-600 text-white font-medium transition-colors disabled:opacity-50">
            {saving ? "Saving…" : saveLabel}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {showAdd && (
        <RuleModal title="Add Port Forward" formVal={form} onChange={setForm}
          onSave={addRule} onClose={closeAdd} saveLabel="Add Rule" saving={busy === "new"} />
      )}
      {editingId && (
        <RuleModal title="Edit Port Forward" formVal={editForm} onChange={setEditForm}
          onSave={() => saveEdit(editingId)} onClose={closeEdit} saveLabel="Save" saving={busy === editingId} />
      )}

      {error && !showAdd && !editingId && (
        <div className="rounded-lg border border-red-500/30 px-4 py-2 text-xs text-red-400">{error}</div>
      )}

      {/* Desktop table */}
      <Card className="hidden sm:block p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)]">
              {["Name", "Ext Port", "Internal IP", "Int Port", "Proto", ""].map((label) => (
                <th key={label} className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {rules.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">No port forwarding rules</td></tr>
            )}
            {rules.map((r) => (
              <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
                <td className="px-4 py-3 font-medium text-sm">{r.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-blue-400">{r.src_dport}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.dest_ip}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.dest_port}</td>
                <td className="px-4 py-3"><Badge variant="muted">{r.proto}</Badge></td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <button onClick={() => openEdit(r)} disabled={!!busy} className="text-[var(--foreground-muted)] hover:text-blue-400 transition-colors disabled:opacity-40"><Pencil className="w-3.5 h-3.5" /></button>
                    <button onClick={() => deleteRule(r.id)} disabled={busy === r.id} className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="px-4 py-3 border-t border-[var(--border)]">
          <button onClick={openAdd} className="flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 transition-colors">
            <Plus className="w-3.5 h-3.5" /> Add rule
          </button>
        </div>
      </Card>

      {/* Mobile cards */}
      <div className="sm:hidden space-y-2">
        {rules.length === 0 && (
          <Card className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">No port forwarding rules</Card>
        )}
        {rules.map((r) => (
          <Card key={r.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="font-medium text-sm">{r.name}</div>
                <div className="text-xs text-[var(--foreground-muted)]">
                  <span className="font-mono text-blue-400">{r.src_dport}</span>
                  {" → "}
                  <span className="font-mono">{r.dest_ip}:{r.dest_port}</span>
                </div>
                <Badge variant="muted">{r.proto}</Badge>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button onClick={() => openEdit(r)} disabled={!!busy} className="text-[var(--foreground-muted)] hover:text-blue-400 transition-colors disabled:opacity-40"><Pencil className="w-4 h-4" /></button>
                <button onClick={() => deleteRule(r.id)} disabled={busy === r.id} className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          </Card>
        ))}
        <button onClick={openAdd} className="flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 transition-colors px-1">
          <Plus className="w-3.5 h-3.5" /> Add rule
        </button>
      </div>
    </div>
  );
}
