"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Lock, Key, Clock, ArrowDown, ArrowUp, Square, Trash2, Plus, X,
  Upload, AlertTriangle, CheckCircle, Loader2, Timer,
  Pencil, ChevronDown, ToggleLeft, ToggleRight,
} from "lucide-react";
import type { PolicyView, DeviceView } from "./routing-panel";
import { usePasswordPrompt } from "@/components/dashboard/password-prompt";

export type PeerView = {
  public_key: string;
  endpoint?: string;
  allowed_ips?: string[];
  persistent_keepalive?: number;
  has_preshared_key?: boolean;
};

export type ProfileView = {
  id: string;
  name: string;
  provider: string;
  protocol: string;
  enabled: boolean;
  interface: string;
  addresses: string[];
  dns?: string[];
  listen_port?: number;
  mtu?: number;
  public_key?: string;
  peers: PeerView[];
  created_at: string;
  updated_at: string;
};

export type PeerStats = {
  public_key: string;
  endpoint?: string;
  allowed_ips?: string[];
  latest_handshake_epoch: number;
  receive_bytes: number;
  transmit_bytes: number;
};

export type ConnectionView = {
  id: string;
  profile_id: string;
  interface: string;
  state: string;
  last_error?: string;
  connected_at?: string;
  updated_at: string;
  up?: boolean;
  uptime_seconds?: number;
  peer_stats?: PeerStats[];
};

type PreflightItem = {
  label: string;
  ok: boolean | null;
  detail?: string;
  blocking?: boolean;
};

type ConnectivityResult = {
  internet?: boolean;
  wan_ok?: boolean;
  wan_gateway?: string;
  vpn_server_ok?: boolean;
  pangolin_ok?: boolean;
  error?: string;
};

function fmtBytes(bytes: number): string {
  if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(2)} TB`;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function fmtHandshake(epoch: number): { label: string; variant: "success" | "warning" | "danger" | "muted" } {
  if (!epoch) return { label: "Never", variant: "muted" };
  const diff = Math.floor(Date.now() / 1000) - epoch;
  if (diff < 0) return { label: "just now", variant: "success" };
  const label =
    diff < 60 ? `${diff}s ago` : diff < 3600 ? `${Math.floor(diff / 60)} min ago` : `${Math.floor(diff / 3600)}h ago`;
  const mins = diff / 60;
  return { label, variant: mins > 10 ? "danger" : mins > 3 ? "warning" : "success" };
}

function shortKey(key?: string) {
  if (!key) return "—";
  return key.slice(0, 8) + "…" + key.slice(-6);
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/vpn/${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers as Record<string, string> | undefined) },
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

function PreflightRow({ item }: { item: PreflightItem }) {
  return (
    <div className="flex items-start gap-2.5 py-1.5">
      {item.ok === null ? (
        <Loader2 className="w-4 h-4 text-[var(--foreground-muted)] animate-spin shrink-0 mt-0.5" />
      ) : item.ok ? (
        <CheckCircle className="w-4 h-4 text-green-400 shrink-0 mt-0.5" />
      ) : (
        <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${item.blocking ? "text-red-400" : "text-amber-400"}`} />
      )}
      <div>
        <span className={`text-sm ${item.ok === false && item.blocking ? "text-red-300" : item.ok === false ? "text-amber-300" : ""}`}>
          {item.label}
        </span>
        {item.detail && <div className="text-xs text-[var(--foreground-muted)] font-mono mt-0.5">{item.detail}</div>}
      </div>
    </div>
  );
}

const selectBase =
  "w-full appearance-none bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 pr-8 text-sm focus:outline-none focus:border-indigo-500";

