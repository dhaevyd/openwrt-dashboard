// Full read + write client for the official UniFi Network Integration API v1.
import https from "node:https";

export type UnifiDevice = {
  id: string; name?: string; model?: string; macAddress?: string; ipAddress?: string;
  state?: string; features?: string[] | Record<string, unknown>;
};
export type UnifiDeviceStats = { uptimeSec?: number; cpuUtilizationPct?: number; memoryUtilizationPct?: number };
export type UnifiClient = {
  id: string; type?: string; name?: string; ipAddress?: string; macAddress?: string;
  connectedAt?: string; uplinkDeviceId?: string;
};
export type UnifiNetwork = { id: string; name?: string; enabled?: boolean; vlanId?: number };
export type UnifiWifi = {
  id: string; name?: string; enabled?: boolean;
  securityConfiguration?: { type?: string };
  broadcastingFrequenciesGHz?: (number | string)[];
};
export type UnifiFirewallZone = { id: string; name?: string; networkIds?: string[] };
export type UnifiFirewallPolicy = {
  id: string; name?: string; enabled?: boolean; action?: { type?: string };
  source?: { zoneId?: string }; destination?: { zoneId?: string };
};
export type UnifiVoucher = {
  id: string; code?: string; name?: string; timeLimitMinutes?: number;
  authorizedGuestLimit?: number; authorizedGuestCount?: number; expired?: boolean;
};
export type UnifiVpnServer = { id: string; name?: string; type?: string; enabled?: boolean };
export type UnifiVpnTunnel = { id: string; name?: string; type?: string; enabled?: boolean; status?: string };
export type UnifiPort = {
  idx: number; state?: string; speedMbps?: number;
  poe?: { enabled?: boolean; state?: string; power?: number };
};
export type UnifiDeviceDetail = UnifiDevice & {
  interfaces?: { ports?: UnifiPort[] };
};

