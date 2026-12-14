import { getPlatform } from "./platform";
// Shared VPN agent lifecycle helpers.
//
// The dashboard is the control plane: it derives the router SSH target from the
// same env the rest of the app uses (ROUTER_URL/ROUTER_USER/ROUTER_PASS), checks
// what agent (if any) is deployed, and deploys/removes it remotely. No manual
// scp/ssh step.
import { execFile, spawn } from "child_process";
import { getRouterPassword } from "./router-credentials";
import { mkdirSync, readFileSync } from "fs";
import path from "path";
import pkg from "../package.json";

const VPN_MANAGER_DIR = path.resolve(process.cwd(), "vpn-manager");
const APP_VERSION = (pkg as { version?: string }).version || "0.0.0-dev";
const DATA_DIR = process.env.DASHBOARD_DATA_DIR || path.join(process.cwd(), "data");
export const KNOWN_HOSTS_FILE = path.join(DATA_DIR, "known_hosts");
const ROUTER_ARCH = process.env.ROUTER_ARCH || "armv7";
const BINARY = path.join(VPN_MANAGER_DIR, "bin", `vpn-manager-${ROUTER_ARCH}`);
const BINARY_VERSION = `${BINARY}.version`;

export const AGENT_BINARY = BINARY;
export const AGENT_DIR = VPN_MANAGER_DIR;

export function expectedAgentVersion(): string {
  // Hard-wired to the dashboard version (package.json). Agent version == app version.
  return APP_VERSION;
}

export function agentBinaryVersion(): string | null {
  try {
    return readFileSync(BINARY_VERSION, "utf8").trim() || null;
  } catch {
    return null;
  }
}

/** Router base URL from ROUTER_URL (no trailing slash). Empty when not configured. */
export function routerBaseUrl(): string {
  return (process.env.ROUTER_URL || "").trim().replace(/\/+$/, "");
}

export function vpnApiBase(): string {
  if (process.env.VPN_API_URL) return process.env.VPN_API_URL.replace(/\/+$/, "");
  const base = routerBaseUrl();
  if (!base) return "";
  try {
    const u = new URL(base);
    return `${u.protocol}//${u.hostname}:8787`;
  } catch {
    return `${base}:8787`;
  }
}

