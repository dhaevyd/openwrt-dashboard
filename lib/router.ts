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

// Short-lived AdGuard cache for expensive endpoints (see adguard()).
const AG_CACHE_TTL = 45_000;
const AG_CACHE_PATHS = new Set(["/control/stats"]);
const agCache = new Map<string, { t: number; v: unknown }>();
const agInflight = new Map<string, Promise<unknown>>();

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
  // AdGuard /control/stats is very slow on the router (~11s). Cache GETs of it
  // for a short TTL so page navigation + client polling don't block on it.
  if (method === "GET" && AG_CACHE_PATHS.has(path)) {
    const hit = agCache.get(path);
    if (hit && Date.now() - hit.t < AG_CACHE_TTL) return hit.v;
    const pending = agInflight.get(path);
    if (pending) return pending;
    const p = adguardFetch(path, method, body)
      .then((v) => {
        agCache.set(path, { t: Date.now(), v });
        return v;
      })
      .finally(() => agInflight.delete(path));
    agInflight.set(path, p);
    return p;
  }
  return adguardFetch(path, method, body);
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