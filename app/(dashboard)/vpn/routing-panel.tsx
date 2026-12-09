"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Route, Plus, Trash2, X, ShieldAlert, ShieldCheck, ToggleLeft, ToggleRight } from "lucide-react";
import type { ProfileView } from "./vpn-manager";

export type PolicyView = {
  ID: string;
  Scope: string;
  Target: string;
  RouteMode: string;
  ProfileID: string;
  Fallback: string;
  Enabled: boolean;
  CreatedAt: string;
  UpdatedAt: string;
};

export type RoutingStatus = {
  enabled: boolean;
  strict_enforcement: boolean;
  verified: boolean;
  last_error?: string;
  applied_at?: string;
  policies?: { id: string; name: string; interface: string; sources?: string[] }[];
};

export type DeviceView = {
  mac: string;
  hostname?: string;
  ip?: string;
  online: boolean;
  has_lease: boolean;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/vpn/${path}`, { ...init, headers: { "Content-Type": "application/json" } });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

const inputCls =
  "w-full bg-[var(--background)] border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500";
// room for the native select arrow
const selectCls = `${inputCls} pr-7`;

export function RoutingPanel({
  initialPolicies,
  initialStatus,
  initialDevices,
  profiles,
}: {
  initialPolicies: PolicyView[];
  initialStatus: RoutingStatus;
  initialDevices: DeviceView[];
  profiles: ProfileView[];
}) {
  const router = useRouter();
  const [policies, setPolicies] = useState(initialPolicies);
  const [status, setStatus] = useState(initialStatus);
  const [devices, setDevices] = useState(initialDevices);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    scope: "device",
    target: "",
    routeMode: "profile",
    profileId: profiles[0]?.id ?? "",
    fallback: "block",
  });

  const load = useCallback(async () => {
    try {
      const [p, s, d] = await Promise.all([
        api<{ policies: PolicyView[] }>("policies"),
        api<RoutingStatus>("routing/status"),
        api<{ devices: DeviceView[] }>("devices"),
      ]);
      setPolicies(p.policies ?? []);
      setStatus(s);
      setDevices(d.devices ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    const id = setInterval(() => void load(), 15000);
    return () => clearInterval(id);
  }, [load]);

  async function addPolicy() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = { scope: form.scope, route_mode: form.routeMode, fallback: form.fallback };
      if (form.scope !== "default") body.target = form.target;
      if (form.routeMode === "profile") body.profile_id = form.profileId;
      await api("policies", { method: "POST", body: JSON.stringify(body) });
      setShowAdd(false);
      await load();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function togglePolicy(id: string, enabled: boolean) {
    setBusy(true);
    setError("");
    try {
      await api(`policies/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
      setPolicies((prev) => prev.map((p) => p.ID === id ? { ...p, Enabled: enabled } : p));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function removePolicy(id: string) {
    if (!confirm("Delete this routing policy?\n\nThe ip rule and routing table entry for this policy will be removed from the router.")) return;
    setBusy(true);
    setError("");
    try {
      await api(`policies/${id}`, { method: "DELETE" });
      await load();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const profileName = (id: string) => profiles.find((p) => p.id === id)?.name ?? id;
  const deviceLabel = (mac: string) => {
    const d = devices.find((x) => x.mac.toLowerCase() === mac.toLowerCase());
    if (!d) return mac;
    return [d.hostname, d.ip, mac].filter(Boolean).join(" · ");
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="text-xs font-mono text-[var(--foreground-muted)]">STEP 3</span>
            <Route className="w-4 h-4 text-indigo-400" /> Routing policies
          </h2>
          <p className="text-sm text-[var(--foreground-muted)] mt-0.5">
            Point a client at a tunnel. Applied through pbr (policy based routing / nftables).
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <Badge variant={status.verified ? "success" : status.enabled ? "warning" : "muted"}>
            {status.verified ? "applied" : status.enabled ? "unverified" : "disabled"}
          </Badge>
          <Badge variant={status.strict_enforcement ? "danger" : "muted"}>
            {status.strict_enforcement ? (
              <>
                <ShieldAlert className="w-3 h-3 mr-1" /> fail-closed
              </>
            ) : (
              <>
                <ShieldCheck className="w-3 h-3 mr-1" /> fail-open
              </>
            )}
          </Badge>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm text-red-400">{error}</div>
      )}
      {status.last_error && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-xs text-amber-400 font-mono">
          {status.last_error}
        </div>
      )}

      {/* Phone: one stacked card per policy, and a stacked add form */}
      <div className="sm:hidden space-y-3">
        {policies.length === 0 && !showAdd && (
          <Card className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">
            No routing policies — all clients use the default WAN path.
          </Card>
        )}
        {policies.map((p) => (
          <Card key={p.ID} className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="accent">{p.Scope}</Badge>
                  <Badge variant={p.Fallback === "block" ? "danger" : "muted"}>on failure: {p.Fallback}</Badge>
                </div>
                <div className="font-mono text-xs mt-2 break-all">
                  {p.Scope === "device" ? deviceLabel(p.Target) : p.Scope === "default" ? "all clients" : p.Target}
                </div>
                <div className="text-xs mt-1">
                  <span className="text-[var(--foreground-muted)]">routes via </span>
                  {p.RouteMode === "profile" ? (
                    <span className="text-indigo-300">{profileName(p.ProfileID)}</span>
                  ) : (
                    <span className="text-[var(--foreground-muted)]">WAN (direct)</span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-3 border-t border-[var(--border)]">
              <button
                onClick={() => void togglePolicy(p.ID, !p.Enabled)}
                disabled={busy}
                className={[
                  "flex-1 flex items-center justify-center gap-1.5 min-h-11 rounded-full text-xs font-medium border transition-all disabled:opacity-40",
                  p.Enabled
                    ? "bg-indigo-500/15 border-indigo-500/40 text-indigo-300 hover:bg-indigo-500/25"
                    : "bg-white/5 border-[var(--border)] text-[var(--foreground-muted)] hover:border-indigo-500/40 hover:text-indigo-400",
                ].join(" ")}
              >
                {p.Enabled ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
                <span>{p.Enabled ? "On" : "Off"}</span>
              </button>
              <button
                onClick={() => void removePolicy(p.ID)}
                disabled={busy}
                aria-label="Delete policy"
                className="flex items-center justify-center min-h-11 min-w-11 rounded border border-[var(--border)] text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </Card>
        ))}

        {showAdd && (
          <Card className="p-4 space-y-3 border-indigo-500/40 bg-indigo-500/5">
            <div>
              <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Scope</label>
              <select
                value={form.scope}
                onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value, target: "" }))}
                className={`${selectCls} min-h-11`}
              >
                <option value="device">device</option>
                <option value="default">default</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Target</label>
              {form.scope === "device" ? (
                <select
                  value={form.target}
                  onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))}
                  className={`${selectCls} min-h-11`}
                >
                  <option value="">Select device…</option>
                  {devices
                    .slice()
                    .sort((a, b) => (a.online === b.online ? 0 : a.online ? -1 : 1))
                    .map((d) => (
                      <option key={d.mac} value={d.mac.toUpperCase()}>
                        {[d.hostname ?? "unknown", d.ip, d.mac].filter(Boolean).join(" · ")}
                        {d.online ? "" : " (offline)"}
                      </option>
                    ))}
                </select>
              ) : (
                <p className="text-xs text-[var(--foreground-muted)] mt-1">all clients</p>
              )}
            </div>
            <div>
              <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Route</label>
              <select
                value={form.routeMode}
                onChange={(e) => setForm((f) => ({ ...f, routeMode: e.target.value }))}
                className={`${selectCls} min-h-11`}
              >
                <option value="profile">tunnel</option>
                <option value="wan">WAN</option>
              </select>
              {form.routeMode === "profile" && (
                <select
                  value={form.profileId}
                  onChange={(e) => setForm((f) => ({ ...f, profileId: e.target.value }))}
                  className={`${selectCls} min-h-11 mt-2`}
                >
                  {profiles.length === 0 && <option value="">no tunnels</option>}
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">On failure</label>
              <select
                value={form.fallback}
                onChange={(e) => setForm((f) => ({ ...f, fallback: e.target.value }))}
                className={`${selectCls} min-h-11`}
              >
                <option value="block">block</option>
                <option value="allow">allow</option>
              </select>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => void addPolicy()}
                disabled={busy || (form.scope === "device" && !form.target) || (form.routeMode === "profile" && !form.profileId)}
                className="flex-1 min-h-11 text-sm bg-indigo-500 hover:bg-indigo-600 text-white rounded disabled:opacity-50 transition-colors"
              >
                {busy ? "Adding…" : "Add policy"}
              </button>
              <button
                onClick={() => setShowAdd(false)}
                className="min-h-11 px-4 text-sm rounded border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
              >
                Cancel
              </button>
            </div>
          </Card>
        )}

        {!showAdd && (
          <button
            onClick={() => {
              setShowAdd(true);
              setError("");
              void load();
            }}
            className="w-full flex items-center justify-center gap-1.5 min-h-11 rounded-lg border border-dashed border-[var(--border)] text-xs text-indigo-400 hover:text-indigo-300 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Add policy
          </button>
        )}
      </div>

      <Card className="hidden sm:block p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)]">
              {["Scope", "Target", "Route", "On failure", "", ""].map((h) => (
                <th
                  key={h}
                  className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {policies.length === 0 && !showAdd && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-sm text-[var(--foreground-muted)]">
                  No routing policies — all clients use the default WAN path.
                </td>
              </tr>
            )}
            {policies.map((p) => (
              <tr key={p.ID} className="hover:bg-white/[0.02] transition-colors">
                <td className="px-4 py-3">
                  <Badge variant="accent">{p.Scope}</Badge>
                </td>
                <td className="px-4 py-3 font-mono text-xs">
                  {p.Scope === "device" ? deviceLabel(p.Target) : p.Scope === "default" ? "all clients" : p.Target}
                </td>
                <td className="px-4 py-3 text-xs">
                  {p.RouteMode === "profile" ? (
                    <span className="text-indigo-300">{profileName(p.ProfileID)}</span>
                  ) : (
                    <span className="text-[var(--foreground-muted)]">WAN (direct)</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <Badge variant={p.Fallback === "block" ? "danger" : "muted"}>{p.Fallback}</Badge>
                </td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => void togglePolicy(p.ID, !p.Enabled)}
                    disabled={busy}
                    title={p.Enabled ? "Disable policy" : "Enable policy"}
                    className={[
                      "flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium border transition-all disabled:opacity-40",
                      p.Enabled
                        ? "bg-indigo-500/15 border-indigo-500/40 text-indigo-300 hover:bg-indigo-500/25"
                        : "bg-white/5 border-[var(--border)] text-[var(--foreground-muted)] hover:border-indigo-500/40 hover:text-indigo-400",
                    ].join(" ")}
                  >
                    {p.Enabled ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
                    <span>{p.Enabled ? "On" : "Off"}</span>
                  </button>
                </td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => void removePolicy(p.ID)}
                    disabled={busy}
                    className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40"
                    title="Delete policy"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {showAdd && (
              <tr className="bg-indigo-500/5">
                <td className="px-3 py-2">
                  <select
                    value={form.scope}
                    onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value, target: "" }))}
                    className={selectCls}
                  >
                    <option value="device">device</option>
                    <option value="default">default</option>
                  </select>
                </td>
                <td className="px-3 py-2">
                  {form.scope === "device" ? (
                    <select
                      value={form.target}
                      onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))}
                      className={selectCls}
                    >
                      <option value="">Select device…</option>
                      {devices
                        .slice()
                        .sort((a, b) => (a.online === b.online ? 0 : a.online ? -1 : 1))
                        .map((d) => (
                          <option key={d.mac} value={d.mac.toUpperCase()}>
                            {[d.hostname ?? "unknown", d.ip, d.mac].filter(Boolean).join(" · ")}
                            {d.online ? "" : " (offline)"}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <span className="text-xs text-[var(--foreground-muted)]">all clients</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <select
                    value={form.routeMode}
                    onChange={(e) => setForm((f) => ({ ...f, routeMode: e.target.value }))}
                    className={selectCls}
                  >
                    <option value="profile">tunnel</option>
                    <option value="wan">WAN</option>
                  </select>
                  {form.routeMode === "profile" && (
                    <select
                      value={form.profileId}
                      onChange={(e) => setForm((f) => ({ ...f, profileId: e.target.value }))}
                      className={`${selectCls} mt-1`}
                    >
                      {profiles.length === 0 && <option value="">no tunnels</option>}
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td className="px-3 py-2">
                  <select
                    value={form.fallback}
                    onChange={(e) => setForm((f) => ({ ...f, fallback: e.target.value }))}
                    className={selectCls}
                  >
                    <option value="block">block</option>
                    <option value="allow">allow</option>
                  </select>
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => void addPolicy()}
                      disabled={busy || (form.scope === "device" && !form.target) || (form.routeMode === "profile" && !form.profileId)}
                      className="text-xs bg-indigo-500 hover:bg-indigo-600 text-white px-3 py-1 rounded disabled:opacity-50 transition-colors"
                    >
                      {busy ? "…" : "Add"}
                    </button>
                    <button
                      onClick={() => setShowAdd(false)}
                      className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {!showAdd && (
          <div className="px-4 py-3 border-t border-[var(--border)]">
            <button
              onClick={() => {
                setShowAdd(true);
                setError("");
                void load();
              }}
              className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> Add policy
            </button>
          </div>
        )}
      </Card>

      <p className="text-[11px] text-[var(--foreground-muted)]">
        Device policies match on MAC address. Clients that randomise their MAC will look like new devices and fall back to
        the default policy.
      </p>
    </div>
  );
}