export function VpnManager({
  initialProfiles,
  initialConnections,
  initialPolicies,
  initialDevices,
  providers = [],
  error: initialError,
  requireDashboardAuth = false,
}: {
  initialProfiles: ProfileView[];
  initialConnections: ConnectionView[];
  initialPolicies: PolicyView[];
  initialDevices: DeviceView[];
  providers?: { id: string; label: string; protocol?: string; tunnel_ready?: boolean }[];
  error?: string;
  requireDashboardAuth?: boolean;
}) {
  const router = useRouter();
  const askPassword = usePasswordPrompt();
  const readyProviders = providers.filter((p) => p.tunnel_ready !== false && (!p.protocol || p.protocol === "wireguard"));

  const [profiles, setProfiles] = useState(initialProfiles);
  const [connections, setConnections] = useState<Record<string, ConnectionView>>(
    Object.fromEntries(initialConnections.map((c) => [c.profile_id, c])),
  );
  const [policies, setPolicies] = useState(initialPolicies);
  const [devices, setDevices] = useState(initialDevices);
  const [error, setError] = useState(initialError ?? "");
  const [busy, setBusy] = useState<string | null>(null);


  // Tunnel import modal
  const [showImport, setShowImport] = useState(false);
  const [importForm, setImportForm] = useState({ name: "", config: "", provider: "" });
  const [uploading, setUploading] = useState(false);

  // Tunnel edit modal
  const [editProfile, setEditProfile] = useState<ProfileView | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    provider: "",
    config: "",
    addresses: "",
    listenPort: "",
    dns: "",
    mtu: "",
    peerPublicKey: "",
    peerEndpoint: "",
    allowedIPs: "",
    keepalive: "",
    hasPsk: false,
    psk: "",
  });
  const [editUploading, setEditUploading] = useState(false);

  // Pre-flight (triggered before connecting a tunnel for a device)
  const [preflightPending, setPreflightPending] = useState<{ mac: string; profileId: string } | null>(null);
  const [preflightItems, setPreflightItems] = useState<PreflightItem[]>([]);
  const [preflightDone, setPreflightDone] = useState(false);

  // Rollback countdown
  const [rollback, setRollback] = useState<{ profileId: string; name: string; expiresAt: number } | null>(null);
  const [rollbackSecs, setRollbackSecs] = useState(0);

  // ── data loading ──────────────────────────────────────────────────────────

  const loadAll = useCallback(async () => {
    try {
      const [p, c, pol, dev] = await Promise.all([
        api<{ profiles: ProfileView[] }>("profiles"),
        api<{ connections: ConnectionView[] }>("connections"),
        api<{ policies: PolicyView[] }>("policies"),
        api<{ devices: DeviceView[] }>("devices"),
      ]);
      setProfiles(p.profiles ?? []);
      setConnections(Object.fromEntries((c.connections ?? []).map((x) => [x.profile_id, x])));
      setPolicies(pol.policies ?? []);
      setDevices(dev.devices ?? []);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  // Poll live tunnel status every 5s
  useEffect(() => {
    if (profiles.length === 0) return;
    let cancelled = false;
    const tick = async () => {
      const next: Record<string, ConnectionView> = {};
      await Promise.all(
        profiles.map(async (p) => {
          try { next[p.id] = await api<ConnectionView>(`profiles/${p.id}/status`); }
          catch { /* keep previous */ }
        }),
      );
      if (!cancelled) setConnections((prev) => ({ ...prev, ...next }));
    };
    const id = setInterval(tick, 5000);
    return () => { cancelled = true; clearInterval(id); };
  }, [profiles]);

  // Rollback countdown timer
  useEffect(() => {
    if (!rollback) return;
    const id = setInterval(async () => {
      const remaining = Math.ceil((rollback.expiresAt - Date.now()) / 1000);
      setRollbackSecs(Math.max(0, remaining));
      if (remaining <= 0) {
        clearInterval(id);
        const { profileId, name } = rollback;
        setRollback(null);
        setBusy(profileId);
        setError("");
        try {
          await api(`profiles/${profileId}/disconnect`, { method: "POST" });
          await loadAll();
          router.refresh();
          setError(`Auto-rolled back "${name}" — 90 s elapsed without confirmation`);
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(null);
        }
      }
    }, 500);
    return () => clearInterval(id);
  }, [rollback, loadAll, router]);

  // ── helpers ───────────────────────────────────────────────────────────────

  async function withBusy(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError("");
    try { await fn(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  }

  // Build mac → policy map for quick lookup
  const policyByMac = Object.fromEntries(
    policies
      .filter((p) => p.Scope === "device")
      .map((p) => [p.Target.toLowerCase(), p]),
  );

  // ── device assignment ─────────────────────────────────────────────────────

  async function runPreflight(mac: string, profileId: string) {
    setPreflightPending({ mac, profileId });
    setPreflightDone(false);
    setPreflightItems([
      { label: "Internet connectivity", ok: null },
      { label: "WAN default route (192.168.1.254)", ok: null },
      { label: "VPN server reachable", ok: null },
    ]);
    try {
      const result = await api<ConnectivityResult>("connectivity");
      setPreflightItems([
        { label: "Internet connectivity", ok: result.internet ?? true, detail: result.error ?? undefined },
        { label: "WAN default route", ok: result.wan_ok ?? true, detail: result.wan_gateway ? `via ${result.wan_gateway}` : undefined, blocking: result.wan_ok === false },
        { label: "VPN server reachable", ok: result.vpn_server_ok ?? true },
        ...(result.pangolin_ok !== undefined ? [{ label: "Pangolin tunnel reachable", ok: result.pangolin_ok }] : []),
      ]);
    } catch {
      setPreflightItems([
        { label: "Pre-connect check not available on this daemon version", ok: null },
        { label: "Proceeding without connectivity verification", ok: null },
      ]);
    }
    setPreflightDone(true);
  }

  async function doAssign(mac: string, profileId: string) {
    await withBusy(`assign-${mac}`, async () => {
      const existing = policyByMac[mac.toLowerCase()];

      if (!profileId) {
        // Remove policy → device falls back to WAN
        if (existing) await api(`policies/${existing.ID}`, { method: "DELETE" });
      } else {
        const profile = profiles.find((p) => p.id === profileId);
        const conn = connections[profileId];
        const isUp = conn?.up ?? conn?.state === "connected";

        // Bring tunnel up if not already running
        if (!isUp) {
          await api(`profiles/${profileId}/connect`, { method: "POST" });
          setRollback({ profileId, name: profile?.name ?? profileId, expiresAt: Date.now() + 90_000 });
          setRollbackSecs(90);
        }

        // Replace existing policy if present
        if (existing) await api(`policies/${existing.ID}`, { method: "DELETE" });

        await api("policies", {
          method: "POST",
          body: JSON.stringify({
            scope: "device",
            target: mac.toUpperCase(),
            route_mode: "profile",
            profile_id: profileId,
            // Fail-open: when the tunnel is down, the device falls back to
            // normal WAN routing instead of being blackholed.
            fallback: "allow",
          }),
        });
      }

      await loadAll();
      router.refresh();
    });
  }

  function confirmPreflight() {
    if (!preflightPending) return;
    const { mac, profileId } = preflightPending;
    setPreflightPending(null);
    void doAssign(mac, profileId);
  }

  // ── tunnel management ─────────────────────────────────────────────────────

  const disconnectTunnel = (id: string) => withBusy(id, async () => {
    await api(`profiles/${id}/disconnect`, { method: "POST" });
    if (rollback?.profileId === id) setRollback(null);
    await loadAll();
    router.refresh();
  });

  const removeTunnel = async (id: string, name: string, iface: string) => {
    if (!confirm(`Delete tunnel "${name}"?\n\nThis will also remove the WireGuard interface "${iface}" from the router, along with its routes, ip rules, and firewall zone.\n\nThis cannot be undone.`)) return;
    let dashboardPassword: string | undefined;
    if (requireDashboardAuth) {
      const pw = await askPassword({
        title: `Delete tunnel "${name}"`,
        description: "Removes the tunnel, interface, routes, ip rules and firewall zone.",
        confirmLabel: "Delete",
      });
      if (!pw) return;
      dashboardPassword = pw;
    }
    return withBusy(id, async () => {
      await api(`profiles/${id}`, {
        method: "DELETE",
        headers: dashboardPassword ? { "x-dashboard-password": dashboardPassword } : undefined,
      });
      if (rollback?.profileId === id) setRollback(null);
      await loadAll();
      router.refresh();
    });
  };


  const toggleTunnel = (id: string, currentlyUp: boolean) => withBusy(id, async () => {
    if (currentlyUp) {
      await api(`profiles/${id}/disconnect`, { method: "POST" });
      if (rollback?.profileId === id) setRollback(null);
    } else {
      await api(`profiles/${id}/connect`, { method: "POST" });
    }
    await loadAll();
    router.refresh();
  });

  function openEdit(p: ProfileView) {
    const peer = p.peers?.[0];
    setEditProfile(p);
    setEditForm({
      name: p.name,
      provider: p.provider ?? "",
      config: "",
      addresses: (p.addresses ?? []).join(", "),
      listenPort: p.listen_port ? String(p.listen_port) : "",
      dns: (p.dns ?? []).join(", "),
      mtu: p.mtu ? String(p.mtu) : "",
      peerPublicKey: peer?.public_key ?? "",
      peerEndpoint: peer?.endpoint ?? "",
      allowedIPs: (peer?.allowed_ips ?? []).join(", "),
      keepalive: peer?.persistent_keepalive ? String(peer.persistent_keepalive) : "",
      hasPsk: Boolean(peer?.has_preshared_key),
      psk: "",
    });
  }

  async function handleEditFile(file: File | null | undefined) {
    if (!file) return;
    setEditUploading(true);
    try {
      const text = await file.text();
      if (!/\[Interface\]/i.test(text)) throw new Error("No [Interface] section — not a WireGuard config");
      setEditForm((f) => ({ ...f, config: text }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setEditUploading(false); }
  }

  const updateProfile = () =>
    withBusy("edit", async () => {
      if (!editProfile) return;
      if (!editForm.name.trim()) throw new Error("Tunnel name is required");
      const split = (v: string) => v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
      const replaceConfig = editForm.config.trim();
      await api(`profiles/${editProfile.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editForm.name.trim(),
          ...(editForm.provider ? { provider: editForm.provider } : {}),
          ...(replaceConfig
            ? { config: editForm.config }
            : {
                wireguard: {
                  addresses: split(editForm.addresses),
                  dns: split(editForm.dns),
                  listen_port: Number(editForm.listenPort) || 0,
                  mtu: Number(editForm.mtu) || 0,
                  peers: [
                    {
                      public_key: editForm.peerPublicKey.trim(),
                      preshared_key: editForm.psk.trim(),
                      clear_preshared_key: !editForm.hasPsk,
                      endpoint: editForm.peerEndpoint.trim(),
                      allowed_ips: split(editForm.allowedIPs),
                      persistent_keepalive: Number(editForm.keepalive) || 0,
                    },
                  ],
                },
              }),
        }),
      });
      setEditProfile(null);
      await loadAll();
      router.refresh();
    });

  async function handleImportFile(file: File | null | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const text = await file.text();
      if (!/\[Interface\]/i.test(text)) throw new Error("That file does not look like a WireGuard config (no [Interface] section)");
      setImportForm((f) => ({ ...f, name: f.name.trim() || file.name.replace(/\.(conf|txt)$/i, ""), config: text }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setUploading(false); }
  }

  const importTunnel = () =>
    withBusy("import", async () => {
      if (!importForm.name.trim() || !importForm.config.trim()) throw new Error("name and WireGuard config are required");
      await api("profiles", {
        method: "POST",
        body: JSON.stringify({
          name: importForm.name.trim(),
          protocol: "wireguard",
          ...(importForm.provider ? { provider: importForm.provider } : {}),
          config: importForm.config,
        }),
      });
      setImportForm({ name: "", config: "", provider: "" });
      setShowImport(false);
      await loadAll();
      router.refresh();
    });

  const hasBlocker = preflightItems.some((i) => i.ok === false && i.blocking);

  // Best handshake epoch across all peers for a connection
  function bestHandshake(conn: ConnectionView | undefined): number {
    if (!conn?.peer_stats?.length) return 0;
    return Math.max(...conn.peer_stats.map((s) => s.latest_handshake_epoch));
  }

  async function addDeviceToTunnel(mac: string, profileId: string) {
    await withBusy(`assign-${mac}`, async () => {
      const profile = profiles.find((p) => p.id === profileId);
      const conn = connections[profileId];
      const isUp = conn?.up ?? conn?.state === "connected";
      if (!isUp) {
        await api(`profiles/${profileId}/connect`, { method: "POST" });
        setRollback({ profileId, name: profile?.name ?? profileId, expiresAt: Date.now() + 90_000 });
        setRollbackSecs(90);
      }
      await api("policies", {
        method: "POST",
        body: JSON.stringify({ scope: "device", target: mac.toUpperCase(), route_mode: "profile", profile_id: profileId, fallback: "allow" }),
      });
      await loadAll();
      router.refresh();
    });
  }

  async function removeDeviceFromTunnel(policyId: string, profileId: string) {
    await withBusy(`policy-${policyId}`, async () => {
      await api(`policies/${policyId}`, { method: "DELETE" });
      // Disconnect tunnel if this was the last device policy for it
      const remaining = policies.filter(
        (p) => p.ID !== policyId && p.Scope === "device" && p.RouteMode === "profile" && p.ProfileID === profileId,
      );
      if (remaining.length === 0) {
        const conn = connections[profileId];
        if (conn?.up ?? conn?.state === "connected") {
          await api(`profiles/${profileId}/disconnect`, { method: "POST" });
        }
      }
      await loadAll();
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm text-red-400">{error}</div>
      )}

      {/* Rollback countdown banner */}
      {rollback && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-500/8 px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <Timer className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <p className="text-sm font-medium text-amber-300">
                Tunnel &ldquo;{rollback.name}&rdquo; is up — confirm to keep it
              </p>
              <p className="text-xs text-[var(--foreground-muted)] mt-0.5">
                Auto-disconnect in <span className="font-mono font-semibold text-amber-400">{rollbackSecs}s</span> if not confirmed.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:shrink-0">
            <button
              onClick={() => void disconnectTunnel(rollback.profileId)}
              disabled={busy === rollback.profileId}
              className="flex-1 sm:flex-none max-sm:min-h-11 text-xs px-3 py-1.5 rounded border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors disabled:opacity-50"
            >
              Disconnect now
            </button>
            <button
              onClick={() => setRollback(null)}
              className="flex-1 sm:flex-none max-sm:min-h-11 text-xs bg-amber-500 hover:bg-amber-600 text-black font-semibold px-4 py-1.5 rounded transition-colors"
            >
              Keep connected ✓
            </button>
          </div>
        </div>
      )}

      {/* ── STEP 2: Tunnels ──────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <span className="text-xs font-mono text-[var(--foreground-muted)]">STEP 2</span>
          <Lock className={`w-4 h-4 ${providers.length === 0 ? "text-[var(--foreground-muted)]" : "text-indigo-400"}`} />
          Tunnels
        </h2>
        <button onClick={() => setShowImport(true)} className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 transition-colors">
          <Plus className="w-3.5 h-3.5" /> Import tunnel
        </button>
      </div>

      {(() => {
        const rows = profiles.map((p) => {
          const conn = connections[p.id];
          const up = conn?.up ?? conn?.state === "connected";
          const hs = fmtHandshake(bestHandshake(conn));
          const assignedPolicies = policies.filter((pol) => pol.Scope === "device" && pol.RouteMode === "profile" && pol.ProfileID === p.id);
          const assignedMacs = new Set(assignedPolicies.map((pol) => pol.Target.toLowerCase()));
          const availableDevices = devices.filter((d) => !assignedMacs.has(d.mac.toLowerCase()));

          const statusBadges = (
            <div className="flex items-center gap-1.5 flex-wrap">
              <Badge variant={up ? "success" : conn?.state === "error" ? "danger" : "muted"}>
                {up ? "up" : conn?.state === "error" ? "error" : "down"}
              </Badge>
              <Badge variant="accent">{p.protocol}</Badge>
              {up && conn?.uptime_seconds ? (
                <Badge variant="muted"><Clock className="w-3 h-3 mr-1" />{Math.floor(conn.uptime_seconds / 60)}m</Badge>
              ) : null}
              {rollback?.profileId === p.id && <Badge variant="warning"><Timer className="w-3 h-3 mr-1" />{rollbackSecs}s</Badge>}
            </div>
          );

          const devicesNode = (
            <div className="flex items-center gap-1.5 flex-wrap">
              {assignedPolicies.map((pol) => {
                const d = devices.find((x) => x.mac.toLowerCase() === pol.Target.toLowerCase());
                const isBusy = busy === `policy-${pol.ID}`;
                return (
                  <span key={pol.ID} className="flex items-center gap-1 text-xs bg-indigo-500/15 text-indigo-300 rounded-full px-2.5 py-0.5 max-sm:py-1.5">
                    {d?.hostname ?? pol.Target}
                    <button
                      onClick={() => void removeDeviceFromTunnel(pol.ID, p.id)}
                      disabled={isBusy}
                      aria-label={`Remove ${d?.hostname ?? pol.Target} from tunnel`}
                      className="hover:text-red-400 transition-colors disabled:opacity-40 ml-0.5 max-sm:p-1"
                    >
                      {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
                    </button>
                  </span>
                );
              })}
              {availableDevices.length > 0 && (
                <div className="relative">
                  <select
                    value=""
                    onChange={(e) => { if (e.target.value) void runPreflight(e.target.value, p.id); }}
                    disabled={!!busy}
                    className="text-xs appearance-none bg-transparent border border-dashed border-[var(--border)] rounded-full px-2.5 py-0.5 pr-5 max-sm:py-2 max-sm:pr-7 text-[var(--foreground-muted)] hover:border-indigo-500 hover:text-indigo-400 focus:outline-none cursor-pointer transition-colors disabled:opacity-40"
                  >
                    <option value="">+ Add device</option>
                    {[...availableDevices]
                      .sort((a, b) => (a.online === b.online ? 0 : a.online ? -1 : 1))
                      .map((d) => (
                        <option key={d.mac} value={d.mac}>
                          {d.hostname ?? d.mac}{d.ip ? ` (${d.ip})` : ""}{d.online ? "" : " — offline"}
                        </option>
                      ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 text-[var(--foreground-muted)]" />
                </div>
              )}
            </div>
          );

          const connectBtn = (extra = "") => (
            <button
              onClick={() => void toggleTunnel(p.id, up)}
              disabled={busy === p.id}
              title={up ? "Disconnect tunnel" : "Connect tunnel"}
              className={[
                "flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all disabled:opacity-40",
                up
                  ? "bg-indigo-500/20 border-indigo-500/50 text-indigo-300 hover:bg-red-500/15 hover:border-red-500/40 hover:text-red-400"
                  : "bg-white/5 border-[var(--border)] text-[var(--foreground-muted)] hover:border-green-500/40 hover:text-green-400",
                extra,
              ].join(" ")}
            >
              {busy === p.id
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : up ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
              <span>{busy === p.id ? (up ? "Disconnecting…" : "Connecting…") : up ? "Connected" : "Connect"}</span>
            </button>
          );

          const freeBtn = up && assignedPolicies.length === 0;

          return { p, conn, up, hs, devicesNode, statusBadges, connectBtn, freeBtn };
        });

        return (
          <>
            {/* Phone: one stacked card per tunnel */}
            <div className="sm:hidden space-y-3">
              {rows.length === 0 && (
                <Card className="px-4 py-8 text-center text-sm text-[var(--foreground-muted)]">
                  No tunnels yet — import a WireGuard <span className="font-mono text-xs">.conf</span> to get started.
                </Card>
              )}
              {rows.map(({ p, conn, up, hs, devicesNode, statusBadges, connectBtn, freeBtn }) => (
                <Card key={p.id} className="p-4 space-y-3">
                  <div className="min-w-0">
                    <div className="font-medium break-words">{p.name}</div>
                    <div className="text-[11px] text-[var(--foreground-muted)] font-mono mt-0.5 break-all">
                      {p.interface} · {p.addresses[0]}
                      {p.mtu ? ` · MTU ${p.mtu}` : ""}
                    </div>
                    {conn?.last_error && <div className="text-[11px] text-red-400 mt-0.5 break-words">{conn.last_error}</div>}
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {statusBadges}
                    <Badge variant={up ? hs.variant : "muted"}>
                      {up ? `handshake ${hs.label}` : "no handshake"}
                    </Badge>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] uppercase tracking-wider text-[var(--foreground-muted)]">Devices</div>
                    {devicesNode}
                  </div>
                  <div className="flex items-center gap-2 pt-3 border-t border-[var(--border)]">
                    {connectBtn("flex-1 min-h-11")}
                    {freeBtn && (
                      <button onClick={() => void disconnectTunnel(p.id)} disabled={busy === p.id} aria-label="Disconnect to free resources" title="No devices — disconnect to free resources" className="flex items-center justify-center min-h-11 min-w-11 rounded border border-[var(--border)] text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40">
                        <Square className="w-4 h-4" />
                      </button>
                    )}
                    <button onClick={() => openEdit(p)} disabled={!!busy} aria-label="Edit tunnel" className="flex items-center justify-center min-h-11 min-w-11 rounded border border-[var(--border)] text-[var(--foreground-muted)] hover:text-indigo-400 transition-colors disabled:opacity-40">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={() => void removeTunnel(p.id, p.name, p.interface)} disabled={!!busy} aria-label="Delete tunnel" className="flex items-center justify-center min-h-11 min-w-11 rounded border border-[var(--border)] text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </Card>
              ))}
            </div>

            <Card className="hidden sm:block p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    {["Tunnel", "Status", "Handshake", "Devices", "Actions"].map((h) => (
                      <th key={h} className="text-left text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider px-4 py-3">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-sm text-[var(--foreground-muted)]">
                        No tunnels yet — import a WireGuard <span className="font-mono text-xs">.conf</span> to get started.
                      </td>
                    </tr>
                  )}
                  {rows.map(({ p, conn, up, hs, devicesNode, statusBadges, connectBtn, freeBtn }) => (
                    <tr key={p.id} className="hover:bg-white/[0.02] transition-colors align-top">
                      <td className="px-4 py-3">
                        <div className="font-medium">{p.name}</div>
                        <div className="text-[11px] text-[var(--foreground-muted)] font-mono mt-0.5">
                          {p.interface} · {p.addresses[0]}
                          {p.mtu ? ` · MTU ${p.mtu}` : ""}
                        </div>
                        {conn?.last_error && <div className="text-[11px] text-red-400 mt-0.5">{conn.last_error}</div>}
                      </td>
                      <td className="px-4 py-3">{statusBadges}</td>
                      <td className="px-4 py-3">
                        <Badge variant={up ? hs.variant : "muted"}>{up ? hs.label : "—"}</Badge>
                      </td>
                      <td className="px-4 py-3">{devicesNode}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {freeBtn && (
                            <button onClick={() => void disconnectTunnel(p.id)} disabled={busy === p.id} className="flex items-center gap-1 text-xs text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40" title="No devices — disconnect to free resources">
                              <Square className="w-3 h-3" />
                            </button>
                          )}
                          {connectBtn()}
                          <button onClick={() => openEdit(p)} disabled={!!busy} className="text-[var(--foreground-muted)] hover:text-indigo-400 transition-colors disabled:opacity-40" title="Edit tunnel">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => void removeTunnel(p.id, p.name, p.interface)} disabled={!!busy} className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40" title="Delete tunnel">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        );
      })()}

      {/* Pre-flight modal */}
      {preflightPending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Pre-connect check</h3>
              <button onClick={() => setPreflightPending(null)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--foreground-muted)] mb-4">
              Verifying network state before bringing up{" "}
              <span className="font-semibold text-[var(--foreground)]">
                {profiles.find((p) => p.id === preflightPending.profileId)?.name ?? preflightPending.profileId}
              </span>
            </p>
            <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] overflow-hidden mb-4">
              {preflightItems.map((item, i) => (
                <div key={i} className="px-4 bg-[var(--background)]"><PreflightRow item={item} /></div>
              ))}
            </div>
            {!preflightDone && (
              <p className="text-xs text-[var(--foreground-muted)] mb-4 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking…
              </p>
            )}
            {preflightDone && hasBlocker && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3 text-xs text-red-400 mb-4">
                WAN default route check failed — connecting now could break management access.
              </div>
            )}
            {preflightDone && !hasBlocker && preflightItems.some((i) => i.ok === false) && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-xs text-amber-400 mb-4">
                Some checks have warnings. You can still proceed.
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button onClick={() => setPreflightPending(null)} className="text-sm px-3 py-1.5 rounded text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">Cancel</button>
              <button onClick={confirmPreflight} disabled={!preflightDone || hasBlocker} className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-1.5 rounded disabled:opacity-50 transition-colors">
                {!preflightDone ? "Checking…" : "Apply →"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import tunnel modal */}
      {showImport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => e.target === e.currentTarget && setShowImport(false)}
        >
          <div
            className="w-full max-w-2xl bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-6"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); void handleImportFile(e.dataTransfer.files?.[0]); }}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Import WireGuard tunnel</h3>
              <button onClick={() => setShowImport(false)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]"><X className="w-4 h-4" /></button>
            </div>

            <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Provider</label>
            <div className="relative mb-4">
              <select
                value={importForm.provider}
                onChange={(e) => setImportForm((f) => ({ ...f, provider: e.target.value }))}
                className={selectBase}
              >
                {readyProviders.length === 0 && <option value="">no tunnel-ready provider</option>}
                {readyProviders.map((p) => <option key={p.id} value={p.label}>{p.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-[1.375rem] top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)]" />
            </div>

            <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Tunnel name</label>
            <input
              value={importForm.name}
              onChange={(e) => setImportForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="proton-switzerland"
              className="w-full mb-1 bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-sm focus:outline-none focus:border-indigo-500"
            />
            <p className="text-[11px] text-[var(--foreground-muted)] mb-4">Prefilled from the file name — edit to change the label.</p>

            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">WireGuard config (.conf)</label>
              <label
                className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer transition-colors"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); void handleImportFile(e.dataTransfer.files?.[0]); }}
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? "reading…" : "upload .conf"}
                <input type="file" accept=".conf,.txt,text/plain" className="hidden" onChange={(e) => void handleImportFile(e.target.files?.[0])} />
              </label>
            </div>
            <textarea
              value={importForm.config}
              onChange={(e) => setImportForm((f) => ({ ...f, config: e.target.value }))}
              rows={12}
              spellCheck={false}
              placeholder={"[Interface]\nPrivateKey = ...\nAddress = 10.2.0.2/32\n\n[Peer]\nPublicKey = ...\nEndpoint = host:51820\nAllowedIPs = 0.0.0.0/0"}
              className="w-full mt-1 bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-2 text-xs font-mono focus:outline-none focus:border-indigo-500"
            />
            <p className="text-[11px] text-[var(--foreground-muted)] mt-2">Keys are encrypted at rest on the router and never returned by the API.</p>

            <div className="flex items-center justify-end gap-2 mt-5">
              <button onClick={() => setShowImport(false)} className="text-sm px-3 py-1.5 rounded text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">Cancel</button>
              <button onClick={() => void importTunnel()} disabled={busy === "import"} className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-1.5 rounded disabled:opacity-50 transition-colors">
                {busy === "import" ? "Importing…" : "Import"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit tunnel modal */}
      {editProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => e.target === e.currentTarget && setEditProfile(null)}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Edit tunnel</h3>
              <button onClick={() => setEditProfile(null)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]"><X className="w-4 h-4" /></button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Provider</label>
                <div className="relative">
                  <select
                    value={editForm.provider}
                    onChange={(e) => setEditForm((f) => ({ ...f, provider: e.target.value }))}
                    className={selectBase}
                  >
                    {readyProviders.length === 0 && <option value="">no tunnel-ready provider</option>}
                    {readyProviders.map((p) => <option key={p.id} value={p.label}>{p.label}</option>)}
                    {editForm.provider && !readyProviders.find((p) => p.label === editForm.provider) && (
                      <option value={editForm.provider}>{editForm.provider}</option>
                    )}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-[1.375rem] top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)]" />
                </div>
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Tunnel name</label>
                <input
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Interface */}
            <div className="rounded-xl border border-[var(--border)] p-3 mb-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">Interface</p>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">Public key</label>
                <input
                  readOnly
                  value={editProfile.public_key ?? ""}
                  className="w-full bg-white/5 border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono text-[var(--foreground-muted)] cursor-default focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">Addresses</label>
                  <input
                    value={editForm.addresses}
                    onChange={(e) => setEditForm((f) => ({ ...f, addresses: e.target.value }))}
                    placeholder="10.2.0.2/32, fd00::2/128"
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">Listen port</label>
                  <input
                    type="number"
                    value={editForm.listenPort}
                    onChange={(e) => setEditForm((f) => ({ ...f, listenPort: e.target.value }))}
                    placeholder="51820"
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">DNS</label>
                  <input
                    value={editForm.dns}
                    onChange={(e) => setEditForm((f) => ({ ...f, dns: e.target.value }))}
                    placeholder="1.1.1.1"
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">MTU</label>
                  <input
                    type="number"
                    value={editForm.mtu}
                    onChange={(e) => setEditForm((f) => ({ ...f, mtu: e.target.value }))}
                    placeholder="1420"
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* Peer */}
            <div className="rounded-xl border border-[var(--border)] p-3 mb-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">Peer</p>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">Public key</label>
                <input
                  value={editForm.peerPublicKey}
                  onChange={(e) => setEditForm((f) => ({ ...f, peerPublicKey: e.target.value }))}
                  className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={editForm.hasPsk}
                  onChange={(e) => setEditForm((f) => ({ ...f, hasPsk: e.target.checked, psk: e.target.checked ? f.psk : "" }))}
                  className="w-3.5 h-3.5 rounded accent-indigo-500"
                />
                Preshared key
                {editProfile.peers?.[0]?.has_preshared_key && !editForm.hasPsk && (
                  <span className="text-[10px] text-amber-400">will be cleared</span>
                )}
              </label>
              {editForm.hasPsk && (
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">
                    Preshared key {editProfile.peers?.[0]?.has_preshared_key ? "(leave blank to keep current)" : ""}
                  </label>
                  <input
                    type="password"
                    value={editForm.psk}
                    onChange={(e) => setEditForm((f) => ({ ...f, psk: e.target.value }))}
                    placeholder="••••••••"
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">Endpoint</label>
                  <input
                    value={editForm.peerEndpoint}
                    onChange={(e) => setEditForm((f) => ({ ...f, peerEndpoint: e.target.value }))}
                    placeholder="vpn.example.com:51820"
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">Persistent keepalive</label>
                  <input
                    type="number"
                    value={editForm.keepalive}
                    onChange={(e) => setEditForm((f) => ({ ...f, keepalive: e.target.value }))}
                    placeholder="25"
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">Allowed IPs</label>
                <input
                  value={editForm.allowedIPs}
                  onChange={(e) => setEditForm((f) => ({ ...f, allowedIPs: e.target.value }))}
                  placeholder="0.0.0.0/0, ::/0"
                  className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500"
                />
                <p className="text-[10px] text-[var(--foreground-muted)] mt-1">
                  Networks routed through this tunnel. Device assignment (scope) is set in Step 2 before the tunnel can be enabled.
                </p>
              </div>
            </div>

            <details className="mb-2">
              <summary className="text-xs text-[var(--foreground-muted)] cursor-pointer hover:text-[var(--foreground)]">Advanced: replace full config</summary>
              <div className="flex items-center justify-between gap-2 mt-2 mb-1">
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">WireGuard config (.conf)</label>
                <label className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  {editUploading ? "reading…" : "upload new .conf"}
                  <input type="file" accept=".conf,.txt,text/plain" className="hidden" onChange={(e) => void handleEditFile(e.target.files?.[0])} />
                </label>
              </div>
              <textarea
                value={editForm.config}
                onChange={(e) => setEditForm((f) => ({ ...f, config: e.target.value }))}
                rows={8}
                spellCheck={false}
                placeholder={"Leave empty to use the fields above.\n\n[Interface]\nPrivateKey = ...\n\n[Peer]\nPublicKey = ..."}
                className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-2 text-xs font-mono focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[11px] text-[var(--foreground-muted)] mt-1">If filled, this replaces the structured fields above.</p>
            </details>

            <div className="flex items-center justify-end gap-2 mt-4">
              <button onClick={() => setEditProfile(null)} className="text-sm px-3 py-1.5 rounded text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">Cancel</button>
              <button onClick={() => void updateProfile()} disabled={busy === "edit"} className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-1.5 rounded disabled:opacity-50 transition-colors">
                {busy === "edit" ? "Saving…" : "Save changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