function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const key = process.env.UNIFI_API_KEY || "";
  if (!key) return Promise.reject(new Error("UNIFI_API_KEY is not set. Create one in UniFi Network under Integrations."));
  const host = new URL((process.env.ROUTER_URL || "").trim()).host;
  const payload = body !== undefined ? JSON.stringify(body) : undefined;

  return new Promise((resolve, reject) => {
    const req = https.request(
      `https://${host}/proxy/network/integration/v1${path}`,
      {
        method,
        headers: {
          "X-API-KEY": key,
          Accept: "application/json",
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        },
        // Consoles ship self-signed certificates.
        rejectUnauthorized: process.env.UNIFI_VERIFY_TLS === "true",
        timeout: 10_000,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          const code = res.statusCode ?? 0;
          if (code < 200 || code >= 300) {
            return reject(new Error(`UniFi API ${method} ${path} returned ${code}${text ? `: ${text.slice(0, 160)}` : ""}`));
          }
          if (!text.trim()) return resolve(undefined as T);
          try {
            resolve(JSON.parse(text) as T);
          } catch {
            reject(new Error(`UniFi API ${path} returned invalid JSON`));
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`UniFi API ${path} timed out`)));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function list<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  // Bounded so a misbehaving console cannot loop us forever.
  for (let page = 0; page < 50; page++) {
    const res = await request<{ data?: T[]; totalCount?: number }>(`${path}?offset=${out.length}&limit=200`);
    const data = res?.data ?? [];
    out.push(...data);
    if (data.length === 0 || out.length >= (res?.totalCount ?? out.length)) break;
  }
  return out;
}

async function siteId(): Promise<string> {
  const sites = await list<{ id: string; name?: string; internalReference?: string }>("/sites");
  const want = process.env.UNIFI_SITE || "default";
  const site = sites.find((s) => s.internalReference === want || s.name === want || s.id === want) ?? sites[0];
  if (!site) throw new Error("The UniFi console reports no sites");
  return site.id;
}

// ── Read endpoints ────────────────────────────────────────────────────────────

export async function unifiDevices() {
  const site = await siteId();
  const devices = await list<UnifiDevice>(`/sites/${site}/devices`);
  return Promise.all(
    devices.map(async (d) => ({
      ...d,
      stats: await request<UnifiDeviceStats>(`/sites/${site}/devices/${d.id}/statistics/latest`).catch(() => null),
    })),
  );
}

export const unifiClients = async () => list<UnifiClient>(`/sites/${await siteId()}/clients`);
export const unifiNetworks = async () => list<UnifiNetwork>(`/sites/${await siteId()}/networks`);
export const unifiWifi = async () => list<UnifiWifi>(`/sites/${await siteId()}/wifi/broadcasts`);
export const unifiFirewallZones = async () => list<UnifiFirewallZone>(`/sites/${await siteId()}/firewall/zones`);
export const unifiFirewallPolicies = async () => list<UnifiFirewallPolicy>(`/sites/${await siteId()}/firewall/policies`);
export const unifiVouchers = async () => list<UnifiVoucher>(`/sites/${await siteId()}/hotspot/vouchers`);
export const unifiVpnServers = async () => list<UnifiVpnServer>(`/sites/${await siteId()}/vpn/servers`);
export const unifiVpnTunnels = async () => list<UnifiVpnTunnel>(`/sites/${await siteId()}/vpn/site-to-site-tunnels`);
export async function unifiDeviceDetail(deviceId: string) {
  const site = await siteId();
  return request<UnifiDeviceDetail>(`/sites/${site}/devices/${encodeURIComponent(deviceId)}`);
}

// ── Write / Control endpoints ─────────────────────────────────────────────────

export async function unifiRestartDevice(deviceId: string) {
  const site = await siteId();
  return request(`/sites/${site}/devices/${encodeURIComponent(deviceId)}/actions`, "POST", { action: "RESTART" });
}

export async function unifiPortCycle(deviceId: string, portIdx: number) {
  const site = await siteId();
  return request(
    `/sites/${site}/devices/${encodeURIComponent(deviceId)}/interfaces/ports/${portIdx}/actions`,
    "POST",
    { action: "POWER_CYCLE" },
  );
}

export type UnifiClientAction = "RECONNECT" | "BLOCK" | "UNBLOCK" | "AUTHORIZE_GUEST_ACCESS" | "UNAUTHORIZE_GUEST_ACCESS";

export async function unifiClientAction(clientId: string, action: UnifiClientAction) {
  const site = await siteId();
  return request(`/sites/${site}/clients/${encodeURIComponent(clientId)}/actions`, "POST", { action });
}

export async function unifiSetWifiEnabled(wifiId: string, enabled: boolean) {
  const site = await siteId();
  const current = await request<Record<string, unknown>>(`/sites/${site}/wifi/broadcasts/${encodeURIComponent(wifiId)}`);
  return request(`/sites/${site}/wifi/broadcasts/${encodeURIComponent(wifiId)}`, "PUT", { ...current, enabled });
}

export async function unifiSetNetworkEnabled(networkId: string, enabled: boolean) {
  const site = await siteId();
  const current = await request<Record<string, unknown>>(`/sites/${site}/networks/${encodeURIComponent(networkId)}`);
  return request(`/sites/${site}/networks/${encodeURIComponent(networkId)}`, "PUT", { ...current, enabled });
}

export async function unifiCreateVoucher(opts: { name?: string; timeLimitMinutes: number; count?: number }) {
  const site = await siteId();
  return request(`/sites/${site}/hotspot/vouchers`, "POST", {
    name: opts.name || "Guest",
    timeLimitMinutes: opts.timeLimitMinutes,
    count: opts.count ?? 1,
  });
}

export async function unifiDeleteVoucher(voucherId: string) {
  const site = await siteId();
  return request(`/sites/${site}/hotspot/vouchers/${encodeURIComponent(voucherId)}`, "DELETE");
}

export async function unifiSetFirewallPolicyEnabled(policyId: string, enabled: boolean) {
  const site = await siteId();
  const current = await request<Record<string, unknown>>(`/sites/${site}/firewall/policies/${encodeURIComponent(policyId)}`);
  return request(`/sites/${site}/firewall/policies/${encodeURIComponent(policyId)}`, "PUT", { ...current, enabled });
}
