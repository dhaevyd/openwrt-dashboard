"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCw, Ban, RefreshCw, Loader2, Power, Ticket, Copy, Trash2, Plus, Zap } from "lucide-react";
import { useConfirm, useToast } from "@/components/dashboard/ui-feedback";
import { usePasswordPrompt } from "@/components/dashboard/password-prompt";
import type { UnifiVoucher } from "@/lib/unifi";

async function callUnifi(action: string, params: Record<string, unknown>, dashboardPassword?: string) {
  const res = await fetch("/api/unifi/action", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(dashboardPassword ? { "x-dashboard-password": dashboardPassword } : {}),
    },
    body: JSON.stringify({ action, params }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export function UnifiDeviceActions({ id, label, requireAuth = true }: { id: string; label: string; requireAuth?: boolean }) {
  const router = useRouter();
  const askConfirm = useConfirm();
  const askPassword = usePasswordPrompt();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function restart() {
    if (!(await askConfirm({
      title: `Restart "${label}"?`,
      description: "The UniFi device will reboot and drop connected clients briefly.",
      confirmLabel: "Restart",
      danger: true,
    }))) return;
    const pw = requireAuth
      ? await askPassword({ title: `Restart "${label}"`, confirmLabel: "Restart" })
      : null;
    if (requireAuth && !pw) return;

    setBusy(true);
    try {
      await callUnifi("device_restart", { id }, pw ?? undefined);
      toast.success(`Restart command sent to ${label}`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void restart()}
      disabled={busy}
      title="Restart device"
      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border)] text-xs text-[var(--foreground-muted)] hover:text-amber-300 hover:border-amber-500/40 transition-colors disabled:opacity-40"
    >
      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCw className="w-3 h-3" />}
      <span className="hidden sm:inline">Restart</span>
    </button>
  );
}

