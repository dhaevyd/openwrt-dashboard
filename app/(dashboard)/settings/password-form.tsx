"use client";
import { useState } from "react";
import { Check, AlertCircle, KeyRound } from "lucide-react";
import { usePasswordPrompt } from "@/components/dashboard/password-prompt";

export function PasswordForm({ requireDashboardAuth = false }: { requireDashboardAuth?: boolean }) {
  const askPassword = usePasswordPrompt();
  const [unlocked, setUnlocked] = useState(false);
  const [newPass, setNewPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errMsg, setErrMsg] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newPass) { setErrMsg("New password required"); setStatus("error"); return; }
    if (newPass !== confirm) { setErrMsg("Passwords do not match"); setStatus("error"); return; }
    let dashboardPassword: string | undefined;
    if (requireDashboardAuth) {
      const pw = await askPassword({
        title: "Change router root password",
        description: "The dashboard will store the new password for router actions and agent SSH.",
        confirmLabel: "Change password",
      });
      if (!pw) return;
      dashboardPassword = pw;
    }
    setStatus("loading");
    try {
      const res = await fetch("/api/router/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "password_set",
          params: { user: "root", password: newPass, dashboardPassword },
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) { setErrMsg(data.error ?? "Failed"); setStatus("error"); return; }
      setStatus("success");
      setNewPass(""); setConfirm("");
      setUnlocked(false);
      setTimeout(() => setStatus("idle"), 3000);
    } catch (e) {
      setErrMsg(String(e)); setStatus("error");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 max-w-sm">
      <button
        type="button"
        onClick={() => {
          setUnlocked((v) => !v);
          setErrMsg("");
          setStatus("idle");
        }}
        className="flex items-center gap-2 text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
        aria-pressed={unlocked}
      >
        <span className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
          unlocked ? "bg-indigo-500 border-indigo-500" : "border-[var(--border)] bg-[var(--background)]"
        }`}>
          <Check className={`w-3 h-3 ${unlocked ? "text-white" : "text-transparent"}`} />
        </span>
        <KeyRound className="w-3.5 h-3.5" />
        Change router password
      </button>

      {unlocked && (
        <>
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
            {status === "loading" ? "Updating…" : "Update Router Password"}
          </button>

          <p className="text-[11px] text-[var(--foreground-muted)]">
            The dashboard stores the new password automatically.
          </p>
        </>
      )}
    </form>
  );
}
