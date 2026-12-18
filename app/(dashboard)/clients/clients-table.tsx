"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Users, Wifi, Monitor, ChevronUp, ChevronDown, ChevronsUpDown,
  MoreVertical, Pencil, Trash2, X, Save, Check, Zap,
  Server, Laptop, Smartphone, Tv, Printer, Router, Box, Container,
  HardDrive, Gamepad2, Speaker, Camera, Globe, Copy,
} from "lucide-react";
import type { RawClient, DeviceType } from "./page";
import { useConfirm, useToast } from "@/components/dashboard/ui-feedback";
import { DropdownItem, DropdownMenu } from "@/components/ui/dropdown-menu";
import { useEscape } from "@/lib/use-escape";

// ── Device type detection ─────────────────────────────────────────────────────

const DEVICE_TYPES: { value: DeviceType; label: string }[] = [
  { value: "vm",      label: "Virtual Machine" },
  { value: "lxc",     label: "LXC Container" },
  { value: "server",  label: "Server" },
  { value: "pc",      label: "Desktop / PC" },
  { value: "laptop",  label: "Laptop" },
  { value: "phone",   label: "Phone / Tablet" },
  { value: "tv",      label: "TV / Streaming" },
  { value: "printer", label: "Printer" },
  { value: "router",  label: "Router / AP" },
  { value: "gateway", label: "Gateway / Modem" },
  { value: "switch",  label: "Network Switch" },
  { value: "nas",     label: "NAS / Storage" },
  { value: "game",    label: "Game Console" },
  { value: "speaker", label: "Smart Speaker" },
  { value: "camera",  label: "Camera / IoT" },
];

// Proxmox VMs use 02:xx (locally administered), LXCs similarly
// Broad heuristics from hostname keywords
function detectType(hostname: string, mac: string): DeviceType {
  const h = hostname.toLowerCase();
  const m = mac.toLowerCase();
  // LXC / VM MAC heuristic: second hex digit odd = locally administered
  const isVirtual = ["02:", "06:", "0a:", "0e:", "12:", "16:", "1a:", "1e:", "22:", "26:"].some((p) => m.startsWith(p));
  if (h.includes("lxc") || h.includes("ct")) return "lxc";
  if (isVirtual && (h.includes("vm") || h.includes("ubuntu") || h.includes("debian") || h.includes("alpine") || h.includes("docker") || h.includes("proxmox"))) return "vm";
  if (isVirtual) return "vm";
  if (h.includes("lxc") || h.includes("-ct")) return "lxc";
  if (h.includes("nas") || h.includes("synology") || h.includes("truenas") || h.includes("storage")) return "nas";
  if (h.includes("print") || h.includes("hp-") || h.includes("canon") || h.includes("epson") || h.includes("brother")) return "printer";
  if (h.includes("tv") || h.includes("roku") || h.includes("firetv") || h.includes("appletv") || h.includes("chromecast") || h.includes("shield")) return "tv";
  if (h.includes("iphone") || h.includes("ipad") || h.includes("android") || h.includes("phone") || h.includes("pixel") || h.includes("samsung") || h.includes("galaxy")) return "phone";
  if (h.includes("macbook") || h.includes("laptop") || h.includes("notebook") || h.includes("thinkpad") || h.includes("xps")) return "laptop";
  if (h.includes("ps4") || h.includes("ps5") || h.includes("xbox") || h.includes("nintendo") || h.includes("switch") && h.includes("game")) return "game";
  if (h.includes("echo") || h.includes("homepod") || h.includes("sonos") || h.includes("speaker")) return "speaker";
  if (h.includes("cam") || h.includes("nvr") || h.includes("wyze") || h.includes("ring") || h.includes("nest")) return "camera";
  if (h.includes("router") || h.includes("ap-") || h.includes("wrt") || h.includes("unifi") || h.includes("ubnt")) return "router";
  if (h.includes("switch") || h.includes("-sw") || h.includes("netgear") || h.includes("tplink")) return "switch";
  if (h.includes("server") || h.includes("plex") || h.includes("home-") || h.includes("-hub") || h.includes("pi") || h.includes("node") || h.includes("citadel") || h.includes("cockpit")) return "server";
  if (h.includes("win") || h.includes("desktop") || h.includes("imac") || h.includes("pc-")) return "pc";
  return "server"; // default
}

