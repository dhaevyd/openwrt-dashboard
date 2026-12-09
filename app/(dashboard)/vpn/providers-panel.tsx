"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Cloud, Plus, Trash2, X, Check, AlertTriangle, ChevronDown, Pencil } from "lucide-react";
import { usePasswordPrompt } from "@/components/dashboard/password-prompt";

export type Capabilities = {
  login: boolean;
  config_import: boolean;
  server_discovery: boolean;
  config_generation: boolean;
  credential_refresh: boolean;
};

export type ProviderAdapter = {
  name: string;
  description: string;
  protocol: string;
  tunnel_ready: boolean;
  capabilities: Capabilities;
};

export type ProviderAccount = {
  id: string;
  kind: string;
  label: string;
  notes?: string;
  protocol: string;
  tunnel_ready: boolean;
  has_credentials: boolean;
  capabilities: Capabilities;
  created_at: string;
};

const inputCls =
  "w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-sm focus:outline-none focus:border-indigo-500";
// native select arrows need room on the right
const selectCls = `${inputCls} appearance-none pr-8`;

const CAP_LABELS: [keyof Capabilities, string][] = [
  ["config_import", "config import"],
  ["login", "login"],
  ["server_discovery", "server discovery"],
  ["config_generation", "config generation"],
  ["credential_refresh", "credential refresh"],
];

function titleCase(s: string) {
  switch (s) {
    case "wireguard":
      return "WireGuard";
    case "openvpn":
      return "OpenVPN";
    case "protonvpn":
      return "ProtonVPN";
    case "windscribe":
      return "Windscribe";
    default:
      return s;
  }
}

const sortAdapters = (list: ProviderAdapter[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));

function CapabilityChips({ caps }: { caps: Capabilities }) {
  const active = CAP_LABELS.filter(([k]) => caps[k]);
  if (active.length === 0) return <span className="text-xs text-[var(--foreground-muted)]">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {active.map(([k, label]) => (
        <Badge key={k} variant="muted">
          {label}
        </Badge>
      ))}
    </div>
  );
}

