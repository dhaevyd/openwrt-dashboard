// Local UniFi OS Controller session client (for features not exposed in Integration API v1:
// DPI traffic stats, Events/Alarms, RF/Rogue AP environment, and Traffic Routes).
// Requires UNIFI_USER + UNIFI_PASS (a local admin account on the UniFi console).
import https from "node:https";

type Session = { cookie: string; csrf: string; exp: number };
let cachedSession: Session | null = null;

export function unifiLocalConfigured(): boolean {
  return Boolean((process.env.UNIFI_USER || "").trim() && process.env.UNIFI_PASS && (process.env.ROUTER_URL || "").trim());
}

function unifiHost(): string {
  return new URL((process.env.ROUTER_URL || "").trim()).host;
}

function siteName(): string {
  return (process.env.UNIFI_SITE || "default").trim() || "default";
}

function rawReq(
  path: string,
  method: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; text: string }> {
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = https.request(
      `https://${unifiHost()}${path}`,
      {
        method,
        headers: {
          Accept: "application/json",
          ...(payload ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(payload)) } : {}),
          ...headers,
        },
        rejectUnauthorized: process.env.UNIFI_VERIFY_TLS === "true",
        timeout: 10_000,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`UniFi local API ${path} timed out`)));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function login(): Promise<Session> {
  if (cachedSession && Date.now() < cachedSession.exp) return cachedSession;
  const username = (process.env.UNIFI_USER || "").trim();
  const password = process.env.UNIFI_PASS || "";
  if (!username || !password) {
    throw new Error("Set UNIFI_USER and UNIFI_PASS in .env to enable local UniFi controller features (DPI, Logs, RF Scan, Traffic Routes).");
  }

  const res = await rawReq("/api/auth/login", "POST", {}, { username, password, rememberMe: true });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`UniFi local login failed (${res.status})`);
  }
  const setCookies = res.headers["set-cookie"] ?? [];
  const cookie = (Array.isArray(setCookies) ? setCookies : [setCookies])
    .map((c) => c.split(";")[0])
    .filter(Boolean)
    .join("; ");
  const csrf = String(res.headers["x-csrf-token"] ?? "");
  cachedSession = { cookie, csrf, exp: Date.now() + 20 * 60_000 };
  return cachedSession;
}

async function localApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let sess = await login();
  let res = await rawReq(path, method, { Cookie: sess.cookie, ...(sess.csrf ? { "X-CSRF-Token": sess.csrf } : {}) }, body);
  if (res.status === 401 || res.status === 403) {
    cachedSession = null;
    sess = await login();
    res = await rawReq(path, method, { Cookie: sess.cookie, ...(sess.csrf ? { "X-CSRF-Token": sess.csrf } : {}) }, body);
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`UniFi local ${method} ${path} returned ${res.status}`);
  }
  if (!res.text.trim()) return undefined as T;
  return JSON.parse(res.text) as T;
}

export type UnifiDpiEntry = { cat?: number; app?: number; rx_bytes?: number; tx_bytes?: number };
export type UnifiEvent = { _id: string; key?: string; msg?: string; time?: number; subsystem?: string };
export type UnifiAlarm = { _id: string; key?: string; msg?: string; time?: number; archived?: boolean };
export type UnifiRogueAp = { bssid: string; essid?: string; channel?: number; rssi?: number; security?: string; band?: string };
export type UnifiTrafficRoute = {
  _id: string; description?: string; enabled?: boolean;
  matching_target?: string; network_id?: string;
};

export async function unifiSiteDpi(): Promise<UnifiDpiEntry[]> {
  const res = await localApi<{ data?: { by_cat?: UnifiDpiEntry[] }[] }>(
    `/proxy/network/api/s/${siteName()}/stat/sitedpi`,
    "POST",
    { type: "by_cat" },
  );
  return res?.data?.[0]?.by_cat ?? [];
}

export async function unifiEvents(limit = 100): Promise<UnifiEvent[]> {
  const res = await localApi<{ data?: UnifiEvent[] }>(
    `/proxy/network/api/s/${siteName()}/stat/event?_limit=${limit}`,
  );
  return res?.data ?? [];
}

export async function unifiAlarms(): Promise<UnifiAlarm[]> {
  const res = await localApi<{ data?: UnifiAlarm[] }>(`/proxy/network/api/s/${siteName()}/stat/alarm`);
  return (res?.data ?? []).filter((a) => !a.archived);
}

export async function unifiRogueAps(): Promise<UnifiRogueAp[]> {
  const res = await localApi<{ data?: UnifiRogueAp[] }>(`/proxy/network/api/s/${siteName()}/stat/rogueap`);
  return res?.data ?? [];
}

export async function unifiTrafficRoutes(): Promise<UnifiTrafficRoute[]> {
  return (await localApi<UnifiTrafficRoute[]>(`/proxy/network/v2/api/site/${siteName()}/trafficroutes`)) ?? [];
}

export async function unifiSetTrafficRouteEnabled(routeId: string, enabled: boolean) {
  const routes = await unifiTrafficRoutes();
  const cur = routes.find((r) => r._id === routeId);
  if (!cur) throw new Error("Traffic route not found");
  return localApi(
    `/proxy/network/v2/api/site/${siteName()}/trafficroutes/${encodeURIComponent(routeId)}`,
    "PUT",
    { ...cur, enabled },
  );
}