function DeviceIcon({ type, className }: { type: DeviceType; className?: string }) {
  const props = { className: className ?? "w-3.5 h-3.5 shrink-0" };
  switch (type) {
    case "vm":      return <Box {...props} />;
    case "lxc":     return <Container {...props} />;
    case "server":  return <Server {...props} />;
    case "pc":      return <Monitor {...props} />;
    case "laptop":  return <Laptop {...props} />;
    case "phone":   return <Smartphone {...props} />;
    case "tv":      return <Tv {...props} />;
    case "printer": return <Printer {...props} />;
    case "router":  return <Router {...props} />;
    case "gateway": return <Globe {...props} />;
    case "switch":  return <HardDrive {...props} />;
    case "nas":     return <HardDrive {...props} />;
    case "game":    return <Gamepad2 {...props} />;
    case "speaker": return <Speaker {...props} />;
    case "camera":  return <Camera {...props} />;
    default:        return <Monitor {...props} />;
  }
}

type SortKey = "hostname" | "ip" | "mac" | "type" | "connection" | "status";
type SortDir = "asc" | "desc";

function sortClients(clients: RawClient[], key: SortKey, dir: SortDir) {
  return [...clients].sort((a, b) => {
    let cmp = 0;
    if (key === "hostname") cmp = a.hostname.localeCompare(b.hostname);
    else if (key === "ip") {
      const toNum = (ip: string) => ip.split(".").map(Number).reduce((acc, n) => acc * 256 + n, 0);
      cmp = toNum(a.ip) - toNum(b.ip);
    } else if (key === "mac") cmp = a.mac.localeCompare(b.mac);
    else if (key === "type") cmp = Number(a.isStatic) - Number(b.isStatic);
    else if (key === "connection") cmp = Number(a.wifi) - Number(b.wifi);
    else if (key === "status") cmp = Number(a.online) - Number(b.online);
    return dir === "asc" ? cmp : -cmp;
  });
}

function SortIcon({ col, sortKey, sortDir }: { col: SortKey; sortKey: SortKey; sortDir: SortDir }) {
  if (col !== sortKey) return <ChevronsUpDown className="w-3 h-3 ml-1 opacity-30" />;
  return sortDir === "asc"
    ? <ChevronUp className="w-3 h-3 ml-1 text-indigo-400" />
    : <ChevronDown className="w-3 h-3 ml-1 text-indigo-400" />;
}

