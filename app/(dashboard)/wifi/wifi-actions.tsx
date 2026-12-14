"use client";
import { useEscape } from "@/lib/use-escape";
import { useState } from "react";
import { WifiOff, Wifi, RotateCcw, Search, Pencil, X, Lock, Unlock, Eye, EyeOff } from "lucide-react";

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
  initialKey = "",
}: {
  device: string;
  active: boolean;
  ssid?: string;
  channel?: number;
  initialKey?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<ScanResult[] | null>(null);
  const [showScan, setShowScan] = useState(false);
  useEscape(showScan, () => setShowScan(false));
  const [showEdit, setShowEdit] = useState(false);
  useEscape(showEdit, () => setShowEdit(false));
  const [saving, setSaving] = useState(false);
  const [editSsid, setEditSsid] = useState(initSsid);
  const [editKey, setEditKey] = useState("");
  const [confirmKey, setConfirmKey] = useState("");
  const [changePassword, setChangePassword] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showNewKey, setShowNewKey] = useState(false);
  const [showConfirmKey, setShowConfirmKey] = useState(false);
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
            key: changePassword ? editKey.trim() : undefined,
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
    setConfirmKey("");
    setChangePassword(false);
    setShowKey(false);
    setShowNewKey(false);
    setShowConfirmKey(false);
    setEditChannel(String(initChannel || "auto"));
    setShowEdit(true);
  };

  const keyMismatch = changePassword && confirmKey.length > 0 && editKey !== confirmKey;
  const saveDisabled =
    saving || !editSsid.trim() || (changePassword && (!editKey.trim() || editKey !== confirmKey));

  return (
    <>
      <div className="grid grid-cols-2 gap-1 w-full sm:flex sm:w-auto sm:items-center sm:gap-1">
        <button
          onClick={openEdit}
          title="Edit WiFi settings"
          className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 transition-colors"
        >
          <Pencil className="w-3 h-3" /> Edit
        </button>
        <button
          onClick={handleScan}
          disabled={scanning}
          title="Scan for nearby networks"
          className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-purple-400 bg-purple-500/10 hover:bg-purple-500/20 transition-colors disabled:opacity-50"
        >
          <Search className="w-3 h-3" /> Scan
        </button>
        <button
          onClick={() => call("wifi_reconf")}
          disabled={loading}
          title="Reconfigure"
          className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-indigo-400 bg-indigo-500/10 hover:bg-indigo-500/20 transition-colors disabled:opacity-50"
        >
          <RotateCcw className="w-3 h-3" /> Reconf
        </button>
        {active ? (
          <button
            onClick={() => call("wifi_down")}
            disabled={loading}
            className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-red-400 bg-red-500/10 hover:bg-red-500/20 transition-colors disabled:opacity-50"
          >
            <WifiOff className="w-3 h-3" /> Disable
          </button>
        ) : (
          <button
            onClick={() => call("wifi_up")}
            disabled={loading}
            className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-green-400 bg-green-500/10 hover:bg-green-500/20 transition-colors disabled:opacity-50"
          >
            <Wifi className="w-3 h-3" /> Enable
          </button>
        )}
      </div>

      {/* Scan Modal */}
      {showScan && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setShowScan(false)}
        >
          <div
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl w-full sm:max-w-lg max-h-[92dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] shrink-0">
              <h3 className="text-sm font-semibold">Nearby Networks · {device}</h3>
              <button
                onClick={() => setShowScan(false)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 px-4 py-3">
            {scanning ? (
              <p className="text-xs text-[var(--foreground-muted)] py-6 text-center">Scanning…</p>
            ) : scanResults && scanResults.length === 0 ? (
              <p className="text-xs text-[var(--foreground-muted)] py-6 text-center">No networks found.</p>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {(scanResults ?? []).map((n, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between py-2.5 text-xs hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {n.encryption?.enabled ? (
                        <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                      ) : (
                        <Unlock className="w-3 h-3 text-green-400 shrink-0" />
                      )}
                      <span className="font-medium truncate">{n.ssid || "(hidden)"}</span>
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
        </div>
      )}

      {/* Edit Modal */}
      {showEdit && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setShowEdit(false)}
        >
          <div
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl w-full sm:max-w-sm max-h-[92dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] shrink-0">
              <h3 className="text-sm font-semibold">Edit WiFi · {device}</h3>
              <button
                onClick={() => setShowEdit(false)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 px-4 py-4 space-y-3">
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
                  Current password
                </label>
                <div className="relative">
                  <input
                    type={showKey ? "text" : "password"}
                    value={initialKey}
                    readOnly
                    placeholder="(not set)"
                    className="w-full bg-white/5 border border-[var(--border)] rounded pl-2 pr-8 py-1.5 text-xs cursor-default focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
                    aria-label={showKey ? "Hide password" : "Show password"}
                    title={showKey ? "Hide password" : "Show password"}
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--foreground)] cursor-pointer select-none py-0.5">
                <input
                  type="checkbox"
                  checked={changePassword}
                  onChange={(e) => {
                    setChangePassword(e.target.checked);
                    if (!e.target.checked) {
                      setEditKey("");
                      setConfirmKey("");
                    }
                  }}
                  className="w-3.5 h-3.5 rounded border-[var(--border)] accent-indigo-500"
                />
                Change password
              </label>

              {changePassword && (
                <>
                  <div>
                    <label className="text-xs text-[var(--foreground-muted)] block mb-1">New password</label>
                    <div className="relative">
                      <input
                        type={showNewKey ? "text" : "password"}
                        value={editKey}
                        onChange={(e) => setEditKey(e.target.value)}
                        placeholder="New password"
                        className="w-full bg-[var(--background)] border border-[var(--border)] rounded pl-2 pr-8 py-1.5 text-xs focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewKey((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
                        aria-label={showNewKey ? "Hide password" : "Show password"}
                      >
                        {showNewKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-[var(--foreground-muted)] block mb-1">Confirm new password</label>
                    <div className="relative">
                      <input
                        type={showConfirmKey ? "text" : "password"}
                        value={confirmKey}
                        onChange={(e) => setConfirmKey(e.target.value)}
                        placeholder="Repeat new password"
                        className={`w-full bg-[var(--background)] border rounded pl-2 pr-8 py-1.5 text-xs focus:outline-none ${
                          keyMismatch ? "border-red-500/60 focus:border-red-500" : "border-[var(--border)] focus:border-indigo-500"
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmKey((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
                        aria-label={showConfirmKey ? "Hide password" : "Show password"}
                      >
                        {showConfirmKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {keyMismatch && <p className="text-[11px] text-red-400 mt-1">Passwords do not match</p>}
                  </div>
                </>
              )}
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
            <div className="flex justify-end gap-2 px-4 py-3 border-t border-[var(--border)] shrink-0">
              <button
                onClick={() => setShowEdit(false)}
                className="px-3 py-1.5 text-xs rounded border border-[var(--border)] hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saveDisabled}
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
