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
    <div className="flex items-center gap-1.5 ml-auto">
      {up ? (
        <button
          onClick={() => call("interface_down")}
          disabled={loading}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 hover:border-red-500/50 active:scale-95 transition-all disabled:opacity-50 disabled:pointer-events-none"
        >
          <ArrowDown className="w-3.5 h-3.5" /> Bring down
        </button>
      ) : (
        <button
          onClick={() => call("interface_up")}
          disabled={loading}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-green-400 bg-green-500/10 border border-green-500/30 hover:bg-green-500/20 hover:border-green-500/50 active:scale-95 transition-all disabled:opacity-50 disabled:pointer-events-none"
        >
          <ArrowUp className="w-3.5 h-3.5" /> Bring up
        </button>
      )}
    </div>
  );
}
