"use client";

import { useState } from "react";
import { Plus, Trash2, X, Shield } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/dashboard/ui-feedback";
import { useEscape } from "@/lib/use-escape";

type Zone = {
  id: string;
  name: string;
  input: string;
  output: string;
  forward: string;
  masq?: string;
  mtu_fix?: string;
};

type Rule = {
  id: string;
  name: string;
  src?: string;
  dest?: string;
  proto?: string;
  target?: string;
  src_port?: string;
  dest_port?: string;
};

function policyBadge(policy: string) {
  if (!policy) return <span className="text-[var(--foreground-muted)] text-xs">—</span>;
  const upper = policy.toUpperCase();
  if (upper === "ACCEPT") return <Badge variant="success">{upper}</Badge>;
  if (upper === "DROP" || upper === "REJECT") return <Badge variant="danger">{upper}</Badge>;
  return <Badge variant="muted">{upper}</Badge>;
}

const ZONES = ["lan", "wan", "any"];
const PROTOS = ["tcp", "udp", "tcp udp", "any"];
const TARGETS = ["ACCEPT", "DROP", "REJECT"];

export function FirewallClient({ zones, rules: initialRules }: { zones: Zone[]; rules: Rule[] }) {
  const toast = useToast();
  const [tab, setTab] = useState<"zones" | "rules">("zones");
  const [rules, setRules] = useState(initialRules);
  const [showModal, setShowModal] = useState(false);
  useEscape(showModal, () => setShowModal(false));
  const [deleting, setDeleting] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "", src: "lan", dest: "wan", proto: "tcp udp", target: "ACCEPT", src_port: "", dest_port: "",
  });

  async function addRule() {
    setSaving(true);
    try {
      const res = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "firewall_rule_add", params: form }),
      });
      if (!res.ok) throw new Error("Failed");
      // Reload rules by refreshing the page data
      const reload = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "uci_get", params: { config: "firewall" } }),
      });
      // Optimistic: add a temporary entry
      setRules((prev) => [...prev, { id: `new_${Date.now()}`, ...form }]);
      setShowModal(false);
      setForm({ name: "", src: "lan", dest: "wan", proto: "tcp udp", target: "ACCEPT", src_port: "", dest_port: "" });
      toast.success("Firewall rule added");
    } catch {
      toast.error("Failed to add firewall rule");
    } finally {
      setSaving(false);
    }
  }

  async function deleteRule(id: string) {
    setDeleting(id);
    try {
      const res = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "firewall_rule_delete", params: { configId: id } }),
      });
      if (!res.ok) throw new Error("Failed");
      setRules((prev) => prev.filter((r) => r.id !== id));
      toast.success("Firewall rule deleted");
    } catch {
      toast.error("Failed to delete firewall rule");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Firewall</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">Zones and traffic rules</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] w-fit">
        {(["zones", "rules"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors capitalize ${
              tab === t
                ? "bg-indigo-500/15 text-indigo-400"
                : "text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Zones tab */}
      {tab === "zones" && (
        <>
          {/* Mobile cards */}
          <div className="sm:hidden space-y-2">
            {zones.length === 0 ? (
              <p className="text-center text-sm text-[var(--foreground-muted)] py-8">No zones found</p>
            ) : zones.map((z) => (
              <div key={z.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 space-y-3">
                <div className="font-mono font-semibold text-sm">{z.name}</div>
                <div className="grid grid-cols-3 gap-2">
                  {[["Input", z.input], ["Output", z.output], ["Forward", z.forward]].map(([label, val]) => (
                    <div key={label as string}>
                      <div className="text-[10px] uppercase tracking-wider text-[var(--foreground-muted)] mb-1">{label as string}</div>
                      {policyBadge(val as string)}
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-4 pt-1 border-t border-[var(--border)]">
                  <div className="flex items-center gap-1.5 text-xs text-[var(--foreground-muted)]">
                    <span>Masq:</span>
                    {z.masq === "1" ? <Badge variant="success">Yes</Badge> : <span>No</span>}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[var(--foreground-muted)]">
                    <span>MTU Fix:</span>
                    {z.mtu_fix === "1" ? <Badge variant="accent">Yes</Badge> : <span>No</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden sm:block rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Name</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Input</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Output</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Forward</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Masquerade</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">MTU Fix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {zones.map((z) => (
                  <tr key={z.id} className="hover:bg-[var(--nav-hover)] transition-colors">
                    <td className="px-4 py-3 font-mono font-medium">{z.name}</td>
                    <td className="px-4 py-3">{policyBadge(z.input)}</td>
                    <td className="px-4 py-3">{policyBadge(z.output)}</td>
                    <td className="px-4 py-3">{policyBadge(z.forward)}</td>
                    <td className="px-4 py-3">
                      {z.masq === "1" ? <Badge variant="success">Yes</Badge> : <span className="text-[var(--foreground-muted)] text-xs">No</span>}
                    </td>
                    <td className="px-4 py-3">
                      {z.mtu_fix === "1" ? <Badge variant="accent">Yes</Badge> : <span className="text-[var(--foreground-muted)] text-xs">No</span>}
                    </td>
                  </tr>
                ))}
                {zones.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[var(--foreground-muted)] text-sm">No zones found</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Rules tab */}
      {tab === "rules" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => setShowModal(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 text-sm font-medium transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add Rule
            </button>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Name</th>
                  <th className="hidden sm:table-cell text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Source</th>
                  <th className="hidden sm:table-cell text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Destination</th>
                  <th className="hidden sm:table-cell text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Protocol</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Target</th>
                  <th className="hidden sm:table-cell text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Src Port</th>
                  <th className="hidden sm:table-cell text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider">Dest Port</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rules.map((r) => (
                  <tr key={r.id} className="hover:bg-[var(--nav-hover)] transition-colors">
                    <td className="px-4 py-3 font-medium">{r.name || <span className="text-[var(--foreground-muted)]">—</span>}</td>
                    <td className="hidden sm:table-cell px-4 py-3 font-mono text-xs">{r.src || "any"}</td>
                    <td className="hidden sm:table-cell px-4 py-3 font-mono text-xs">{r.dest || "any"}</td>
                    <td className="hidden sm:table-cell px-4 py-3 font-mono text-xs">{r.proto || "any"}</td>
                    <td className="px-4 py-3">{policyBadge(r.target ?? "")}</td>
                    <td className="hidden sm:table-cell px-4 py-3 font-mono text-xs">{r.src_port || <span className="text-[var(--foreground-muted)]">—</span>}</td>
                    <td className="hidden sm:table-cell px-4 py-3 font-mono text-xs">{r.dest_port || <span className="text-[var(--foreground-muted)]">—</span>}</td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => deleteRule(r.id)}
                        disabled={deleting === r.id}
                        className="p-1.5 rounded-lg text-[var(--foreground-muted)] hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-40"
                        aria-label="Delete rule"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
                {rules.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-[var(--foreground-muted)] text-sm">No rules found</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Rule Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-indigo-400" />
                <span className="font-semibold text-sm">Add Firewall Rule</span>
              </div>
              <button onClick={() => setShowModal(false)} className="p-1 rounded-lg hover:bg-[var(--nav-hover)] text-[var(--foreground-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-[var(--foreground-muted)] mb-1 block">Name</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="Rule name"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-[var(--foreground-muted)] mb-1 block">Source Zone</label>
                  <select
                    value={form.src}
                    onChange={(e) => setForm((f) => ({ ...f, src: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    {ZONES.map((z) => <option key={z}>{z}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--foreground-muted)] mb-1 block">Dest Zone</label>
                  <select
                    value={form.dest}
                    onChange={(e) => setForm((f) => ({ ...f, dest: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    {ZONES.map((z) => <option key={z}>{z}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-[var(--foreground-muted)] mb-1 block">Protocol</label>
                  <select
                    value={form.proto}
                    onChange={(e) => setForm((f) => ({ ...f, proto: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    {PROTOS.map((p) => <option key={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--foreground-muted)] mb-1 block">Target</label>
                  <select
                    value={form.target}
                    onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    {TARGETS.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-[var(--foreground-muted)] mb-1 block">Src Port (optional)</label>
                  <input
                    value={form.src_port}
                    onChange={(e) => setForm((f) => ({ ...f, src_port: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    placeholder="e.g. 80"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--foreground-muted)] mb-1 block">Dest Port (optional)</label>
                  <input
                    value={form.dest_port}
                    onChange={(e) => setForm((f) => ({ ...f, dest_port: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    placeholder="e.g. 443"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-[var(--border)]">
              <button
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-lg text-sm text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={addRule}
                disabled={saving || !form.name}
                className="px-4 py-2 rounded-lg bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 text-sm font-medium transition-colors disabled:opacity-40"
              >
                {saving ? "Adding…" : "Add Rule"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
