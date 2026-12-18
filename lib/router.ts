import { log } from "./logger";
import { getPlatform } from "./platform";
import { getRouterPassword } from "./router-credentials";

const ROUTER_USER = process.env.ROUTER_USER || "root";
const ADGUARD_USER = process.env.ADGUARD_USER || "";
const ADGUARD_PASS = process.env.ADGUARD_PASS || "";

/** Router base URL from ROUTER_URL (no trailing slash). Empty when not configured. */
export function routerUrl(): string {
  return (process.env.ROUTER_URL || "").trim().replace(/\/+$/, "");
}

/** AdGuard base URL: ADGUARD_URL, else the router host on port 8080. Empty when unknown. */
export function adguardUrl(): string {
  const explicit = (process.env.ADGUARD_URL || "").trim().replace(/\/+$/, "");
  if (explicit) return explicit;
  const base = routerUrl();
  if (!base) return "";
  try {
    const u = new URL(base);
    return `${u.protocol}//${u.hostname}:8080`;
  } catch {
    return "";
  }
}

function requireRouterUrl(): string {
  const url = routerUrl();
  if (!url) {
    throw new Error("ROUTER_URL is not set. Set it to your router's address, e.g. http://<router-ip>");
  }
  return url;
}

let ubusToken: string | null = null;
let tokenExpiry = 0;

/** Clear cached ubus session after credentials change. */
export function invalidateRouterAuth(): void {
  ubusToken = null;
  tokenExpiry = 0;
}

// Shared SWR cache across Next.js route chunks (freshMs = serve directly,
// staleMs = serve stale immediately and refresh in background).
type CacheEntry = { t: number; v: unknown };
type CacheState = {
  ubus: Map<string, CacheEntry>;
  ubusInflight: Map<string, Promise<unknown>>;
  ag: Map<string, CacheEntry>;
  agInflight: Map<string, Promise<unknown>>;
  warmed: boolean;
};

const g = globalThis as typeof globalThis & { __d4rkRouterCache?: CacheState };
const cache: CacheState = (g.__d4rkRouterCache ??= {
  ubus: new Map(),
  ubusInflight: new Map(),
  ag: new Map(),
  agInflight: new Map(),
  warmed: false,
});

const READ_ONLY_UBUS_METHODS = new Set([
  "board", "info", "dump", "status", "get", "list", "read", "assoclist",
  "getHostHints", "getDHCPLeases", "getMountPoints", "getProcessList",
  "getConntrackList", "getTimezones", "get_features", "packagelist", "log", "stat",
]);

function ubusTtl(object: string, method: string): { freshMs: number; staleMs: number } | null {
  if (!READ_ONLY_UBUS_METHODS.has(method)) return null;
  if (object === "system" && method === "board") return { freshMs: 60_000, staleMs: 600_000 };
  if (object === "uci" && method === "get") return { freshMs: 20_000, staleMs: 300_000 };
  if (method === "getTimezones" || method === "get_features" || method === "packagelist") {
    return { freshMs: 60_000, staleMs: 600_000 };
  }
  if (object === "system" && method === "info") return { freshMs: 4_000, staleMs: 60_000 };
  if (object === "network.device" && method === "status") return { freshMs: 4_000, staleMs: 60_000 };
  if (method === "getProcessList" || method === "getConntrackList" || method === "log") {
    return { freshMs: 5_000, staleMs: 60_000 };
  }
  return { freshMs: 8_000, staleMs: 120_000 };
}

function adguardTtl(path: string): { freshMs: number; staleMs: number } {
  if (path === "/control/stats") return { freshMs: 45_000, staleMs: 600_000 };
  if (path.startsWith("/control/querylog")) return { freshMs: 8_000, staleMs: 120_000 };
  return { freshMs: 25_000, staleMs: 300_000 };
}

/** Clear cached router RPCs after any mutating action. */
export function invalidateRouterCache(): void {
  cache.ubus.clear();
}

/** Clear cached AdGuard GETs after any mutating action. */
export function invalidateAdguardCache(): void {
  cache.ag.clear();
}

function stableKey(object: string, method: string, params: Record<string, unknown>): string {
  const keys = Object.keys(params).sort();
  if (keys.length === 0) return `${object}.${method}`;
  const sorted: Record<string, unknown> = {};
  for (const k of keys) sorted[k] = params[k];
  return `${object}.${method}:${JSON.stringify(sorted)}`;
}

