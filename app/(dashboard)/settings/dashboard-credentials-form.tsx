"use client";
import { useState } from "react";
import { Check, AlertCircle, KeyRound } from "lucide-react";

export function DashboardCredentialsForm({ initialUsername }: { initialUsername: string }) {
  const [username, setUsername] = useState(initialUsername);
  const [unlocked, setUnlocked] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    setMessage("");

    if (!currentPassword) {
      setMessage("Current password is required");
      setStatus("error");
      return;
    }
    if (newPassword && newPassword !== confirm) {
      setMessage("New password and confirmation do not match");
      setStatus("error");
      return;
    }
    if (newPassword && newPassword.length < 8) {
      setMessage("New password must be at least 8 characters");
      setStatus("error");
      return;
    }

    try {
      const res = await fetch("/api/auth/credentials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          username: username.trim(),
          ...(newPassword ? { newPassword } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; username?: string };
      if (!res.ok) {
        setMessage(data.error ?? "Update failed");
        setStatus("error");
        return;
      }
      if (data.username) setUsername(data.username);
      setCurrentPassword("");
      setNewPassword("");
      setConfirm("");
      setUnlocked(false);
      setMessage("Dashboard credentials updated");
      setStatus("success");
      setTimeout(() => setStatus("idle"), 3000);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
      setStatus("error");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 max-w-sm">
      <div>
        <label className="text-xs text-[var(--foreground-muted)] mb-1 block">Username</label>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-indigo-500/60"
        />
      </div>

      <div>
        <label className="text-xs text-[var(--foreground-muted)] mb-1 block">Current password</label>
        <input
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          placeholder="Required to save any change"
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-indigo-500/60"
        />
      </div>

      <button
        type="button"
        onClick={() => {
          setUnlocked((v) => !v);
          setMessage("");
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
        Change password
      </button>

      {unlocked && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-[var(--foreground-muted)] mb-1 block">New password</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Leave blank to keep"
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-indigo-500/60"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--foreground-muted)] mb-1 block">Confirm new password</label>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                placeholder="Repeat new password"
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-indigo-500/60"
              />
            </div>
          </div>

        </>
      )}

      {status === "error" && (
        <div className="flex items-center gap-2 text-red-400 text-xs">
          <AlertCircle className="w-3.5 h-3.5" />
          {message}
        </div>
      )}
      {status === "success" && (
        <div className="flex items-center gap-2 text-green-400 text-xs">
          <Check className="w-3.5 h-3.5" />
          {message}
        </div>
      )}

      <button
        type="submit"
        disabled={status === "loading" || !currentPassword || !username.trim()}
        className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 text-white text-sm font-medium transition-colors"
      >
        {status === "loading" ? "Updating…" : "Save changes"}
      </button>
    </form>
  );
}
