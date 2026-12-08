"use client";
import { useState } from "react";
import { ArrowUp, ArrowDown, RotateCcw } from "lucide-react";

export function InterfaceActions({ name, up }: { name: string; up: boolean }) {
  const [loading, setLoading] = useState(false);

  const call = async (action: string) => {
    setLoading(true);
    await fetch("/api/router/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, params: { interface: name } }),
    });
    setLoading(false);
    window.location.reload();
  };

  return (
    <div className="flex items-center gap-1 ml-auto">
      {up ? (
        <button
          onClick={() => call("interface_down")}
          disabled={loading}
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
        >
          <ArrowDown className="w-3 h-3" /> Down
        </button>
      ) : (
        <button
          onClick={() => call("interface_up")}
          disabled={loading}
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-green-400 hover:bg-green-500/10 transition-colors disabled:opacity-50"
        >
          <ArrowUp className="w-3 h-3" /> Up
        </button>
      )}
    </div>
  );
}