// ── Edit Modal ────────────────────────────────────────────────────────────────
function EditModal({
  client,
  onClose,
  onSaved,
}: {
  client: RawClient;
  onClose: () => void;
  onSaved: (name: string, ip: string, isStatic: boolean, deviceType: DeviceType) => void;
}) {
  const [name, setName] = useState(client.hostname);
  const [ip, setIp] = useState(client.ip);
  const [makeStatic, setMakeStatic] = useState(client.isStatic);
  const [deviceType, setDeviceType] = useState<DeviceType>(
    client.deviceType ?? detectType(client.hostname, client.mac)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSave() {
    setSaving(true);
    setError("");
    try {
      if (makeStatic) {
        // Create or update UCI static entry
        const res = await fetch("/api/router/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "client_save",
            params: { configId: client.configId, name, ip, mac: client.mac },
          }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error ?? "Save failed");
      } else if (client.isStatic && client.configId) {
        // Was static, now removing reservation
        const res = await fetch("/api/router/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "client_delete",
            params: { configId: client.configId },
          }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error ?? "Remove failed");
      }
      // Always persist display overrides (hostname + deviceType) to router UCI
      const ovRes = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "client_override_save",
          params: { mac: client.mac, hostname: name, deviceType },
        }),
      });
      const ovData = await ovRes.json();
      if (!ovData.ok) throw new Error(ovData.error ?? "Failed to save display name");
      onSaved(name, ip, makeStatic, deviceType);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-6 mx-4">
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-base font-semibold">Edit Client</h2>
            <p className="text-xs text-[var(--foreground-muted)] mt-0.5">{client.mac}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Fields */}
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--foreground-muted)] mb-1.5 uppercase tracking-wider">
              Hostname
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] text-sm focus:outline-none focus:border-indigo-500 transition-colors font-mono"
              placeholder="hostname"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--foreground-muted)] mb-1.5 uppercase tracking-wider">
              Device Type
            </label>
            <div className="relative">
              <div className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--foreground-muted)] pointer-events-none">
                <DeviceIcon type={deviceType} className="w-4 h-4" />
              </div>
              <select
                value={deviceType}
                onChange={(e) => setDeviceType(e.target.value as DeviceType)}
                className="w-full pl-9 pr-8 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] text-sm focus:outline-none focus:border-indigo-500 transition-colors appearance-none cursor-pointer"
              >
                {DEVICE_TYPES.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--foreground-muted)] pointer-events-none" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--foreground-muted)] mb-1.5 uppercase tracking-wider">
              IP Address
            </label>
            <input
              type="text"
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] text-sm focus:outline-none focus:border-indigo-500 transition-colors font-mono"
              placeholder="192.168.2.x"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--foreground-muted)] mb-1.5 uppercase tracking-wider">
              MAC Address
            </label>
            <div className="px-3 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground-muted)] text-sm font-mono">
              {client.mac}
            </div>
          </div>

          {/* Static reservation toggle */}
          <button
            type="button"
            onClick={() => setMakeStatic((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg border transition-colors"
            style={{
              borderColor: makeStatic ? "rgb(99 102 241 / 0.4)" : "var(--border)",
              background: makeStatic ? "rgb(99 102 241 / 0.08)" : "transparent",
            }}
          >
            <div className="flex items-center gap-2.5">
              <div
                className="w-4 h-4 rounded flex items-center justify-center transition-colors shrink-0"
                style={{
                  background: makeStatic ? "#6366f1" : "transparent",
                  border: makeStatic ? "1px solid #6366f1" : "1px solid var(--muted)",
                }}
              >
                {makeStatic && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
              </div>
              <span className="text-sm" style={{ color: makeStatic ? "var(--foreground)" : "var(--foreground-muted)" }}>
                Static DHCP reservation
              </span>
            </div>
            <span className="text-xs" style={{ color: makeStatic ? "#6366f1" : "var(--foreground-muted)" }}>
              {makeStatic ? "Reserved" : "Dynamic"}
            </span>
          </button>

          {error && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="flex gap-2 mt-6">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2 rounded-lg border border-[var(--border)] text-sm text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/5 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !name.trim()}
            className="flex-1 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Row Menu ──────────────────────────────────────────────────────────────────
function RowMenu({ client, onEdit, onDelete }: {
  client: RawClient;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [wolState, setWolState] = useState<"idle" | "sent">("idle");

  async function handleWake() {
    setOpen(false);
    await fetch("/api/router/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "wol_send", params: { mac: client.mac } }),
    });
    setWolState("sent");
    setTimeout(() => setWolState("idle"), 2000);
  }

  return (
    <div className="relative inline-flex">
      {wolState === "sent" && (
        <span className="absolute -top-5 right-0 text-xs text-green-400 whitespace-nowrap pointer-events-none">Sent!</span>
      )}
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        align="right"
        minWidth={176}
        trigger={
          <button
            type="button"
            aria-label={`Actions for ${client.hostname}`}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="p-1.5 rounded-md text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/10 transition-colors"
          >
            {wolState === "sent"
              ? <Zap className="w-4 h-4 text-green-400" />
              : <MoreVertical className="w-4 h-4" />}
          </button>
        }
      >
        <DropdownItem onClick={() => { setOpen(false); onEdit(); }}>
          <Pencil className="w-3.5 h-3.5 text-indigo-400" />
          Edit
        </DropdownItem>
        {!client.online && (
          <DropdownItem tone="warning" onClick={handleWake}>
            <Zap className="w-3.5 h-3.5" />
            Wake on LAN
          </DropdownItem>
        )}
        {client.isStatic && (
          <DropdownItem tone="danger" onClick={() => { setOpen(false); onDelete(); }}>
            <Trash2 className="w-3.5 h-3.5" />
            Remove reservation
          </DropdownItem>
        )}
      </DropdownMenu>
    </div>
  );
}

// ── UniFi-Style Slide-Over Client Inspector ───────────────────────────────────
function ClientInspector({
  client,
  onClose,
  onEdit,
  onDelete,
  onWake,
  onCopy,
}: {
  client: RawClient;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onWake: () => void;
  onCopy: (label: string, val: string) => void;
}) {
  useEscape(true, onClose);
  const type = client.deviceType ?? detectType(client.hostname, client.mac);
  const typeLabel = DEVICE_TYPES.find((t) => t.value === type)?.label ?? "Device";

  return (
    <div
      className="fixed inset-0 z-[65] flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Inspect ${client.hostname}`}
        className="w-full max-w-[92vw] sm:max-w-sm h-full bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl flex flex-col pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-5 border-b border-[var(--border)]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
                client.online
                  ? "bg-blue-500/15 border-blue-500/30 text-blue-400"
                  : "bg-[var(--nav-hover)] border-[var(--border)] text-[var(--foreground-muted)]"
              }`}
            >
              <DeviceIcon type={type} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold truncate">{client.hostname}</h3>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="inline-flex items-center gap-1.5 text-xs">
                  <span className={`w-1.5 h-1.5 rounded-full ${client.online ? "bg-emerald-400" : "bg-zinc-500"}`} />
                  <span className={client.online ? "text-emerald-400" : "text-[var(--foreground-muted)]"}>
                    {client.online ? "Online" : "Offline"}
                  </span>
                </span>
                <span className="text-xs text-[var(--foreground-muted)]">· {typeLabel}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1.5 rounded-lg text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)]/60 divide-y divide-[var(--border)] text-xs">
            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-[var(--foreground-muted)]">IP Address</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-indigo-300">{client.ip || "—"}</span>
                {client.ip && (
                  <button
                    type="button"
                    onClick={() => onCopy("IP", client.ip)}
                    aria-label="Copy IP"
                    className="p-1 rounded hover:bg-[var(--nav-hover)] text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-[var(--foreground-muted)]">MAC Address</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[var(--foreground)]">{client.mac}</span>
                <button
                  type="button"
                  onClick={() => onCopy("MAC", client.mac)}
                  aria-label="Copy MAC"
                  className="p-1 rounded hover:bg-[var(--nav-hover)] text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
                >
                  <Copy className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-[var(--foreground-muted)]">Connection</span>
              <Badge variant={client.wifi ? "accent" : "muted"}>
                {client.wifi ? "WiFi" : "Ethernet"}
              </Badge>
            </div>

            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-[var(--foreground-muted)]">DHCP Lease</span>
              <Badge variant={client.isStatic ? "accent" : "muted"}>
                {client.isStatic ? "Static Reserved" : "Dynamic"}
              </Badge>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-[var(--foreground-muted)]">
              Actions
            </p>
            <button
              type="button"
              onClick={() => { onClose(); onEdit(); }}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-medium transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit Device & Reservation
            </button>
            {!client.online && (
              <button
                type="button"
                onClick={onWake}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-medium transition-colors"
              >
                <Zap className="w-3.5 h-3.5" />
                Send Wake-on-LAN Packet
              </button>
            )}
            {client.isStatic && (
              <button
                type="button"
                onClick={() => { onClose(); onDelete(); }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-medium transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Static Reservation
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

// ── Main Table ────────────────────────────────────────────────────────────────
const POLL_INTERVAL = 30_000;

export function ClientsTable({ clients: initial }: { clients: RawClient[] }) {
  const router = useRouter();
  const askConfirm = useConfirm();
  const toast = useToast();
  const [clients, setClients] = useState(initial);
  const [sortKey, setSortKey] = useState<SortKey>("status");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [editing, setEditing] = useState<RawClient | null>(null);
  const [inspecting, setInspecting] = useState<RawClient | null>(null);
  const [hideOffline, setHideOffline] = useState(true);

  // Sync local state when server re-fetches (after refresh)
  useEffect(() => { setClients(initial); }, [initial]);

  // Auto-poll — re-runs server component to get fresh online status + overrides
  useEffect(() => {
    const id = setInterval(() => router.refresh(), POLL_INTERVAL);
    return () => clearInterval(id);
  }, [router]);

  const online = clients.filter((c) => c.online).length;

  function handleSort(key: SortKey) {
    if (key === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir("desc"); }
  }

  async function handleDelete(client: RawClient) {
    if (!client.configId) return;
    if (!(await askConfirm({
      title: `Remove static reservation?`,
      description: `Remove DHCP reservation for ${client.hostname}.`,
      confirmLabel: "Remove",
      danger: true,
    }))) return;
    const res = await fetch("/api/router/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "client_delete", params: { configId: client.configId } }),
    });
    if ((await res.json()).ok) {
      setClients((cs) => cs.map((c) =>
        c.mac === client.mac ? { ...c, isStatic: false, configId: undefined } : c
      ));
      toast.success(`Removed reservation for ${client.hostname}`);
    } else {
      toast.error("Failed to remove reservation");
    }
  }

  function handleSaved(editedClient: RawClient, newName: string, newIp: string, isStatic: boolean, dt: DeviceType) {
    setClients((cs) => cs.map((c) =>
      c.mac === editedClient.mac
        ? { ...c, hostname: newName, ip: newIp, isStatic, deviceType: dt, configId: isStatic ? c.configId : undefined }
        : c
    ));
    setEditing(null);
    // Re-fetch from server so UCI overrides are confirmed reflected
    router.refresh();
  }

  const offline = clients.filter((c) => !c.online).length;
  const filtered = hideOffline ? clients.filter((c) => c.online) : clients;
  const sorted = sortClients(filtered, sortKey, sortDir);

  const cols: { key: SortKey; label: string; hide?: string }[] = [
    { key: "hostname", label: "Hostname" },
    { key: "ip", label: "IP Address", hide: "hidden sm:table-cell" },
    { key: "mac", label: "MAC Address", hide: "hidden md:table-cell" },
    { key: "type", label: "Reservation", hide: "hidden sm:table-cell" },
    { key: "connection", label: "Connection", hide: "hidden sm:table-cell" },
    { key: "status", label: "Status" },
  ];

  return (
    <>
      <div className="space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div>
            <h1 className="text-2xl font-semibold">Clients</h1>
            <p className="text-sm text-[var(--foreground-muted)] mt-0.5">Static reservations and active leases</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="success"><Users className="w-3 h-3 mr-1" />{online} online</Badge>
            <Badge variant="muted">{sorted.length} {hideOffline ? "shown" : "total"}</Badge>
            {offline > 0 && (
              <button
                onClick={() => setHideOffline((v) => !v)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                  hideOffline
                    ? "bg-indigo-600/20 border-indigo-500/40 text-indigo-300 hover:bg-indigo-600/30"
                    : "bg-transparent border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:border-[var(--foreground-muted)]"
                }`}
              >
                <Wifi className="w-3 h-3" />
                {hideOffline ? "Show all" : `Hide offline (${offline})`}
              </button>
            )}
          </div>
        </div>

        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  {cols.map(({ key, label, hide }) => (
                    <th
                      key={key}
                      onClick={() => handleSort(key)}
                      className={`text-left pb-3 pr-6 cursor-pointer select-none ${hide ?? ""}`}
                    >
                      <div className="flex items-center text-xs font-medium text-[var(--foreground-muted)] uppercase tracking-wider hover:text-[var(--foreground)] transition-colors">
                        {label}
                        <SortIcon col={key} sortKey={sortKey} sortDir={sortDir} />
                      </div>
                    </th>
                  ))}
                  <th className="pb-3 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {sorted.map((c) => (
                  <tr
                    key={c.mac}
                    onClick={() => setInspecting(c)}
                    className="hover:bg-white/[0.03] transition-colors group cursor-pointer"
                  >
                    <td className="py-3 pr-6">
                      <div className="flex items-center gap-2">
                        <span className={c.online ? "text-indigo-400" : "text-[var(--foreground-muted)]"}>
                          <DeviceIcon type={c.deviceType ?? detectType(c.hostname, c.mac)} />
                        </span>
                        <span className="font-medium">{c.hostname}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-6 font-mono text-indigo-300 hidden sm:table-cell">{c.ip || "—"}</td>
                    <td className="py-3 pr-6 font-mono text-xs text-[var(--foreground-muted)] hidden md:table-cell">{c.mac}</td>
                    <td className="py-3 pr-6 hidden sm:table-cell">
                      <Badge variant={c.isStatic ? "accent" : "muted"}>
                        {c.isStatic ? "Reserved" : "Dynamic"}
                      </Badge>
                    </td>
                    <td className="py-3 pr-6 hidden sm:table-cell">
                      <Badge variant={c.wifi ? "accent" : "muted"}>
                        {c.wifi ? "WiFi" : "Ethernet"}
                      </Badge>
                    </td>
                    <td className="py-3 pr-6">
                      <div className="flex items-center gap-1.5">
                        <span className={"w-1.5 h-1.5 rounded-full " + (c.online ? "bg-green-400" : "bg-zinc-600")} />
                        <span className={"text-xs " + (c.online ? "text-green-400" : "text-[var(--foreground-muted)]")}>
                          {c.online ? "Online" : "Offline"}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 pl-2" onClick={(e) => e.stopPropagation()}>
                      <RowMenu
                        client={c}
                        onEdit={() => setEditing(c)}
                        onDelete={() => handleDelete(c)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {inspecting && (
        <ClientInspector
          client={clients.find((x) => x.mac === inspecting.mac) ?? inspecting}
          onClose={() => setInspecting(null)}
          onEdit={() => setEditing(inspecting)}
          onDelete={() => handleDelete(inspecting)}
          onWake={async () => {
            await fetch("/api/router/action", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "wol_send", params: { mac: inspecting.mac } }),
            });
            toast.success(`Wake-on-LAN sent to ${inspecting.hostname}`);
          }}
          onCopy={(label, val) => {
            void navigator.clipboard?.writeText(val);
            toast.info(`Copied ${label}: ${val}`);
          }}
        />
      )}

      {editing && (
        <EditModal
          client={editing}
          onClose={() => setEditing(null)}
          onSaved={(newName, newIp, isStatic, dt) => handleSaved(editing, newName, newIp, isStatic, dt)}
        />
      )}
    </>
  );
}
