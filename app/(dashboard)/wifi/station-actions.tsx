"use client";
import { useState } from "react";
import { UserX, ShieldOff, MoreVertical } from "lucide-react";
import { useRouter } from "next/navigation";

export function StationActions({ mac, device }: { mac: string; device: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "kicking" | "banning" | "done">("idle");

  async function handleAction(action: "wifi_kick" | "wifi_ban") {
    setState(action === "wifi_kick" ? "kicking" : "banning");
    setOpen(false);
    await fetch("/api/router/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, params: { mac, device } }),
    });
    setState("done");
    setTimeout(() => { setState("idle"); router.refresh(); }, 2000);
  }

  if (state === "done") return <span className="text-xs text-green-400">Done</span>;
  if (state === "kicking") return <span className="text-xs text-amber-400">Kicking…</span>;
  if (state === "banning") return <span className="text-xs text-red-400">Banning…</span>;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="p-1.5 rounded-md text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/10 transition-colors opacity-0 group-hover:opacity-100"
      >
        <MoreVertical className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div
          className="absolute right-0 top-full mt-1 w-36 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl z-20 py-1"
          onMouseLeave={() => setOpen(false)}
        >
          <button
            onClick={() => handleAction("wifi_kick")}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-amber-400 hover:bg-white/10 transition-colors text-left"
          >
            <UserX className="w-3.5 h-3.5" /> Kick
          </button>
          <button
            onClick={() => handleAction("wifi_ban")}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-red-500/10 transition-colors text-left"
          >
            <ShieldOff className="w-3.5 h-3.5" /> Ban (60s)
          </button>
        </div>
      )}
    </div>
  );
}
