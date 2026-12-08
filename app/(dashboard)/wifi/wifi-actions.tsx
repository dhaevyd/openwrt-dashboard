"use client";
import { useState } from "react";
import { WifiOff, Wifi, RotateCcw, Search, Pencil, X, Lock, Unlock } from "lucide-react";

type ScanResult = {
  ssid: string;
  bssid: string;
  signal: number;
  quality: number;
  channel: number;
  encryption: { enabled: boolean; auth?: string };
};

export function WifiActions({
  device,
  active,
  ssid: initSsid = "",
  channel: initChannel = 0,
}: {
  device: string;
  active: boolean;
  ssid?: string;
  channel?: number;
}) {
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<ScanResult[] | null>(null);
  const [showScan, setShowScan] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editSsid, setEditSsid] = useState(initSsid);
  const [editKey, setEditKey] = useState("");
  const [editChannel, setEditChannel] = useState(String(initChannel || "auto"));

  const call = async (action: string) => {
    setLoading(true);
    await fetch("/api/router/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, params: { device } }),
    });
    setLoading(false);
    window.location.reload();
  };

  const handleScan = async () => {
    setScanning(true);
    setScanResults(null);
    setShowScan(true);
    try {
      const res = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "wifi_scan", params: { device } }),
      });
      const data = await res.json();
      setScanResults(data.result?.results ?? []);
    } catch {
      setScanResults([]);
    } finally {
      setScanning(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "wifi_config_save",
          params: {
            device,
            ssid: editSsid,
            key: editKey || undefined,
            channel: editChannel === "auto" ? undefined : Number(editChannel),
          },
        }),
      });
      setShowEdit(false);
      window.location.reload();
    } finally {
      setSaving(false);
    }
  };

  const openEdit = () => {
    setEditSsid(initSsid);
    setEditKey("");
    setEditChannel(String(initChannel || "auto"));
    setShowEdit(true);
  };

  return (
    <>
      <div className="flex items-center gap-1">
        <button
          onClick={openEdit}
          title="Edit WiFi settings"
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-blue-400 hover:bg-blue-500/10 transition-colors"
        >
          <Pencil className="w-3 h-3" /> Edit
        </button>
        <button
          onClick={handleScan}
          disabled={scanning}
          title="Scan for nearby networks"
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-purple-400 hover:bg-purple-500/10 transition-colors disabled:opacity-50"
        >
          <Search className="w-3 h-3" /> Scan
        </button>
        <button
          onClick={() => call("wifi_reconf")}
          disabled={loading}
          title="Reconfigure"
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-indigo-400 hover:bg-indigo-500/10 transition-colors disabled:opacity-50"
        >
          <RotateCcw className="w-3 h-3" /> Reconf
        </button>
        {active ? (
          <button
            onClick={() => call("wifi_down")}
            disabled={loading}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
          >
            <WifiOff className="w-3 h-3" /> Disable
          </button>
        ) : (
          <button
            onClick={() => call("wifi_up")}
            disabled={loading}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs text-green-400 hover:bg-green-500/10 transition-colors disabled:opacity-50"
          >
            <Wifi className="w-3 h-3" /> Enable
          </button>
        )}
      </div>

      {/* Scan Modal */}
      {showScan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onClick={() => setShowScan(false)}
        >
          <div
            className="bg-[var(--surface)] border border-[var(--border)] rounded-lg w-full max-w-lg mx-4 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold">Nearby Networks · {device}</h3>
              <button
                onClick={() => setShowScan(false)}
                className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {scanning ? (
              <p className="text-xs text-[var(--foreground-muted)] py-6 text-center">Scanning…</p>
            ) : scanResults && scanResults.length === 0 ? (
              <p className="text-xs text-[var(--foreground-muted)] py-6 text-center">No networks found.</p>
            ) : (
              <div className="overflow-y-auto max-h-72 divide-y divide-[var(--border)]">
                {(scanResults ?? []).map((n, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between py-2 text-xs hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {n.encryption?.enabled ? (
                        <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                      ) : (
                        <Unlock className="w-3 h-3 text-green-400 shrink-0" />
                      )}
                      <span className="font-medium truncate">{n.ssid || "(hidden)"}</span>
                      <span className="text-[var(--foreground-muted)] font-mono shrink-0 hidden sm:inline">
                        {n.bssid}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 ml-2 text-[var(--foreground-muted)]">
                      <span>ch {n.channel}</span>
                      <span>{n.signal} dBm</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEdit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onClick={() => setShowEdit(false)}
        >
          <div
            className="bg-[var(--surface)] border border-[var(--border)] rounded-lg w-full max-w-sm mx-4 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold">Edit WiFi · {device}</h3>
              <button
                onClick={() => setShowEdit(false)}
                className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">SSID</label>
                <input
                  value={editSsid}
                  onChange={(e) => setEditSsid(e.target.value)}
                  className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2 py-1.5 text-xs focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">
                  Password (leave blank to keep current)
                </label>
                <input
                  type="password"
                  value={editKey}
                  onChange={(e) => setEditKey(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2 py-1.5 text-xs focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] block mb-1">
                  Channel (number or &ldquo;auto&rdquo;)
                </label>
                <input
                  value={editChannel}
                  onChange={(e) => setEditChannel(e.target.value)}
                  className="w-full bg-[var(--background)] border border-[var(--border)] rounded px-2 py-1.5 text-xs focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setShowEdit(false)}
                className="px-3 py-1.5 text-xs rounded border border-[var(--border)] hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !editSsid.trim()}
                className="px-3 py-1.5 text-xs rounded bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white"
              >
                {saving ? "Saving…" : "Save & Apply"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