export function routerHost(): string {
  const raw = routerBaseUrl();
  if (!raw) return "";
  try {
    return new URL(raw).hostname;
  } catch {
    return raw.replace(/^https?:\/\//, "").split("/")[0].split(":")[0];
  }
}

export function routerSshTarget(): string {
  return `${process.env.ROUTER_USER || "root"}@${routerHost()}`;
}

function sshArgs(remoteCommand: string): string[] {
  mkdirSync(DATA_DIR, { recursive: true });
  return [
    // Trust on first use, then pin: later connections fail if the host key changes.
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", `UserKnownHostsFile=${KNOWN_HOSTS_FILE}`,
    "-o", "LogLevel=ERROR",
    "-o", "ConnectTimeout=8",
    "-p", process.env.ROUTER_SSH_PORT || "22",
    routerSshTarget(),
    remoteCommand,
  ];
}

/** Run a command on the router over SSH. Uses ROUTER_PASS via sshpass when set. */
export async function runRouterCommand(
  remoteCommand: string,
  timeoutMs = 20_000,
  stdin?: string | Buffer,
): Promise<{ stdout: string; stderr: string }> {
  if (!routerHost()) throw new Error("ROUTER_URL is not set");
  // These are OpenWrt commands, and the router password must not go elsewhere.
  if ((await getPlatform()) !== "openwrt") throw new Error("Not available on UniFi yet");
  const pass = await getRouterPassword();
  const binary = pass ? "sshpass" : "ssh";
  const args = pass ? ["-e", "ssh", ...sshArgs(remoteCommand)] : sshArgs(remoteCommand);

  return new Promise((resolve, reject) => {
    const child = execFile(
      binary,
      args,
      { timeout: timeoutMs, env: { ...process.env, SSHPASS: pass } },
      (err, stdout, stderr) => {
        if (err) {
          reject(Object.assign(err, { stdout: stdout ?? "", stderr: stderr ?? "" }));
          return;
        }
        resolve({ stdout: stdout ?? "", stderr: stderr ?? "" });
      },
    );
    if (child.stdin) child.stdin.end(stdin ?? "");
  });
}

export type AgentInventory = {
  reachable: boolean;
  installed: boolean;
  installedVersion: string | null;
  binary: string | null;
  running: boolean;
  error?: string;
};

export type DaemonHealth = {
  ok: boolean;
  latencyMs: number;
  version?: string | null;
  uptimeSeconds?: number | null;
  storageReady?: boolean | null;
  httpStatus?: number;
  error?: string;
};

export type AgentStatus = {
  expectedVersion: string;
  status: "online" | "incompatible" | "stopped" | "missing" | "unreachable" | "unknown";
  compatible: boolean;
  daemon: DaemonHealth;
  agent: AgentInventory;
};

let inventoryCache: { at: number; value: AgentInventory } | null = null;
const INVENTORY_TTL_MS = 15_000;

export async function agentInventory(force = false): Promise<AgentInventory> {
  if (!force && inventoryCache && Date.now() - inventoryCache.at < INVENTORY_TTL_MS) {
    return inventoryCache.value;
  }

  const script = [
    'V=$(cat /etc/vpn-manager/version 2>/dev/null || true)',
    'B=$(readlink -f /usr/sbin/vpn-manager 2>/dev/null || true)',
    'P=$(pgrep -f "[v]pn-manager" 2>/dev/null | head -n1 || true)',
    'echo "version=$V"',
    'echo "binary=$B"',
    'echo "pid=$P"',
  ].join("; ");

  let value: AgentInventory;
  try {
    const { stdout } = await runRouterCommand(script, 10_000);
    const fields = new Map<string, string>();
    for (const line of stdout.split("\n")) {
      const idx = line.indexOf("=");
      if (idx > 0) fields.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
    }
    const version = fields.get("version") || null;
    const binary = fields.get("binary") || null;
    value = {
      reachable: true,
      installed: Boolean(binary),
      installedVersion: version,
      binary,
      running: Boolean(fields.get("pid")),
    };
  } catch (e) {
    value = {
      reachable: false,
      installed: false,
      installedVersion: null,
      binary: null,
      running: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }

  inventoryCache = { at: Date.now(), value };
  return value;
}

export async function daemonHealth(): Promise<DaemonHealth> {
  const start = Date.now();
  const base = vpnApiBase();
  if (!base) {
    return { ok: false, latencyMs: 0, error: "ROUTER_URL (or VPN_API_URL) is not set" };
  }
  const token = process.env.VPN_API_TOKEN || "";
  try {
    const res = await fetch(`${base}/healthz`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) return { ok: false, httpStatus: res.status, latencyMs };
    const data = (await res.json().catch(() => ({}))) as {
      version?: string;
      uptime_seconds?: number;
      storage_ready?: boolean;
    };
    return {
      ok: true,
      latencyMs,
      version: data.version ?? null,
      uptimeSeconds: data.uptime_seconds ?? null,
      storageReady: data.storage_ready ?? null,
    };
  } catch (e) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function agentStatus(forceInventory = false): Promise<AgentStatus> {
  const expectedVersion = expectedAgentVersion();
  const [agent, daemon] = await Promise.all([agentInventory(forceInventory), daemonHealth()]);

  const runningVersion = daemon.ok ? daemon.version ?? null : null;
  const compatible =
    daemon.ok &&
    runningVersion === expectedVersion &&
    (!agent.installedVersion || agent.installedVersion === expectedVersion);

  let status: AgentStatus["status"];
  if (!agent.reachable) {
    // SSH inventory failed; trust the daemon API if it answers.
    status = daemon.ok ? (compatible ? "online" : "incompatible") : "unreachable";
  } else if (!agent.installed) {
    status = "missing";
  } else if (!agent.running || !daemon.ok) {
    status = "stopped";
  } else if (!compatible) {
    status = "incompatible";
  } else {
    status = "online";
  }

  return { expectedVersion, status, compatible, daemon, agent };
}
/** Like runRouterCommand, but hands back the process so large output can stream. */
export async function spawnRouterCommand(remoteCommand: string) {
  if (!routerHost()) throw new Error("ROUTER_URL is not set");
  if ((await getPlatform()) !== "openwrt") throw new Error("Not available on UniFi yet");
  const pass = await getRouterPassword();
  const args = pass ? ["-e", "ssh", ...sshArgs(remoteCommand)] : sshArgs(remoteCommand);
  return spawn(pass ? "sshpass" : "ssh", args, { env: { ...process.env, SSHPASS: pass } });
}