export function ProvidersPanel({
  initialAdapters,
  initialAccounts,
  requireDashboardAuth = false,
}: {
  initialAdapters: ProviderAdapter[];
  initialAccounts: ProviderAccount[];
  requireDashboardAuth?: boolean;
}) {
  const router = useRouter();
  const askPassword = usePasswordPrompt();
  const [adapters, setAdapters] = useState(() => sortAdapters(initialAdapters));
  const [accounts, setAccounts] = useState(initialAccounts);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ kind: "", label: "", username: "", password: "", notes: "" });
  const [editing, setEditing] = useState<ProviderAccount | null>(null);
  const [editForm, setEditForm] = useState({ label: "", notes: "", username: "", password: "" });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/vpn/providers", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `request failed (${res.status})`);
      const ordered = sortAdapters(data.adapters ?? []);
      setAdapters(ordered);
      setAccounts(data.accounts ?? []);
      setError("");
      return ordered as ProviderAdapter[];
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, []);

  useEffect(() => {
    const id = setInterval(() => void load(), 20000);
    return () => clearInterval(id);
  }, [load]);

  async function openDialog() {
    const ordered = await load();
    const list = ordered ?? adapters;
    // default to the first adapter that can actually carry a tunnel today
    const preferred = list.find((a) => a.tunnel_ready) ?? list[0];
    setForm({ kind: preferred?.name ?? "", label: "", username: "", password: "", notes: "" });
    setError("");
    setOpen(true);
  }

  const selected = adapters.find((a) => a.name === form.kind);

  async function addProvider() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/vpn/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: form.kind,
          label: form.label.trim(),
          ...(selected?.capabilities.login ? { username: form.username, password: form.password } : {}),
          notes: form.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "add failed");
      setOpen(false);
      await load();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function openEdit(a: ProviderAccount) {
    setEditing(a);
    setEditForm({ label: a.label, notes: a.notes ?? "", username: "", password: "" });
    setError("");
  }

  async function saveEdit() {
    if (!editing) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/vpn/providers/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: editForm.label.trim(),
          notes: editForm.notes,
          ...(editing.capabilities.login && (editForm.username || editForm.password)
            ? { username: editForm.username, password: editForm.password }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "update failed");
      setEditing(null);
      await load();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeProvider(id: string, label: string) {
    if (!confirm(
      `Remove provider "${label}"?\n\nAny tunnels linked to this provider will have their WireGuard interfaces removed from the router when deleted. The provider record is removed now.\n\nThis cannot be undone.`
    )) return;

    const dashboardPassword = requireDashboardAuth
      ? await askPassword({
          title: `Remove provider "${label}"`,
          description: "The provider record is removed now. Linked tunnels keep their interfaces until deleted.",
          confirmLabel: "Remove",
        })
      : null;
    if (requireDashboardAuth && !dashboardPassword) return;

    setBusy(true);
    try {
      const res = await fetch(`/api/vpn/providers/${id}`, {
        method: "DELETE",
        headers: dashboardPassword ? { "x-dashboard-password": dashboardPassword } : undefined,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error ?? "delete failed");
      }
      await load();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-xs font-mono text-[var(--foreground-muted)]">STEP 1</span>
            <Cloud className="w-4 h-4 text-indigo-400" /> Providers
          </h2>
          <button
            onClick={() => void openDialog()}
            className="flex items-center gap-1.5 text-xs bg-indigo-500 hover:bg-indigo-600 text-white px-3 py-1.5 max-sm:min-h-11 rounded transition-colors shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Add provider
          </button>
        </div>
        <p className="text-sm text-[var(--foreground-muted)] max-w-2xl">
          Where your configs come from. Adapters own provider-specific tasks; tunnels and secrets stay with the daemon.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm text-red-400">{error}</div>
      )}

      {/* Phone: one stacked card per provider so the name never gets squeezed */}
      <div className="sm:hidden space-y-3">
        {accounts.length === 0 && (
          <Card className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">
            No providers yet — add one to start onboarding.
          </Card>
        )}
        {accounts.map((a) => (
          <Card key={a.id} className="p-4 space-y-3">
            <div className="min-w-0">
              <div className="font-medium break-words">{a.label}</div>
              {a.notes && <div className="text-[11px] text-[var(--foreground-muted)] break-words">{a.notes}</div>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent">{titleCase(a.kind)}</Badge>
              {a.tunnel_ready ? (
                <Badge variant="success">
                  <Check className="w-3 h-3 mr-0.5" /> ready
                </Badge>
              ) : (
                <Badge variant="warning">
                  <AlertTriangle className="w-3 h-3 mr-0.5" /> adapter pending
                </Badge>
              )}
              <Badge variant={a.has_credentials ? "success" : "muted"}>
                {a.has_credentials ? "credentials stored" : "no credentials"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--border)]">
              <span className="font-mono text-xs text-[var(--foreground-muted)]">{a.protocol || "—"}</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openEdit(a)}
                  disabled={busy}
                  aria-label="Edit provider"
                  className="flex items-center gap-1.5 min-h-11 px-3 rounded border border-[var(--border)] text-xs text-[var(--foreground-muted)] hover:text-indigo-400 transition-colors disabled:opacity-40"
                >
                  <Pencil className="w-4 h-4" /> Edit
                </button>
                <button
                  onClick={() => void removeProvider(a.id, a.label)}
                  disabled={busy}
                  aria-label="Remove provider"
                  className="flex items-center gap-1.5 min-h-11 px-3 rounded border border-[var(--border)] text-xs text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40"
                >
                  <Trash2 className="w-4 h-4" /> Remove
                </button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Card className="hidden sm:block p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)]">
              {[
                { label: "Provider", cls: "" },
                { label: "Type", cls: "" },
                { label: "Status", cls: "" },
                { label: "Protocol", cls: "hidden sm:table-cell" },
                { label: "Capabilities", cls: "hidden sm:table-cell" },
                { label: "Credentials", cls: "hidden sm:table-cell" },
                { label: "", cls: "" },
              ].map(({ label, cls }) => (
                <th
                  key={label}
                  className={`text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3 ${cls}`}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {accounts.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">
                  No providers yet — add one to start onboarding.
                </td>
              </tr>
            )}
            {accounts.map((a) => (
              <tr key={a.id} className="hover:bg-white/[0.02] transition-colors">
                <td className="px-4 py-3">
                  <div className="font-medium">{a.label}</div>
                  {a.notes && <div className="text-[11px] text-[var(--foreground-muted)]">{a.notes}</div>}
                </td>
                <td className="px-4 py-3">
                  <span className="text-xs">{titleCase(a.kind)}</span>
                </td>
                <td className="px-4 py-3">
                  {a.tunnel_ready ? (
                    <Badge variant="success">
                      <Check className="w-3 h-3 mr-0.5" /> ready
                    </Badge>
                  ) : (
                    <Badge variant="warning">
                      <AlertTriangle className="w-3 h-3 mr-0.5" /> adapter pending
                    </Badge>
                  )}
                </td>
                <td className="hidden sm:table-cell px-4 py-3 font-mono text-xs text-[var(--foreground-muted)]">{a.protocol || "—"}</td>
                <td className="hidden sm:table-cell px-4 py-3">
                  <CapabilityChips caps={a.capabilities} />
                </td>
                <td className="hidden sm:table-cell px-4 py-3">
                  <Badge variant={a.has_credentials ? "success" : "muted"}>
                    {a.has_credentials ? "stored (encrypted)" : "none"}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-2">
                    <button
                      onClick={() => openEdit(a)}
                      disabled={busy}
                      className="text-[var(--foreground-muted)] hover:text-indigo-400 transition-colors disabled:opacity-40"
                      title="Edit provider"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => void removeProvider(a.id, a.label)}
                      disabled={busy}
                      className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40"
                      title="Remove provider"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => e.target === e.currentTarget && setEditing(null)}
        >
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-semibold">Edit provider</h3>
              <button onClick={() => setEditing(null)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2 flex-wrap rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                <Badge variant="accent">{titleCase(editing.kind)}</Badge>
                <Badge variant={editing.tunnel_ready ? "success" : "warning"}>
                  {editing.tunnel_ready ? "ready" : "adapter pending"}
                </Badge>
                <span className="text-xs font-mono text-[var(--foreground-muted)]">{editing.protocol || "—"}</span>
              </div>

              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Label</label>
                <input
                  value={editForm.label}
                  onChange={(e) => setEditForm((f) => ({ ...f, label: e.target.value }))}
                  className={inputCls}
                />
              </div>

              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Notes</label>
                <input
                  value={editForm.notes}
                  onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="optional"
                  className={inputCls}
                />
              </div>

              {editing.capabilities.login && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Username</label>
                    <input
                      value={editForm.username}
                      onChange={(e) => setEditForm((f) => ({ ...f, username: e.target.value }))}
                      placeholder={editing.has_credentials ? "leave blank to keep" : ""}
                      autoComplete="off"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Password</label>
                    <input
                      type="password"
                      value={editForm.password}
                      onChange={(e) => setEditForm((f) => ({ ...f, password: e.target.value }))}
                      placeholder={editing.has_credentials ? "leave blank to keep" : ""}
                      autoComplete="new-password"
                      className={inputCls}
                    />
                  </div>
                </div>
              )}
              {editing.capabilities.login && (
                <p className="text-[11px] text-[var(--foreground-muted)]">
                  Leave username/password blank to keep the stored credentials.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 mt-5">
              <button onClick={() => setEditing(null)} className="text-sm px-3 py-1.5 rounded text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">Cancel</button>
              <button onClick={() => void saveEdit()} disabled={busy || !editForm.label.trim()} className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-1.5 rounded disabled:opacity-50 transition-colors">
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="w-full max-w-lg bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-semibold">Add provider</h3>
              <button onClick={() => setOpen(false)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Provider type</label>
                <div className="relative">
                  <select
                    value={form.kind}
                    onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value, username: "", password: "" }))}
                    className={selectCls}
                  >
                    {adapters.map((a) => (
                      <option key={a.name} value={a.name}>
                        {titleCase(a.name)}
                        {a.tunnel_ready ? "" : " (adapter pending)"}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-[1.375rem] top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)]" />
                </div>
                {selected && (
                  <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={selected.tunnel_ready ? "success" : "warning"}>
                        {selected.tunnel_ready ? "tunnels supported" : "tunnel driver pending"}
                      </Badge>
                      <Badge variant="accent">{selected.protocol}</Badge>
                    </div>
                    <p className="text-xs text-[var(--foreground-muted)] mt-1.5">{selected.description}</p>
                    <div className="mt-1.5">
                      <CapabilityChips caps={selected.capabilities} />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Label</label>
                <input
                  value={form.label}
                  onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                  placeholder="proton-ch"
                  className={inputCls}
                />
                <p className="text-[11px] text-[var(--foreground-muted)] mt-1">
                  Shown when you import a tunnel and in policies.
                </p>
              </div>

              {selected?.capabilities.login ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Username</label>
                    <input
                      value={form.username}
                      onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                      className={inputCls}
                      autoComplete="off"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Password</label>
                    <input
                      type="password"
                      value={form.password}
                      onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                      className={inputCls}
                      autoComplete="new-password"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[var(--foreground-muted)]">
                  {titleCase(form.kind)} needs no login — you import the config yourself in step 2.
                </p>
              )}

              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Notes (optional)</label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="what this account is for"
                  className={inputCls}
                />
              </div>
            </div>

            {error && <p className="text-xs text-red-400 mt-3">{error}</p>}

            <div className="flex items-center justify-end gap-2 mt-6">
              <button
                onClick={() => setOpen(false)}
                className="text-sm px-3 py-1.5 rounded text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => void addProvider()}
                disabled={busy || !form.label.trim() || !form.kind}
                className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-1.5 rounded disabled:opacity-50 transition-colors"
              >
                {busy ? "Adding…" : "Add provider"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
