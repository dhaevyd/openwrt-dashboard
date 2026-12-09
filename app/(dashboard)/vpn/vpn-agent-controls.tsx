"use client";
import { useCallback, useEffect, useState } from "react";
import { ServerCog, RefreshCw, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type Health = { ok: boolean; latencyMs?: number; error?: string };

export function VpnAgentControls() {
  const [health, setHealth] = useState<Health | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [log, setLog] = useState<string[] | null>(null);
  const [deployOk, setDeployOk] = useState<boolean | null>(null);

  const checkHealth = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/vpn-agent-health", { cache: "no-store" });
      setHealth(await res.json() as Health);
    } catch {
      setHealth({ ok: false, error: "unreachable" });
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    const id = setInterval(() => void checkHealth(), 15_000);
    return () => clearInterval(id);
  }, [checkHealth]);

  async function deploy() {
    setDeploying(true);
    setLog(["Starting…"]);
    setDeployOk(null);
    try {
      const res = await fetch("/api/admin/deploy-vpn-manager", { method: "POST", cache: "no-store" });
      const data = await res.json() as { ok: boolean; output: string[] };
      setLog(data.output);
      setDeployOk(data.ok);
      if (data.ok) void checkHealth();
    } catch (e) {
      setLog([`Error: ${e instanceof Error ? e.message : String(e)}`]);
      setDeployOk(false);
    } finally {
      setDeploying(false);
    }
  }

  return (
    <>
      <div className="flex items-center gap-1.5">
        <ServerCog className="w-3.5 h-3.5 text-[var(--foreground-muted)]" />
        {health === null ? (
          <Badge variant="muted">checking…</Badge>
        ) : health.ok ? (
          <Badge variant="success">{health.latencyMs}ms</Badge>
        ) : (
          <Badge variant="danger">offline</Badge>
        )}
        <button
          onClick={() => void checkHealth()}
          className="text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
          title="Refresh agent health"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => void deploy()}
          disabled={deploying}
          className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border border-indigo-500/40 text-indigo-300 hover:bg-indigo-500/15 transition-colors disabled:opacity-50"
          title="Build + deploy vpn-manager to router"
        >
          <Upload className="w-3 h-3" />
          {deploying ? "Deploying…" : "Deploy agent"}
        </button>
      </div>

      {log && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl bg-[var(--background)] border border-[var(--border)] rounded-xl shadow-2xl flex flex-col max-h-[80vh]">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
              <span className="text-sm font-medium flex items-center gap-2">
                <ServerCog className="w-4 h-4 text-indigo-400" />
                Deploy vpn-manager
                {deployOk === true && <Badge variant="success">success</Badge>}
                {deployOk === false && <Badge variant="danger">failed</Badge>}
                {deployOk === null && deploying && <Badge variant="muted">running…</Badge>}
              </span>
              <button onClick={() => setLog(null)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-4 font-mono text-xs space-y-0.5 flex-1">
              {log.map((line, i) => (
                <div
                  key={i}
                  className={
                    line.includes("[err]") ? "text-amber-400" :
                    line.includes("Error") ? "text-red-400" :
                    line.includes("✓") || line.includes("Done") ? "text-green-400" :
                    "text-[var(--foreground-muted)]"
                  }
                >
                  {line}
                </div>
              ))}
              {deploying && <div className="text-indigo-400 animate-pulse">…</div>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
