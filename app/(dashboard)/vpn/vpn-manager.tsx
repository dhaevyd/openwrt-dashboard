"use client";
import { useEscape } from "@/lib/use-escape";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Lock, Clock, Square, Trash2, Plus, X,
  Upload, AlertTriangle, CheckCircle, Loader2, Timer,
  Pencil, ChevronDown, ToggleLeft, ToggleRight, ShieldAlert,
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
  remotes?: string[];
  needs_auth?: boolean;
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

type ConflictInfo = {
  mac: string;
  deviceName: string;
  targetProfileId: string;
  conflictProfileId: string;
  conflictProfileName: string;
  conflictPolicyId: string;
};

function fmtHandshake(epoch: number): { label: string; variant: "success" | "warning" | "danger" | "muted" } {
  if (!epoch) return { label: "Never", variant: "muted" };
  const diff = Math.floor(Date.now() / 1000) - epoch;
  if (diff < 0) return { label: "just now", variant: "success" };
  const label =
    diff < 60 ? `${diff}s ago` : diff < 3600 ? `${Math.floor(diff / 60)} min ago` : `${Math.floor(diff / 3600)}h ago`;
  const mins = diff / 60;
  return { label, variant: mins > 10 ? "danger" : mins > 3 ? "warning" : "success" };
}

type Protocol = "wireguard" | "openvpn";

// Mirrors the daemon's detection so the modal can adapt as soon as a file lands.
function detectProtocol(config: string): Protocol | null {
  if (/^\s*\[Interface\]/im.test(config)) return "wireguard";
  if (/^\s*(--)?(client\s*$|remote\s+\S|<connection>)/m.test(config)) return "openvpn";
  return null;
}

