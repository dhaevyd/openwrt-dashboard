"use client";
import { useState } from "react";
import { Power } from "lucide-react";
import { usePasswordPrompt } from "@/components/dashboard/password-prompt";

export function RebootButton({ requireDashboardAuth = false }: { requireDashboardAuth?: boolean }) {
  const [state, setState] = useState<"idle" | "confirm" | "rebooting">("idle");
  const [error, setError] = useState("");
  const askPassword = usePasswordPrompt();

  const reboot = async () => {
    let dashboardPassword: string | undefined;
    if (requireDashboardAuth) {
      const pw = await askPassword({
        title: "Reboot router",
        description: "This drops all network connections until the router finishes booting.",
        confirmLabel: "Reboot",
      });
      if (!pw) return;
      dashboardPassword = pw;
    }
    setError("");
    setState("rebooting");
    const res = await fetch("/api/router/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reboot", params: { dashboardPassword } }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Reboot request failed");
      setState("idle");
    }
  };

  if (state === "confirm") return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs text-[var(--foreground-muted)]">Reboot router?</span>
      <button onClick={reboot} className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-400 text-xs font-medium hover:bg-red-500/30 transition-colors">
        Yes, reboot
      </button>
      <button onClick={() => setState("idle")} className="px-3 py-1.5 rounded-lg bg-white/5 text-[var(--foreground-muted)] text-xs hover:bg-white/10 transition-colors">
        Cancel
      </button>
      {error && <span className="text-xs text-red-400">{error}</span>}
    </div>
  );

  if (state === "rebooting") return (
    <div className="flex items-center gap-2 text-amber-400 text-sm">
      <Power className="w-4 h-4 animate-pulse" />
      Rebooting router...
    </div>
  );

  return (
    <button
      onClick={() => setState("confirm")}
      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-500/10 text-red-400 text-sm font-medium hover:bg-red-500/20 transition-colors border border-red-500/20"
    >
      <Power className="w-4 h-4" />
      Reboot Router
    </button>
  );
}
