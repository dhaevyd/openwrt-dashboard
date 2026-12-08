"use client";
import { useState } from "react";
import { Check, AlertCircle } from "lucide-react";

export function PasswordForm() {
  const [newPass, setNewPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errMsg, setErrMsg] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newPass) { setErrMsg("New password required"); setStatus("error"); return; }
    if (newPass !== confirm) { setErrMsg("Passwords do not match"); setStatus("error"); return; }
    setStatus("loading");
    try {
      const res = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "password_set", params: { user: "root", password: newPass } }),
      });
      const data = await res.json();
      if (!res.ok || data.error) { setErrMsg(data.error ?? "Failed"); setStatus("error"); return; }
      setStatus("success");
      setNewPass(""); setConfirm("");
      setTimeout(() => setStatus("idle"), 3000);
    } catch (e) {
      setErrMsg(String(e)); setStatus("error");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 max-w-sm">
      <div>
        <label className="text-xs text-[var(--foreground-muted)] mb-1 block">New Password</label>
        <input
          type="password"
          value={newPass}
          onChange={e => setNewPass(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2,var(--surface))] text-sm text-[var(--foreground)] focus:outline-none focus:border-indigo-500/60"
          placeholder="Enter new password"
        />
      </div>
      <div>
        <label className="text-xs text-[var(--foreground-muted)] mb-1 block">Confirm Password</label>
        <input
          type="password"
          value={confirm}
          onChange={e => setConfirm(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2,var(--surface))] text-sm text-[var(--foreground)] focus:outline-none focus:border-indigo-500/60"
          placeholder="Confirm new password"
        />
      </div>

      {status === "error" && (
        <div className="flex items-center gap-2 text-red-400 text-xs">
          <AlertCircle className="w-3.5 h-3.5" />{errMsg}
        </div>
      )}
      {status === "success" && (
        <div className="flex items-center gap-2 text-green-400 text-xs">
          <Check className="w-3.5 h-3.5" />Password updated
        </div>
      )}

      <button
        type="submit"
        disabled={status === "loading"}
        className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 text-white text-sm font-medium transition-colors"
      >
        {status === "loading" ? "Updating…" : "Update Password"}
      </button>
    </form>
  );
}
