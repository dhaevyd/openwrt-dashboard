"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Smartphone,
  Sparkles,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  ShieldCheck,
  Clock,
  Orbit,
} from "lucide-react";

interface PairedDevice {
  id: string;
  name: string;
  model: string;
  osVersion: string;
  username: string;
  pairedAt: string;
  lastSeenAt: string;
}

interface ActivePairing {
  challengeId: string;
  code: string;
  serverUrl: string;
  expiresAt: string;
  glyph: {
    version: number;
    svg: string;
  };
}

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const diff = Math.max(0, Math.floor((Date.parse(expiresAtIso) - nowMs) / 1000));
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatRelative(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 60) return "just now";
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return new Date(ms).toLocaleDateString();
}

export function MobilePairingPanel({ initialDevices }: { initialDevices: PairedDevice[] }) {
  const [devices, setDevices] = useState<PairedDevice[]>(initialDevices);
  const [serverUrl, setServerUrl] = useState<string>("");
  const [pairing, setPairing] = useState<ActivePairing | null>(null);
  const [claimedNotice, setClaimedNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (typeof window !== "undefined") {
      setServerUrl((prev) => prev || window.location.origin);
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const res = await fetch("/api/mobile/devices", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { devices?: PairedDevice[] };
      if (Array.isArray(data.devices)) setDevices(data.devices);
    } catch {
      /* ignore transient fetch errors */
    }
  }, []);

  // Countdown tick while pairing glyph is open
  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (Date.parse(pairing.expiresAt) <= now) {
        setPairing(null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [pairing]);

  // Poll challenge status so desktop reacts the instant the iPhone scans the D4rkOrbit glyph
  useEffect(() => {
    if (!pairing) return;
    let active = true;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`/api/mobile/pair?id=${encodeURIComponent(pairing.challengeId)}`, {
          cache: "no-store",
        });
        if (!res.ok || !active) return;
        const status = (await res.json()) as { active?: boolean; claimed?: boolean };
        if (status.claimed) {
          setPairing(null);
          setClaimedNotice("iPhone paired successfully via D4rkOrbit!");
          await refreshDevices();
        } else if (!status.active) {
          setPairing(null);
        }
      } catch {
        /* ignore */
      }
    }, 2500);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [pairing, refreshDevices]);

  async function handleGenerate() {
    setError(null);
    setClaimedNotice(null);
    setLoading(true);
    try {
      const res = await fetch("/api/mobile/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serverUrl: serverUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Failed to generate pairing code");
        return;
      }
      setNowMs(Date.now());
      setPairing(data as ActivePairing);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  async function handleRevoke(id: string) {
    setRevokingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/mobile/devices?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error || "Failed to revoke device");
        return;
      }
      setDevices((prev) => prev.filter((d) => d.id !== id));
    } finally {
      setRevokingId(null);
    }
  }

  async function handleCopyCode() {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* D4rkOrbit Pairing Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Pair iPhone App</CardTitle>
            <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400 border border-indigo-500/25">
              D4rkOrbit v1
            </span>
          </div>
          <Orbit className="w-4 h-4 text-indigo-400" />
        </CardHeader>

        <p className="text-xs text-[var(--foreground-muted)] mb-4">
          Generate a single-use <span className="text-[var(--foreground)] font-medium">D4rkOrbit</span> concentric
          orbital pairing glyph and code. Scan it from the D4rknetwork iOS app to authenticate your iPhone with a
          revocable device token.
        </p>

        <div className="space-y-3 mb-4">
          <label className="block space-y-1.5">
            <span className="text-xs text-[var(--foreground-muted)]">
              Reachable Server Address (embedded in glyph)
            </span>
            <input
              type="url"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="http://192.168.1.10:3000"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs font-mono text-[var(--foreground)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </label>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-3.5 py-2 text-xs font-medium text-white transition-colors"
          >
            {pairing ? <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{pairing ? "Regenerate Pairing Glyph" : "Generate Pairing Glyph"}</span>
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            {error}
          </div>
        )}

        {claimedNotice && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{claimedNotice}</span>
          </div>
        )}

        {pairing && (
          <div className="rounded-xl border border-indigo-500/30 bg-[var(--surface-2)] p-4 space-y-4">
            <div className="flex flex-col items-center">
              <div className="relative p-2.5 rounded-2xl bg-gradient-to-br from-indigo-500/25 via-transparent to-cyan-500/20 border border-indigo-500/30 shadow-lg">
                {/* High-contrast D4rkOrbit v1 optical glyph */}
                <div
                  className="w-60 h-60 sm:w-64 sm:h-64 rounded-xl overflow-hidden shadow-inner"
                  dangerouslySetInnerHTML={{ __html: pairing.glyph.svg }}
                />
              </div>

              <div className="mt-3 flex items-center gap-3 text-[11px] text-[var(--foreground-muted)]">
                <span className="inline-flex items-center gap-1 font-mono text-amber-400">
                  <Clock className="w-3 h-3" />
                  Expires in {formatCountdown(pairing.expiresAt, nowMs)}
                </span>
                <span>•</span>
                <span className="font-mono truncate max-w-[200px]">{pairing.serverUrl}</span>
              </div>
            </div>

            {/* Manual fallback code */}
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[var(--foreground-muted)]">
                  Manual Pairing Code
                </div>
                <div className="font-mono text-sm font-semibold tracking-widest text-[var(--foreground)]">
                  {pairing.code}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>

            <p className="text-[11px] text-[var(--foreground-muted)] text-center">
              10 concentric orbital rings • 510-bit CRC-32 authenticated packet • 4-point optical lock
            </p>
          </div>
        )}
      </Card>

      {/* Paired Devices Card */}
      <Card>
        <CardHeader>
          <CardTitle>Paired iOS Devices ({devices.length})</CardTitle>
          <Smartphone className="w-4 h-4 text-[var(--foreground-muted)]" />
        </CardHeader>

        <p className="text-xs text-[var(--foreground-muted)] mb-4">
          Each paired iPhone receives its own signed access token and hashed refresh secret. Revoking a device
          immediately invalidates its refresh session.
        </p>

        {devices.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center">
            <Smartphone className="w-7 h-7 mx-auto text-[var(--foreground-muted)] opacity-60 mb-2" />
            <div className="text-sm font-medium text-[var(--foreground)]">No iOS devices paired yet</div>
            <p className="text-xs text-[var(--foreground-muted)] mt-1">
              Generate a D4rkOrbit glyph on the left and scan it from the D4rknetwork iOS app.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {devices.map((device) => (
              <div
                key={device.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3.5 py-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-[var(--foreground)] truncate">{device.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--nav-hover)] text-[var(--foreground-muted)]">
                      {device.osVersion}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--foreground-muted)] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono">{device.model}</span>
                    <span>•</span>
                    <span>Paired {formatRelative(device.pairedAt)}</span>
                    <span>•</span>
                    <span>Seen {formatRelative(device.lastSeenAt)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleRevoke(device.id)}
                  disabled={revokingId === device.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-50 px-2.5 py-1.5 text-xs font-medium text-red-400 transition-colors shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{revokingId === device.id ? "Revoking..." : "Revoke"}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
