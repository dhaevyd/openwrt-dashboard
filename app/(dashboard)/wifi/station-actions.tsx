"use client";
import { useState } from "react";
import { UserX, ShieldOff, MoreVertical } from "lucide-react";
import { useRouter } from "next/navigation";
import { DropdownItem, DropdownMenu } from "@/components/ui/dropdown-menu";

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
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      align="right"
      minWidth={148}
      trigger={
        <button
          type="button"
          aria-label={`Station actions for ${mac}`}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={`p-1.5 rounded-md text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/10 transition-colors ${
            open ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
          }`}
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
      }
    >
      <DropdownItem tone="warning" onClick={() => handleAction("wifi_kick")}>
        <UserX className="w-3.5 h-3.5" /> Kick
      </DropdownItem>
      <DropdownItem tone="danger" onClick={() => handleAction("wifi_ban")}>
        <ShieldOff className="w-3.5 h-3.5" /> Ban (60s)
      </DropdownItem>
    </DropdownMenu>
  );
}