// True when the .ovpn asks for a login that it does not carry itself.
function needsLogin(config: string): boolean {
  return /^\s*(--)?auth-user-pass\b/m.test(config) && !/^\s*<auth-user-pass>/m.test(config);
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

function AddDeviceSelect({
  availableDevices,
  profileId,
  busy,
  onSelect,
}: {
  availableDevices: DeviceView[];
  profileId: string;
  busy: string | null;
  onSelect: (mac: string, profileId: string) => void;
}) {
  // Where the menu sits on screen. Null while closed.
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const open = place !== null;
  useEscape(open, () => setPlace(null));

  useEffect(() => {
    if (!open) return;
    const close = () => setPlace(null);
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menu.current?.contains(t)) close();
    }
    // The menu is pinned to the screen, so close it if the page moves under it.
    const onScroll = (e: Event) => { if (!menu.current?.contains(e.target as Node)) close(); };
    // Phones fire resize when the address bar slides away; only a width change
    // (rotation, window resize) really moves the button.
    const width = window.innerWidth;
    const onResize = () => { if (window.innerWidth !== width) close(); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  if (availableDevices.length === 0) return null;
  const sorted = [...availableDevices].sort((a, b) => (a.hostname ?? a.mac).localeCompare(b.hostname ?? b.mac));

  const toggle = () => {
    if (open) return setPlace(null);
    const box = ref.current!.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 12;
    const above = box.top - 12;
    const up = below < 200 && above > below;
    setPlace({
      left: Math.max(8, Math.min(box.left, window.innerWidth - 268)),
      ...(up ? { bottom: window.innerHeight - box.top + 4 } : { top: box.bottom + 4 }),
      maxHeight: Math.min(288, up ? above : below),
    });
  };

  return (
    <div ref={ref}>
      <button
        disabled={!!busy}
        onClick={toggle}
        aria-expanded={open}
        className="relative text-xs border border-dashed border-[var(--border)] rounded-full px-2.5 py-1.5 sm:py-0.5 pr-6 text-[var(--foreground-muted)] hover:border-blue-500 hover:text-blue-400 focus:outline-none cursor-pointer transition-colors disabled:opacity-40"
      >
        + Add device
        <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3" />
      </button>
      {/* Drawn on <body> so it can never stretch or shift the card it belongs to. */}
      {place && createPortal(
        <div ref={menu} style={place} className="fixed z-50 w-[260px] overflow-y-auto overscroll-contain bg-[var(--surface)] border border-[var(--border)] rounded-lg shadow-lg">
          {sorted.map((d) => (
            <button
              key={d.mac}
              onClick={() => { setPlace(null); onSelect(d.mac, profileId); }}
              className="block w-full text-left px-3 py-3 sm:py-2 text-sm sm:text-xs hover:bg-white/5 transition-colors truncate"
            >
              {d.hostname ?? d.mac}{d.ip ? ` (${d.ip})` : ""}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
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

const inputCls = "w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-2 text-sm focus:outline-none focus:border-indigo-500";
const inputMonoCls = "w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-2 text-xs font-mono focus:outline-none focus:border-indigo-500";
const selectBase = "w-full appearance-none bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-2 pr-8 text-sm focus:outline-none focus:border-indigo-500";

// Modal shell — full-screen on mobile, centred card on sm+
function Modal({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEscape(true, onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        {children}
      </div>
    </div>
  );
}

function ModalWide({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEscape(true, onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        {children}
      </div>
    </div>
  );
}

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
  const providersFor = (protocol: string) =>
    providers.filter((p) => p.tunnel_ready !== false && (!p.protocol || p.protocol === protocol));

  const [profiles, setProfiles] = useState(initialProfiles);
  const [connections, setConnections] = useState<Record<string, ConnectionView>>(
    Object.fromEntries(initialConnections.map((c) => [c.profile_id, c])),
  );
  const [policies, setPolicies] = useState(initialPolicies);
  const [devices, setDevices] = useState(initialDevices);
  const [error, setError] = useState(initialError ?? "");
  const [busy, setBusy] = useState<string | null>(null);

  const [showImport, setShowImport] = useState(false);
  const [importForm, setImportForm] = useState({ name: "", config: "", provider: "", username: "", password: "" });
  const [uploading, setUploading] = useState(false);

  const [editProfile, setEditProfile] = useState<ProfileView | null>(null);
  const [editForm, setEditForm] = useState({
    name: "", provider: "", config: "", addresses: "", listenPort: "",
    dns: "", mtu: "", peerPublicKey: "", peerEndpoint: "", allowedIPs: "",
    keepalive: "", hasPsk: false, psk: "", username: "", password: "",
  });
  const [editUploading, setEditUploading] = useState(false);

  const [preflightPending, setPreflightPending] = useState<{ mac: string; profileId: string } | null>(null);
  const [preflightItems, setPreflightItems] = useState<PreflightItem[]>([]);
  const [preflightDone, setPreflightDone] = useState(false);

  const [conflict, setConflict] = useState<ConflictInfo | null>(null);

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
        } finally { setBusy(null); }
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

  function isUp(profileId: string) {
    const conn = connections[profileId];
    return conn?.up ?? conn?.state === "connected";
  }

  // mac → active policy on a currently-up tunnel (excluding a given profile)
  function activeConflict(mac: string, excludeProfileId: string): { policy: PolicyView; profileName: string } | null {
    const conflictPolicy = policies.find(
      (p) =>
        p.Scope === "device" &&
        p.RouteMode === "profile" &&
        p.Target.toLowerCase() === mac.toLowerCase() &&
        p.ProfileID !== excludeProfileId &&
        isUp(p.ProfileID),
    );
    if (!conflictPolicy) return null;
    const profileName = profiles.find((p) => p.id === conflictPolicy.ProfileID)?.name ?? conflictPolicy.ProfileID;
    return { policy: conflictPolicy, profileName };
  }

  // ── device assignment ─────────────────────────────────────────────────────

  async function runPreflight(mac: string, profileId: string) {
    // Check for active conflict first — block before even running preflight
    const conflict = activeConflict(mac, profileId);
    if (conflict) {
      const device = devices.find((d) => d.mac.toLowerCase() === mac.toLowerCase());
      setConflict({
        mac,
        deviceName: device?.hostname ?? mac,
        targetProfileId: profileId,
        conflictProfileId: conflict.policy.ProfileID,
        conflictProfileName: conflict.profileName,
        conflictPolicyId: conflict.policy.ID,
      });
      return;
    }

    setPreflightPending({ mac, profileId });
    setPreflightDone(false);
    setPreflightItems([
      { label: "Internet connectivity", ok: null },
      { label: "WAN default route", ok: null },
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
      // Remove any existing policy for this device on this profile
      const existing = policies.find(
        (p) => p.Scope === "device" && p.Target.toLowerCase() === mac.toLowerCase() && p.ProfileID === profileId,
      );
      if (existing) await api(`policies/${existing.ID}`, { method: "DELETE" });

      const profile = profiles.find((p) => p.id === profileId);
      if (!isUp(profileId)) {
        await api(`profiles/${profileId}/connect`, { method: "POST" });
        setRollback({ profileId, name: profile?.name ?? profileId, expiresAt: Date.now() + 90_000 });
        setRollbackSecs(90);
      }

      await api("policies", {
        method: "POST",
        body: JSON.stringify({
          scope: "device",
          target: mac.toUpperCase(),
          route_mode: "profile",
          profile_id: profileId,
          fallback: "allow",
        }),
      });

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

  // Conflict resolution: disconnect the conflicting tunnel, then proceed
  async function resolveByDisconnect() {
    if (!conflict) return;
    const { mac, targetProfileId, conflictProfileId } = conflict;
    setConflict(null);
    await withBusy(`resolve-${mac}`, async () => {
      await api(`profiles/${conflictProfileId}/disconnect`, { method: "POST" });
      await loadAll();
    });
    void runPreflight(mac, targetProfileId);
  }

  // Conflict resolution: remove device from conflicting policy only, don't disconnect tunnel
  async function resolveByMove() {
    if (!conflict) return;
    const { mac, targetProfileId, conflictPolicyId, conflictProfileId } = conflict;
    setConflict(null);
    await withBusy(`resolve-${mac}`, async () => {
      await api(`policies/${conflictPolicyId}`, { method: "DELETE" });
      // Auto-disconnect conflicting tunnel if no devices left
      const remaining = policies.filter(
        (p) => p.ID !== conflictPolicyId && p.Scope === "device" && p.RouteMode === "profile" && p.ProfileID === conflictProfileId,
      );
      if (remaining.length === 0 && isUp(conflictProfileId)) {
        await api(`profiles/${conflictProfileId}/disconnect`, { method: "POST" });
      }
      await loadAll();
    });
    void runPreflight(mac, targetProfileId);
  }

  // ── tunnel management ─────────────────────────────────────────────────────

  const disconnectTunnel = (id: string) => withBusy(id, async () => {
    await api(`profiles/${id}/disconnect`, { method: "POST" });
    if (rollback?.profileId === id) setRollback(null);
    await loadAll();
    router.refresh();
  });

  const removeTunnel = async (id: string, name: string, iface: string) => {
    if (!confirm(`Delete tunnel "${name}"?\n\nThis will also remove the VPN interface "${iface}" from the router, along with its routes, ip rules, and firewall zone.\n\nThis cannot be undone.`)) return;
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
      username: "",
      password: "",
    });
  }

  async function handleEditFile(file: File | null | undefined) {
    if (!file) return;
    setEditUploading(true);
    try {
      const text = await file.text();
      if (detectProtocol(text) !== editProfile?.protocol) throw new Error(`That file is not a ${editProfile?.protocol} config`);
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
      const isOvpn = editProfile.protocol === "openvpn";
      await api(`profiles/${editProfile.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editForm.name.trim(),
          ...(editForm.provider ? { provider: editForm.provider } : {}),
          ...(isOvpn
            ? {
                ...(replaceConfig ? { config: editForm.config } : {}),
                username: editForm.username,
                password: editForm.password,
              }
            : replaceConfig
            ? { config: editForm.config }
            : {
                wireguard: {
                  addresses: split(editForm.addresses),
                  dns: split(editForm.dns),
                  listen_port: Number(editForm.listenPort) || 0,
                  mtu: Number(editForm.mtu) || 0,
                  peers: [{
                    public_key: editForm.peerPublicKey.trim(),
                    preshared_key: editForm.psk.trim(),
                    clear_preshared_key: !editForm.hasPsk,
                    endpoint: editForm.peerEndpoint.trim(),
                    allowed_ips: split(editForm.allowedIPs),
                    persistent_keepalive: Number(editForm.keepalive) || 0,
                  }],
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
      if (!detectProtocol(text)) throw new Error("That file is neither a WireGuard config nor an OpenVPN profile");
      setImportForm((f) => ({ ...f, name: f.name.trim() || file.name.replace(/\.(conf|ovpn|txt)$/i, ""), config: text }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setUploading(false); }
  }

  const importProtocol = detectProtocol(importForm.config);
  // Until a file says which protocol it is, offer every provider that can run tunnels.
  const importProviders = importProtocol ? providersFor(importProtocol) : providers.filter((p) => p.tunnel_ready !== false);
  // Never send a provider left over from a config of the other protocol.
  const importProvider = importProviders.find((p) => p.label === importForm.provider)?.label ?? importProviders[0]?.label ?? "";
  const importNeedsLogin = importProtocol === "openvpn" && needsLogin(importForm.config);

  const importTunnel = () =>
    withBusy("import", async () => {
      if (!importForm.name.trim() || !importForm.config.trim()) throw new Error("name and config are required");
      if (!importProtocol) throw new Error("Config is neither WireGuard nor OpenVPN");
      if (importNeedsLogin && (!importForm.username || !importForm.password)) throw new Error("This profile needs a username and password");
      await api("profiles", {
        method: "POST",
        body: JSON.stringify({
          name: importForm.name.trim(),
          protocol: importProtocol,
          ...(importProvider ? { provider: importProvider } : {}),
          config: importForm.config,
          ...(importNeedsLogin ? { username: importForm.username, password: importForm.password } : {}),
        }),
      });
      setImportForm({ name: "", config: "", provider: "", username: "", password: "" });
      setShowImport(false);
      await loadAll();
      router.refresh();
    });

  const hasBlocker = preflightItems.some((i) => i.ok === false && i.blocking);

  function bestHandshake(conn: ConnectionView | undefined): number {
    if (!conn?.peer_stats?.length) return 0;
    return Math.max(...conn.peer_stats.map((s) => s.latest_handshake_epoch));
  }

  async function removeDeviceFromTunnel(policyId: string, profileId: string) {
    await withBusy(`policy-${policyId}`, async () => {
      await api(`policies/${policyId}`, { method: "DELETE" });
      const remaining = policies.filter(
        (p) => p.ID !== policyId && p.Scope === "device" && p.RouteMode === "profile" && p.ProfileID === profileId,
      );
      if (remaining.length === 0 && isUp(profileId)) {
        await api(`profiles/${profileId}/disconnect`, { method: "POST" });
      }
      await loadAll();
      router.refresh();
    });
  }

  // ── render helpers ────────────────────────────────────────────────────────

  function renderTunnelRow(p: ProfileView) {
    const conn = connections[p.id];
    const up = isUp(p.id);
    const hs = fmtHandshake(bestHandshake(conn));
    const assignedPolicies = policies.filter(
      (pol) => pol.Scope === "device" && pol.RouteMode === "profile" && pol.ProfileID === p.id,
    );
    const assignedMacs = new Set(assignedPolicies.map((pol) => pol.Target.toLowerCase()));
    // Only show online devices in the add-device dropdown
    const availableDevices = devices.filter(
      (d) => d.online && !assignedMacs.has(d.mac.toLowerCase()),
    );

    return { conn, up, hs, assignedPolicies, availableDevices };
  }

  function DeviceChips({ assignedPolicies, profileId }: { assignedPolicies: PolicyView[]; profileId: string }) {
    return (
      <>
        {assignedPolicies.map((pol) => {
          const d = devices.find((x) => x.mac.toLowerCase() === pol.Target.toLowerCase());
          const isBusy = busy === `policy-${pol.ID}`;
          return (
            <span key={pol.ID} className="inline-flex items-center gap-1 text-xs bg-indigo-500/15 text-indigo-300 rounded-full px-2.5 py-0.5">
              {d?.hostname ?? pol.Target}
              <button
                onClick={() => void removeDeviceFromTunnel(pol.ID, profileId)}
                disabled={isBusy}
                className="hover:text-red-400 transition-colors disabled:opacity-40 ml-0.5"
              >
                {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
              </button>
            </span>
          );
        })}
      </>
    );
  }


  function ToggleBtn({ profileId, up }: { profileId: string; up: boolean }) {
    return (
      <button
        onClick={() => void toggleTunnel(profileId, up)}
        disabled={busy === profileId}
        title={up ? "Disconnect tunnel" : "Connect tunnel"}
        className={[
          "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all disabled:opacity-40",
          up
            ? "bg-indigo-500/20 border-indigo-500/50 text-indigo-300 hover:bg-red-500/15 hover:border-red-500/40 hover:text-red-400"
            : "bg-white/5 border-[var(--border)] text-[var(--foreground-muted)] hover:border-green-500/40 hover:text-green-400",
        ].join(" ")}
      >
        {busy === profileId
          ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
          : up ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
        <span>{busy === profileId ? (up ? "Disconnecting…" : "Connecting…") : up ? "Connected" : "Connect"}</span>
      </button>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm text-red-400">{error}</div>
      )}

      {/* Rollback countdown banner */}
      {rollback && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-500/8 px-4 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <Timer className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-amber-300">
                Tunnel &ldquo;{rollback.name}&rdquo; is up — confirm to keep it
              </p>
              <p className="text-xs text-[var(--foreground-muted)] mt-0.5">
                Auto-disconnect in <span className="font-mono font-semibold text-amber-400">{rollbackSecs}s</span> if not confirmed.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => void disconnectTunnel(rollback.profileId)}
              disabled={busy === rollback.profileId}
              className="flex-1 sm:flex-none text-xs px-3 py-2 rounded border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors disabled:opacity-50"
            >
              Disconnect now
            </button>
            <button
              onClick={() => setRollback(null)}
              className="flex-1 sm:flex-none text-xs bg-amber-500 hover:bg-amber-600 text-black font-semibold px-4 py-2 rounded transition-colors"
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

      {/* Mobile: card list */}
      <div className="sm:hidden space-y-3">
        {profiles.length === 0 && (
          <Card className="px-4 py-10 text-center text-sm text-[var(--foreground-muted)]">
            No tunnels yet — import a WireGuard <span className="font-mono text-xs">.conf</span> or OpenVPN <span className="font-mono text-xs">.ovpn</span> to get started.
          </Card>
        )}
        {profiles.map((p) => {
          const { conn, up, hs, assignedPolicies, availableDevices } = renderTunnelRow(p);
          return (
            <Card key={p.id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">{p.name}</div>
                  <div className="text-[11px] text-[var(--foreground-muted)] font-mono mt-0.5 truncate">
                    {p.interface} · {p.addresses[0] ?? p.remotes?.[0]}{p.mtu ? ` · MTU ${p.mtu}` : ""}
                  </div>
                  {conn?.last_error && <div className="text-[11px] text-red-400 mt-0.5">{conn.last_error}</div>}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button onClick={() => openEdit(p)} disabled={!!busy} className="text-[var(--foreground-muted)] hover:text-indigo-400 transition-colors disabled:opacity-40">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => void removeTunnel(p.id, p.name, p.interface)} disabled={!!busy} className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <Badge variant={up ? "success" : conn?.state === "error" ? "danger" : "muted"}>
                  {up ? "up" : conn?.state === "error" ? "error" : "down"}
                </Badge>
                <Badge variant="accent">{p.protocol}</Badge>
                {up && conn?.uptime_seconds ? (
                  <Badge variant="muted"><Clock className="w-3 h-3 mr-1" />{Math.floor(conn.uptime_seconds / 60)}m</Badge>
                ) : null}
                {rollback?.profileId === p.id && <Badge variant="warning"><Timer className="w-3 h-3 mr-1" />{rollbackSecs}s</Badge>}
                {up && p.protocol === "wireguard" && <Badge variant={hs.variant}><Clock className="w-3 h-3 mr-1" />{hs.label}</Badge>}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <DeviceChips assignedPolicies={assignedPolicies} profileId={p.id} />
                <AddDeviceSelect availableDevices={availableDevices} profileId={p.id} busy={busy} onSelect={(mac, pid) => void runPreflight(mac, pid)} />
              </div>
              <div className="flex items-center gap-2">
                {up && assignedPolicies.length === 0 && (
                  <button onClick={() => void disconnectTunnel(p.id)} disabled={busy === p.id} className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40">
                    <Square className="w-3.5 h-3.5" />
                  </button>
                )}
                <ToggleBtn profileId={p.id} up={up} />
              </div>
            </Card>
          );
        })}
      </div>

      {/* Desktop: table */}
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
            {profiles.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-sm text-[var(--foreground-muted)]">
                  No tunnels yet — import a WireGuard <span className="font-mono text-xs">.conf</span> or OpenVPN <span className="font-mono text-xs">.ovpn</span> to get started.
                </td>
              </tr>
            )}
            {profiles.map((p) => {
              const { conn, up, hs, assignedPolicies, availableDevices } = renderTunnelRow(p);
              return (
                <tr key={p.id} className="hover:bg-white/[0.02] transition-colors align-top">
                  <td className="px-4 py-3">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-[11px] text-[var(--foreground-muted)] font-mono mt-0.5">
                      {p.interface} · {p.addresses[0] ?? p.remotes?.[0]}{p.mtu ? ` · MTU ${p.mtu}` : ""}
                    </div>
                    {conn?.last_error && <div className="text-[11px] text-red-400 mt-0.5">{conn.last_error}</div>}
                  </td>
                  <td className="px-4 py-3">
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
                  </td>
                  <td className="px-4 py-3">
                    {/* OpenVPN exposes no handshake time */}
                    <Badge variant={up && p.protocol === "wireguard" ? hs.variant : "muted"}>{up && p.protocol === "wireguard" ? hs.label : "—"}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <DeviceChips assignedPolicies={assignedPolicies} profileId={p.id} />
                      <AddDeviceSelect availableDevices={availableDevices} profileId={p.id} busy={busy} onSelect={(mac, pid) => void runPreflight(mac, pid)} />
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex flex-nowrap items-center gap-2">
                      {up && assignedPolicies.length === 0 && (
                        <button onClick={() => void disconnectTunnel(p.id)} disabled={busy === p.id} className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40" title="No devices — disconnect to free resources">
                          <Square className="w-3 h-3" />
                        </button>
                      )}
                      <ToggleBtn profileId={p.id} up={up} />
                      <button onClick={() => openEdit(p)} disabled={!!busy} className="text-[var(--foreground-muted)] hover:text-indigo-400 transition-colors disabled:opacity-40" title="Edit tunnel">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => void removeTunnel(p.id, p.name, p.interface)} disabled={!!busy} className="text-[var(--foreground-muted)] hover:text-red-400 transition-colors disabled:opacity-40" title="Delete tunnel">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      {/* ── Conflict warning modal ────────────────────────────────────────────── */}
      {conflict && (
        <Modal onClose={() => setConflict(null)}>
          <div className="flex items-center justify-between px-5 pt-5 pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
              <h3 className="text-base font-semibold">Device conflict</h3>
            </div>
            <button onClick={() => setConflict(null)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="px-5 pb-2 overflow-y-auto">
            <p className="text-sm text-[var(--foreground-muted)] mb-4">
              <span className="font-semibold text-[var(--foreground)]">{conflict.deviceName}</span> is already actively routed through{" "}
              <span className="font-semibold text-amber-300">{conflict.conflictProfileName}</span>, which is currently connected.
              A device can only be active on one tunnel at a time.
            </p>
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-300 mb-4">
              You must resolve this before adding the device to this tunnel.
            </div>
          </div>
          <div className="px-5 pb-5 flex flex-col gap-2">
            <button
              onClick={() => void resolveByMove()}
              disabled={!!busy}
              className="w-full text-sm bg-indigo-500 hover:bg-indigo-600 text-white font-medium px-4 py-2.5 rounded-lg disabled:opacity-50 transition-colors"
            >
              Move device here
              <span className="block text-xs font-normal opacity-70 mt-0.5">Remove from {conflict.conflictProfileName}, add here</span>
            </button>
            <button
              onClick={() => void resolveByDisconnect()}
              disabled={!!busy}
              className="w-full text-sm border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] px-4 py-2.5 rounded-lg disabled:opacity-50 transition-colors"
            >
              Disconnect {conflict.conflictProfileName} first
              <span className="block text-xs font-normal opacity-70 mt-0.5">Then connect this tunnel with the device</span>
            </button>
            <button
              onClick={() => setConflict(null)}
              className="w-full text-sm text-[var(--foreground-muted)] hover:text-[var(--foreground)] px-4 py-2 rounded-lg transition-colors"
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}

      {/* ── Pre-flight modal ──────────────────────────────────────────────────── */}
      {preflightPending && (
        <Modal onClose={() => setPreflightPending(null)}>
          <div className="flex items-center justify-between px-5 pt-5 pb-3">
            <h3 className="text-base font-semibold">Pre-connect check</h3>
            <button onClick={() => setPreflightPending(null)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="px-5 pb-2 overflow-y-auto flex-1">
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
          </div>
          <div className="px-5 pb-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button onClick={() => setPreflightPending(null)} className="text-sm px-4 py-2.5 rounded-lg border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">
              Cancel
            </button>
            <button onClick={confirmPreflight} disabled={!preflightDone || hasBlocker} className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-2.5 rounded-lg disabled:opacity-50 transition-colors">
              {!preflightDone ? "Checking…" : "Apply →"}
            </button>
          </div>
        </Modal>
      )}

      {/* ── Import tunnel modal ───────────────────────────────────────────────── */}
      {showImport && (
        <ModalWide
          onClose={() => setShowImport(false)}
        >
          <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0">
            <h3 className="text-base font-semibold">Import {importProtocol === "openvpn" ? "OpenVPN " : importProtocol ? "WireGuard " : ""}tunnel</h3>
            <button onClick={() => setShowImport(false)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div
            className="px-5 overflow-y-auto flex-1 space-y-3"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); void handleImportFile(e.dataTransfer.files?.[0]); }}
          >
            <div>
              <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider block mb-1">Provider</label>
              <div className="relative">
                <select value={importProvider} onChange={(e) => setImportForm((f) => ({ ...f, provider: e.target.value }))} className={selectBase}>
                  {importProviders.length === 0 && <option value="">none (plain config)</option>}
                  {importProviders.map((p) => (
                    <option key={p.id} value={p.label}>{p.label}{!importProtocol && p.protocol ? ` (${p.protocol === "openvpn" ? "OpenVPN" : "WireGuard"})` : ""}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)]" />
              </div>
            </div>
            <div>
              <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider block mb-1">Tunnel name</label>
              <input
                value={importForm.name}
                onChange={(e) => setImportForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="proton-switzerland"
                className={inputCls}
              />
              <p className="text-[11px] text-[var(--foreground-muted)] mt-1">Prefilled from the file name — edit to change the label.</p>
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Config (.conf or .ovpn)</label>
                <label className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer transition-colors shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? "reading…" : "upload file"}
                  <input type="file" accept=".conf,.ovpn,.txt,text/plain" className="hidden" onChange={(e) => void handleImportFile(e.target.files?.[0])} />
                </label>
              </div>
              <textarea
                value={importForm.config}
                onChange={(e) => setImportForm((f) => ({ ...f, config: e.target.value }))}
                rows={8}
                spellCheck={false}
                placeholder={"[Interface]\nPrivateKey = ...\nAddress = ...\n\n[Peer]\nPublicKey = ...\nEndpoint = host:port\nAllowedIPs = ...\n\n— or paste an OpenVPN .ovpn profile —"}
                className={inputMonoCls + " resize-none"}
              />
              <p className="text-[11px] text-[var(--foreground-muted)] mt-1">Keys are encrypted at rest and never returned by the API.</p>
            </div>
            {importNeedsLogin && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2">
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider block mb-1">VPN username</label>
                  <input autoComplete="off" value={importForm.username} onChange={(e) => setImportForm((f) => ({ ...f, username: e.target.value }))} className={inputCls} />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider block mb-1">VPN password</label>
                  <input type="password" autoComplete="new-password" value={importForm.password} onChange={(e) => setImportForm((f) => ({ ...f, password: e.target.value }))} className={inputCls} />
                </div>
              </div>
            )}
          </div>
          <div className="px-5 py-4 shrink-0 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-[var(--border)]">
            <button onClick={() => setShowImport(false)} className="text-sm px-4 py-2.5 rounded-lg border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">
              Cancel
            </button>
            <button onClick={() => void importTunnel()} disabled={busy === "import"} className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-2.5 rounded-lg disabled:opacity-50 transition-colors">
              {busy === "import" ? "Importing…" : "Import"}
            </button>
          </div>
        </ModalWide>
      )}

      {/* ── Edit tunnel modal ─────────────────────────────────────────────────── */}
      {editProfile && (
        <ModalWide onClose={() => setEditProfile(null)}>
          <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0">
            <h3 className="text-base font-semibold">Edit tunnel</h3>
            <button onClick={() => setEditProfile(null)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="px-5 overflow-y-auto flex-1 space-y-3 pb-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider block mb-1">Provider</label>
                <div className="relative">
                  <select value={editForm.provider} onChange={(e) => setEditForm((f) => ({ ...f, provider: e.target.value }))} className={selectBase}>
                    {providersFor(editProfile.protocol).length === 0 && <option value="">no tunnel-ready provider</option>}
                    {providersFor(editProfile.protocol).map((p) => <option key={p.id} value={p.label}>{p.label}</option>)}
                    {editForm.provider && !providersFor(editProfile.protocol).find((p) => p.label === editForm.provider) && (
                      <option value={editForm.provider}>{editForm.provider}</option>
                    )}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)]" />
                </div>
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider block mb-1">Tunnel name</label>
                <input value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} className={inputCls} />
              </div>
            </div>

            {editProfile.protocol === "openvpn" && (
              <div className="rounded-xl border border-[var(--border)] p-3 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">OpenVPN</p>
                <p className="text-xs font-mono text-[var(--foreground-muted)] break-all">{(editProfile.remotes ?? []).join(", ")}</p>
                {editProfile.needs_auth && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-[var(--foreground-muted)] block mb-1">Username (blank keeps current)</label>
                      <input autoComplete="off" value={editForm.username} onChange={(e) => setEditForm((f) => ({ ...f, username: e.target.value }))} className={inputCls} />
                    </div>
                    <div>
                      <label className="text-xs text-[var(--foreground-muted)] block mb-1">Password (blank keeps current)</label>
                      <input type="password" autoComplete="new-password" value={editForm.password} onChange={(e) => setEditForm((f) => ({ ...f, password: e.target.value }))} className={inputCls} />
                    </div>
                  </div>
                )}
              </div>
            )}

            {editProfile.protocol === "wireguard" && (<>
            {/* Interface section */}
            <div className="rounded-xl border border-[var(--border)] p-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">Interface</p>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">Public key</label>
                <input readOnly value={editProfile.public_key ?? ""} className="w-full bg-white/5 border border-[var(--border)] rounded px-2.5 py-2 text-xs font-mono text-[var(--foreground-muted)] cursor-default focus:outline-none" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">Addresses</label>
                  <input value={editForm.addresses} onChange={(e) => setEditForm((f) => ({ ...f, addresses: e.target.value }))} placeholder="address/prefix" className={inputMonoCls} />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">Listen port</label>
                  <input type="number" value={editForm.listenPort} onChange={(e) => setEditForm((f) => ({ ...f, listenPort: e.target.value }))} placeholder="51820" className={inputMonoCls} />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">DNS</label>
                  <input value={editForm.dns} onChange={(e) => setEditForm((f) => ({ ...f, dns: e.target.value }))} placeholder="dns server" className={inputMonoCls} />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">MTU</label>
                  <input type="number" value={editForm.mtu} onChange={(e) => setEditForm((f) => ({ ...f, mtu: e.target.value }))} placeholder="1420" className={inputMonoCls} />
                </div>
              </div>
            </div>

            {/* Peer section */}
            <div className="rounded-xl border border-[var(--border)] p-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">Peer</p>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">Public key</label>
                <input value={editForm.peerPublicKey} onChange={(e) => setEditForm((f) => ({ ...f, peerPublicKey: e.target.value }))} className={inputMonoCls} />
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
                  <input type="password" value={editForm.psk} onChange={(e) => setEditForm((f) => ({ ...f, psk: e.target.value }))} placeholder="••••••••" className={inputMonoCls} />
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">Endpoint</label>
                  <input value={editForm.peerEndpoint} onChange={(e) => setEditForm((f) => ({ ...f, peerEndpoint: e.target.value }))} placeholder="host:port" className={inputMonoCls} />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] block mb-1">Persistent keepalive</label>
                  <input type="number" value={editForm.keepalive} onChange={(e) => setEditForm((f) => ({ ...f, keepalive: e.target.value }))} placeholder="25" className={inputMonoCls} />
                </div>
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">Allowed IPs</label>
                <input value={editForm.allowedIPs} onChange={(e) => setEditForm((f) => ({ ...f, allowedIPs: e.target.value }))} placeholder="comma-separated CIDRs" className={inputMonoCls} />
              </div>
            </div>

            </>)}

            <details className="pb-1">
              <summary className="text-xs text-[var(--foreground-muted)] cursor-pointer hover:text-[var(--foreground)]">Replace full config</summary>
              <div className="mt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">{editProfile.protocol === "openvpn" ? "OpenVPN profile (.ovpn)" : "WireGuard config (.conf)"}</label>
                  <label className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer transition-colors shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    {editUploading ? "reading…" : "upload new file"}
                    <input type="file" accept=".conf,.ovpn,.txt,text/plain" className="hidden" onChange={(e) => void handleEditFile(e.target.files?.[0])} />
                  </label>
                </div>
                <textarea
                  value={editForm.config}
                  onChange={(e) => setEditForm((f) => ({ ...f, config: e.target.value }))}
                  rows={6}
                  spellCheck={false}
                  placeholder={"Leave empty to keep the current config."}
                  className={inputMonoCls + " resize-none"}
                />
                <p className="text-[11px] text-[var(--foreground-muted)]">If filled, this replaces the current config.</p>
              </div>
            </details>
          </div>
          <div className="px-5 py-4 shrink-0 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-[var(--border)]">
            <button onClick={() => setEditProfile(null)} className="text-sm px-4 py-2.5 rounded-lg border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">
              Cancel
            </button>
            <button onClick={() => void updateProfile()} disabled={busy === "edit"} className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-2.5 rounded-lg disabled:opacity-50 transition-colors">
              {busy === "edit" ? "Saving…" : "Save changes"}
            </button>
          </div>
        </ModalWide>
      )}
    </div>
  );
}