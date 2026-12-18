// Read-only client for the official UniFi Network integration API.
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

function get<T>(path: string): Promise<T> {
  const key = process.env.UNIFI_API_KEY || "";
  if (!key) return Promise.reject(new Error("UNIFI_API_KEY is not set. Create one in UniFi Network under Integrations."));
  const host = new URL((process.env.ROUTER_URL || "").trim()).host;

  return new Promise((resolve, reject) => {
    const req = https.request(
      `https://${host}/proxy/network/integration/v1${path}`,
      {
        headers: { "X-API-KEY": key, Accept: "application/json" },
        // Consoles ship self-signed certificates.
        rejectUnauthorized: process.env.UNIFI_VERIFY_TLS === "true",
        timeout: 10_000,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          if (res.statusCode !== 200) return reject(new Error(`UniFi API ${path} returned ${res.statusCode}`));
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
    req.end();
  });
}

async function list<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  // Bounded so a misbehaving console cannot loop us forever.
  for (let page = 0; page < 50; page++) {
    const res = await get<{ data?: T[]; totalCount?: number }>(`${path}?offset=${out.length}&limit=200`);
    const data = res.data ?? [];
    out.push(...data);
    if (data.length === 0 || out.length >= (res.totalCount ?? out.length)) break;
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

export async function unifiDevices() {
  const site = await siteId();
  const devices = await list<UnifiDevice>(`/sites/${site}/devices`);
  return Promise.all(
    devices.map(async (d) => ({
      ...d,
      stats: await get<UnifiDeviceStats>(`/sites/${site}/devices/${d.id}/statistics/latest`).catch(() => null),
    })),
  );
}

export const unifiClients = async () => list<UnifiClient>(`/sites/${await siteId()}/clients`);
export const unifiNetworks = async () => list<UnifiNetwork>(`/sites/${await siteId()}/networks`);
export const unifiWifi = async () => list<UnifiWifi>(`/sites/${await siteId()}/wifi/broadcasts`);
