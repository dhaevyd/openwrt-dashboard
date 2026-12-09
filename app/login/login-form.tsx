"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Router, LogIn, AlertCircle } from "lucide-react";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Login failed");
        return;
      }
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-lg bg-indigo-500/20 flex items-center justify-center">
          <Router className="w-4 h-4 text-indigo-400" />
        </div>
        <div>
          <h1 className="text-base font-semibold">d4rknetwork</h1>
          <p className="text-xs text-[var(--foreground-muted)]">Sign in to the dashboard</p>
        </div>
      </div>

      <div>
        <label className="text-xs text-[var(--foreground-muted)] mb-1 block">Username</label>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          placeholder="username"
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-indigo-500/60"
        />
      </div>

      <div>
        <label className="text-xs text-[var(--foreground-muted)] mb-1 block">Password</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          placeholder="••••••••"
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-indigo-500/60"
        />
      </div>

      {error && (
        <div className="flex items-center gap-2 text-red-400 text-xs">
          <AlertCircle className="w-3.5 h-3.5" />
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={busy || !username.trim() || !password}
        className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 text-white text-sm font-medium transition-colors"
      >
        <LogIn className="w-4 h-4" />
        {busy ? "Signing in…" : "Sign in"}
      </button>

      <p className="text-[11px] text-[var(--foreground-muted)]">
        First boot defaults to <span className="font-mono">admin</span> /{" "}
        <span className="font-mono">admin</span> unless <span className="font-mono">DASHBOARD_USER</span> /{" "}
        <span className="font-mono">DASHBOARD_PASS</span> are set. Change it in Settings.
      </p>
    </form>
  );
}