async function swr<T>(
  store: Map<string, CacheEntry>,
  inflight: Map<string, Promise<unknown>>,
  key: string,
  ttl: { freshMs: number; staleMs: number },
  fetcher: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  const age = hit ? now - hit.t : Infinity;

  if (hit && age < ttl.freshMs) return hit.v as T;

  const run = () => {
    const existing = inflight.get(key);
    if (existing) return existing as Promise<T>;
    const p = fetcher()
      .then((v) => {
        store.set(key, { t: Date.now(), v });
        return v;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };

  if (hit && age < ttl.staleMs) {
    // Serve stale immediately; refresh once in background.
    run().catch(() => {});
    return hit.v as T;
  }

  return run();
}

/** Pre-warm slow & shared router/AdGuard endpoints in the background. */
export function warmRouterCache(): void {
  if (cache.warmed || !routerUrl() || process.env.NEXT_PHASE === "phase-production-build") return;
  cache.warmed = true;

  const warmPass = () => {
    void getPlatform().then((p) => {
      if (p !== "openwrt") return;
      const tasks: Promise<unknown>[] = [
        ubus("system", "board"),
        ubus("system", "info"),
        ubus("network.interface", "dump"),
        ubus("luci-rpc", "getHostHints", {}),
        ubus("luci-rpc", "getDHCPLeases", {}),
        ubus("luci", "getMountPoints", {}),
        ubus("uci", "get", { config: "firewall" }),
        ubus("uci", "get", { config: "network" }),
        ubus("uci", "get", { config: "dhcp" }),
        ubus("uci", "get", { config: "wireless" }),
        ubus("rc", "list", {}),
        ubus("rpc-sys", "packagelist", {}),
        ubus("luci", "getTimezones", {}),
        adguard("/control/stats"),
        adguard("/control/status"),
        adguard("/control/rewrite/list"),
        adguard("/control/filtering/status"),
        adguard("/control/querylog?limit=200"),
      ];
      void Promise.allSettled(tasks);
    }).catch(() => {});
  };

  // Run first warm pass shortly after boot, then refresh every 50s to keep pages instant.
  const boot = setTimeout(warmPass, 250);
  boot.unref?.();
  const periodic = setInterval(warmPass, 50_000);
  periodic.unref?.();
}

// Trigger background warming when the server module loads.
warmRouterCache();

async function getUbusToken(): Promise<string> {
  if (ubusToken && Date.now() < tokenExpiry) return ubusToken;

  const base = requireRouterUrl();
  const password = await getRouterPassword();
  const res = await fetch(`${base}/ubus`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "call",
      params: [
        "00000000000000000000000000000000",
        "session",
        "login",
        { username: ROUTER_USER, password },
      ],
    }),
  });

  const data = await res.json();
  ubusToken = data.result?.[1]?.ubus_rpc_session ?? "00000000000000000000000000000000";
  tokenExpiry = Date.now() + 25 * 60 * 1000; // 25 min
  return ubusToken!;
}

const UBUS_ERRORS: Record<number, string> = {
  1: "Invalid command",
  2: "Invalid argument",
  3: "Method not found",
  4: "Not found",
  5: "No data",
  6: "Permission denied",
  7: "Timeout",
  8: "Not supported",
  9: "Unknown error",
  10: "Connection failed",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function ubus(object: string, method: string, params: Record<string, unknown> = {}): Promise<any> {
  // Never send the router password to a console that does not speak ubus.
  if ((await getPlatform()) === "unifi") throw new Error("Not available on UniFi yet");
  warmRouterCache();
  const ttl = ubusTtl(object, method);
  if (!ttl) {
    const result = await ubusExec(object, method, params);
    invalidateRouterCache();
    return result;
  }
  return swr(cache.ubus, cache.ubusInflight, stableKey(object, method, params), ttl, () =>
    ubusExec(object, method, params),
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ubusExec(object: string, method: string, params: Record<string, unknown> = {}): Promise<any> {
  const t0 = Date.now();
  let data = await ubusCall(object, method, params);
  // rpcd drops every session when it restarts — re-login once and retry
  if (data?.error) {
    ubusToken = null;
    tokenExpiry = 0;
    data = await ubusCall(object, method, params);
  }
  const ms = Date.now() - t0;
  const raw = data?.result;
  if (!Array.isArray(raw)) {
    const msg = data?.error?.message ?? JSON.stringify(data).slice(0, 160);
    log.error("ubus error", { object, method, ms, err: msg });
    throw new Error(`ubus ${object}.${method}: ${msg}`);
  }
  const [status, payload] = raw as [number, unknown];
  if (typeof status === "number" && status !== 0) {
    const err = `${UBUS_ERRORS[status] ?? `error ${status}`} [${status}]`;
    log.error("ubus error", { object, method, ms, err });
    throw new Error(`ubus ${object}.${method}: ${err}`);
  }
  log.debug("ubus ok", { object, method, ms });
  return payload ?? null;
}

async function ubusCall(object: string, method: string, params: Record<string, unknown>) {
  const token = await getUbusToken();
  const res = await fetch(`${requireRouterUrl()}/ubus`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    next: { revalidate: 0 },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "call",
      params: [token, object, method, params],
    }),
  });
  return res.json();
}

export async function adguard(path: string, method = "GET", body?: unknown) {
  warmRouterCache();
  if (method === "GET") {
    return swr(cache.ag, cache.agInflight, path, adguardTtl(path), () => adguardFetch(path, method, body));
  }
  const res = await adguardFetch(path, method, body);
  invalidateAdguardCache();
  return res;
}

async function adguardFetch(path: string, method: string, body?: unknown) {
  const base = adguardUrl();
  if (!base) return null;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (ADGUARD_USER) {
    headers["Authorization"] = `Basic ${Buffer.from(`${ADGUARD_USER}:${ADGUARD_PASS}`).toString("base64")}`;
  }
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    next: { revalidate: 0 },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) return null;
  const text = await res.text();
  try { return JSON.parse(text); } catch { return text; }
}