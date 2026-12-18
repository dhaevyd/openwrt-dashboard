"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ServerCog, RefreshCw, Rocket, PackageMinus, Eraser, X, Terminal,
  AlertTriangle, CheckCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { usePasswordPrompt } from "@/components/dashboard/password-prompt";
import { useConfirm } from "@/components/dashboard/ui-feedback";
import { useEscape } from "@/lib/use-escape";

type AgentStatus = {
  expectedVersion: string;
  status: "online" | "incompatible" | "stopped" | "missing" | "unreachable" | "unknown";
  compatible: boolean;
  daemon: {
    ok: boolean;
    latencyMs?: number;
    version?: string | null;
    uptimeSeconds?: number | null;
    storageReady?: boolean | null;
    error?: string;
  };
  agent: {
    reachable: boolean;
    installed: boolean;
    installedVersion: string | null;
    binary: string | null;
    running: boolean;
    error?: string;
  };
};

type AgentAction = "deploy" | "remove" | "purge";

function fmtUptime(seconds?: number | null) {
  if (!seconds) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function VpnAgentControls({ requireDashboardAuth = false }: { requireDashboardAuth?: boolean }) {
  const router = useRouter();
  const askPassword = usePasswordPrompt();
  const askConfirm = useConfirm();
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [busy, setBusy] = useState<AgentAction | null>(null);
  const [log, setLog] = useState<string[] | null>(null);
  useEscape(Boolean(log), () => setLog(null));
  const [action, setAction] = useState<AgentAction>("deploy");
  const [actionOk, setActionOk] = useState<boolean | null>(null);

  const check = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/vpn-agent-health", { cache: "no-store" });
      setStatus(await res.json() as AgentStatus);
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    void check();
    const id = setInterval(() => void check(), 30_000);
    return () => clearInterval(id);
  }, [check, router]);

  const run = useCallback(async (kind: AgentAction, method: "POST" | "DELETE", query = "", dashboardPassword?: string) => {
    setBusy(kind);
    setAction(kind);
    setLog(["Starting…"]);
    setActionOk(null);
    try {
      const res = await fetch(`/api/admin/deploy-vpn-manager${query}`, {
        method,
        cache: "no-store",
        headers: dashboardPassword ? { "x-dashboard-password": dashboardPassword } : undefined,
      });
      const data = await res.json() as { ok: boolean; output: string[] };
      setLog(data.output);
      setActionOk(data.ok);
      void check();
      if (data.ok) router.refresh();
    } catch (e) {
      setLog([`Error: ${e instanceof Error ? e.message : String(e)}`]);
      setActionOk(false);
    } finally {
      setBusy(null);
    }
  }, [check, router]);

  function deploy() {
    void run("deploy", "POST");
  }

  async function remove() {
    if (!(await askConfirm({
      title: "Remove vpn-manager agent?",
      description:
        "Stops and disables the service, deletes the agent binaries and init script. " +
        "/etc/vpn-manager/config.json and the data directory are kept, so a redeploy keeps profiles, secrets and policies.\n\n" +
        "Running tunnels and the current pbr policy config are left as-is.",
      confirmLabel: "Remove",
      danger: true,
    }))) return;
    const dashboardPassword = requireDashboardAuth
      ? await askPassword({
          title: "Remove vpn-manager",
          description: "Stops the agent and deletes its binaries. Config and VPN data are kept.",
          confirmLabel: "Remove",
        })
      : null;
    if (requireDashboardAuth && !dashboardPassword) return;
    void run("remove", "DELETE", "", dashboardPassword ?? undefined);
  }

  async function reset() {
    if (!(await askConfirm({
      title: "CLEAN RESET: remove agent & all VPN state?",
      description:
        "Deletes: agent binaries + service, /etc/vpn-manager/config.json, the VPN data dir, " +
        "manager-owned UCI interfaces, firewall zones and the managed pbr config.\n\n" +
        "All tunnels, profiles, policies and secrets are gone. This cannot be undone.",
      confirmLabel: "Continue",
      danger: true,
    }))) return;
    const answer = prompt("Type RESET to confirm full clean reset:");
    if (answer !== "RESET") return;
    const dashboardPassword = requireDashboardAuth
      ? await askPassword({
          title: "Clean reset vpn-manager",
          description: "Deletes the agent, config, VPN data, interfaces, firewall zones and pbr state. Cannot be undone.",
          confirmLabel: "Reset",
        })
      : null;
    if (requireDashboardAuth && !dashboardPassword) return;
    void run("purge", "DELETE", "?purge=1", dashboardPassword ?? undefined);
  }

  const state = status?.status ?? "unknown";
  const expected = status?.expectedVersion ?? null;
  const running = status?.daemon.ok ? status.daemon.version ?? null : null;
  const installedVersion = status?.agent.installedVersion ?? null;
  const uptime = fmtUptime(status?.daemon.uptimeSeconds);

  // Headline version: what is actually running, else what is installed, else expected.
  const headlineVersion = running || installedVersion || expected;
  const versionMismatch = Boolean(expected && headlineVersion && headlineVersion !== expected);

  const badge = (() => {
    switch (state) {
      case "online": return <Badge variant="success"><CheckCircle className="w-3 h-3 mr-1" />compatible</Badge>;
      case "incompatible": return <Badge variant="warning"><AlertTriangle className="w-3 h-3 mr-1" />version mismatch</Badge>;
      case "stopped": return <Badge variant="warning">installed, not running</Badge>;
      case "missing": return <Badge variant="muted">not installed</Badge>;
      case "unreachable": return <Badge variant="danger">router unreachable</Badge>;
      default: return <Badge variant="muted">checking…</Badge>;
    }
  })();

  const detail = (() => {
    if (!status) return "Checking router…";
    switch (state) {
      case "online":
        return `Online · ${status.daemon.latencyMs}ms${uptime ? ` · up ${uptime}` : ""}`;
      case "incompatible":
        return `Running v${running ?? "?"} · expected v${expected}`;
      case "stopped":
        return `Installed${installedVersion ? ` v${installedVersion}` : ""} · daemon offline`;
      case "missing":
        return "No agent on router — deploy it from here";
      case "unreachable":
        return status.agent.error || status.daemon.error || "SSH + daemon both unreachable";
      default:
        return "Unknown agent state";
    }
  })();

  const deployLabel = busy === "deploy"
    ? (state === "missing" ? "Installing…" : "Updating…")
    : state === "missing"
      ? "Install agent"
      : state === "incompatible" || state === "stopped"
        ? "Update agent"
        : "Redeploy agent";

  const installed = Boolean(status?.agent.installed || status?.daemon.ok);

  return (
    <>
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        {/* Info row */}
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center shrink-0">
            <ServerCog className="w-5 h-5 text-indigo-400" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold">vpn-manager</span>
              {headlineVersion && (
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-mono ${
                  versionMismatch
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                    : "border-[var(--border)] bg-[var(--nav-hover)] text-[var(--foreground-muted)]"
                }`}>
                  v{headlineVersion}
                </span>
              )}
              {badge}
            </div>
            <p className="text-xs text-[var(--foreground-muted)] mt-1">{detail}</p>
          </div>
          {/* Refresh always visible top-right */}
          <button
            onClick={() => void check()}
            className="w-9 h-9 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors shrink-0"
            title="Refresh agent status"
            aria-label="Refresh agent status"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {/* Action buttons — full width row below info, wraps on mobile */}
        <div className="flex flex-wrap gap-2 pt-1">
          {installed && (
            <button
              onClick={reset}
              disabled={busy !== null}
              className="flex items-center gap-2 text-xs font-semibold px-3 py-2 rounded-lg border border-red-500/60 bg-red-500/10 text-red-200 hover:bg-red-500/20 transition-colors disabled:opacity-50"
              title="Remove agent and all VPN state (clean reset)"
            >
              <Eraser className="w-4 h-4" />
              {busy === "purge" ? "Resetting…" : "Clean reset"}
            </button>
          )}
          {installed && (
            <button
              onClick={remove}
              disabled={busy !== null}
              className="flex items-center gap-2 text-xs font-semibold px-3 py-2 rounded-lg border border-[var(--border)] text-[var(--foreground-muted)] hover:text-red-300 hover:border-red-500/40 transition-colors disabled:opacity-50"
              title="Remove the agent, keep config and data"
            >
              <PackageMinus className="w-4 h-4" />
              {busy === "remove" ? "Removing…" : "Remove agent"}
            </button>
          )}
          <button
            onClick={deploy}
            disabled={busy !== null}
            className="flex items-center gap-2 text-xs font-semibold px-3 py-2 rounded-lg border border-indigo-500/40 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20 transition-colors disabled:opacity-50"
            title="Deploy the agent bundled in this dashboard image"
          >
            <Rocket className="w-4 h-4" />
            {deployLabel}
          </button>
        </div>

        {(state === "missing" || state === "unreachable") && (
          <p className="text-xs text-[var(--foreground-muted)] mt-3">
            {state === "missing"
              ? "No agent installed. Deploy bundles the daemon from this dashboard image, configures its API token and data dir, and starts it — no manual copy step."
              : "Check ROUTER_URL / ROUTER_USER / ROUTER_PASS — the dashboard needs SSH access to inspect and deploy the agent."}
          </p>
        )}
      </div>

      {log && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-full sm:max-w-2xl bg-[var(--background)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-2xl flex flex-col max-h-[92dvh]">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
              <span className="text-sm font-medium flex items-center gap-2">
                <Terminal className="w-4 h-4 text-indigo-400" />
                {action === "purge" ? "Clean reset vpn-manager" : action === "remove" ? "Remove vpn-manager" : state === "missing" ? "Install vpn-manager" : "Update vpn-manager"}
                {actionOk === true && <Badge variant="success">success</Badge>}
                {actionOk === false && <Badge variant="danger">failed</Badge>}
                {actionOk === null && busy !== null && <Badge variant="muted">running…</Badge>}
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
              {busy !== null && <div className="text-indigo-400 animate-pulse">…</div>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