export function UnifiClientActions({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const askConfirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function reconnect() {
    setBusy("reconnect");
    try {
      await callUnifi("client_reconnect", { id });
      toast.success(`Reconnect sent to ${label}`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function block() {
    if (!(await askConfirm({
      title: `Block "${label}"?`,
      description: "This client will be disconnected and blocked from the UniFi network.",
      confirmLabel: "Block",
      danger: true,
    }))) return;
    setBusy("block");
    try {
      await callUnifi("client_block", { id });
      toast.success(`Blocked ${label}`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={() => void reconnect()}
        disabled={Boolean(busy)}
        title="Reconnect client"
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border)] text-xs text-[var(--foreground-muted)] hover:text-blue-300 hover:border-blue-500/40 transition-colors disabled:opacity-40"
      >
        {busy === "reconnect" ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
        <span className="hidden sm:inline">Reconnect</span>
      </button>
      <button
        type="button"
        onClick={() => void block()}
        disabled={Boolean(busy)}
        title="Block client"
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border)] text-xs text-[var(--foreground-muted)] hover:text-red-400 hover:border-red-500/40 transition-colors disabled:opacity-40"
      >
        {busy === "block" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Ban className="w-3 h-3" />}
        <span className="hidden sm:inline">Block</span>
      </button>
    </div>
  );
}

export function UnifiToggleControl({
  id,
  label,
  enabled,
  kind,
}: {
  id: string;
  label: string;
  enabled: boolean;
  kind: "wifi" | "network" | "firewall_policy" | "traffic_route";
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(enabled);

  async function toggle() {
    const next = !state;
    setBusy(true);
    try {
      const actionMap = {
        wifi: "wifi_toggle",
        network: "network_toggle",
        firewall_policy: "firewall_policy_toggle",
        traffic_route: "traffic_route_toggle",
      } as const;
      await callUnifi(actionMap[kind], { id, enabled: next });
      setState(next);
      toast.success(`${label} ${next ? "enabled" : "disabled"}`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors disabled:opacity-40 ${
        state
          ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-red-500/15 hover:border-red-500/30 hover:text-red-300"
          : "bg-[var(--nav-hover)] border-[var(--border)] text-[var(--foreground-muted)] hover:border-emerald-500/30 hover:text-emerald-300"
      }`}
    >
      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Power className="w-3 h-3" />}
      {state ? "Enabled" : "Disabled"}
    </button>
  );
}

export function UnifiPortCycleBtn({
  deviceId,
  deviceName,
  portIdx,
  speedMbps,
  poePower,
}: {
  deviceId: string;
  deviceName: string;
  portIdx: number;
  speedMbps?: number;
  poePower?: number;
}) {
  const askConfirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function cycle() {
    if (!(await askConfirm({
      title: `Power-cycle PoE Port ${portIdx}?`,
      description: `Briefly cuts PoE power on ${deviceName} port ${portIdx} to reboot the connected device.`,
      confirmLabel: "Power Cycle",
      danger: true,
    }))) return;
    setBusy(true);
    try {
      await callUnifi("port_cycle", { id: deviceId, portIdx });
      toast.success(`PoE power-cycled ${deviceName} port ${portIdx}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void cycle()}
      disabled={busy}
      title={`PoE Power Cycle Port ${portIdx}`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[11px] font-mono text-[var(--foreground-muted)] hover:text-amber-300 hover:border-amber-500/40 transition-colors disabled:opacity-40"
    >
      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3 text-amber-400" />}
      <span>P{portIdx}</span>
      {speedMbps ? <span className="opacity-60">{speedMbps >= 1000 ? `${speedMbps / 1000}G` : `${speedMbps}M`}</span> : null}
      {poePower ? <span className="text-amber-400/80">{poePower.toFixed(1)}W</span> : null}
    </button>
  );
}

const DURATIONS = [
  { label: "1 hour", mins: 60 },
  { label: "4 hours", mins: 240 },
  { label: "24 hours", mins: 1440 },
  { label: "7 days", mins: 10080 },
];

export function UnifiVouchersPanel({ initialVouchers, error }: { initialVouchers: UnifiVoucher[]; error?: string }) {
  const router = useRouter();
  const askConfirm = useConfirm();
  const toast = useToast();
  const [name, setName] = useState("");
  const [mins, setMins] = useState(240);
  const [busy, setBusy] = useState<string | null>(null);

  async function createVoucher() {
    setBusy("create");
    try {
      await callUnifi("voucher_create", { name: name.trim() || "Guest", timeLimitMinutes: mins });
      setName("");
      toast.success("Guest WiFi voucher created");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function deleteVoucher(v: UnifiVoucher) {
    if (!(await askConfirm({
      title: `Revoke voucher ${v.code || v.id}?`,
      description: "Guests using this code will no longer be able to authorize.",
      confirmLabel: "Revoke",
      danger: true,
    }))) return;
    setBusy(v.id);
    try {
      await callUnifi("voucher_delete", { id: v.id });
      toast.success("Voucher revoked");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Guest label (e.g. Living Room)"
          className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs focus:outline-none focus:border-blue-500"
        />
        <select
          value={mins}
          onChange={(e) => setMins(Number(e.target.value))}
          className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs focus:outline-none focus:border-blue-500"
        >
          {DURATIONS.map((d) => (
            <option key={d.mins} value={d.mins}>{d.label}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void createVoucher()}
          disabled={busy === "create"}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-600 text-white text-xs font-medium disabled:opacity-50 transition-colors"
        >
          {busy === "create" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          Generate Voucher
        </button>
      </div>

      {error ? (
        <p className="text-xs text-red-400">{error}</p>
      ) : initialVouchers.length === 0 ? (
        <p className="text-xs text-[var(--foreground-muted)]">No active guest vouchers. Enable a Hotspot portal on a UniFi Guest SSID to use vouchers.</p>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {initialVouchers.map((v) => (
            <div key={v.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Ticket className="w-4 h-4 text-indigo-400 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold tracking-wider">{v.code || v.id}</span>
                    {v.expired && <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400">expired</span>}
                  </div>
                  <p className="text-xs text-[var(--foreground-muted)] truncate">
                    {[v.name || "Guest", v.timeLimitMinutes ? `${Math.round(v.timeLimitMinutes / 60)}h` : null, v.authorizedGuestCount != null ? `${v.authorizedGuestCount} used` : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {v.code && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(v.code!);
                      toast.info(`Copied voucher ${v.code}`);
                    }}
                    title="Copy code"
                    className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void deleteVoucher(v)}
                  disabled={busy === v.id}
                  title="Revoke voucher"
                  className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--foreground-muted)] hover:text-red-400 hover:border-red-500/40 disabled:opacity-40"
                >
                  {busy === v.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
