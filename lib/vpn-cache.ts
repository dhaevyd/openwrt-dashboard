import { vpnApiBase } from "./vpn-agent";

type Entry = { t: number; v: unknown };
type VpnCacheState = {
  data: Map<string, Entry>;
  inflight: Map<string, Promise<unknown>>;
  warmed: boolean;
};

const g = globalThis as typeof globalThis & { __d4rkVpnCache?: VpnCacheState };
const state: VpnCacheState = (g.__d4rkVpnCache ??= {
  data: new Map(),
  inflight: new Map(),
  warmed: false,
});

const FRESH_MS = 6_000;
const STALE_MS = 90_000;

export function invalidateVpnCache(): void {
  state.data.clear();
}

async function fetchDaemon<T>(path: string): Promise<{ data?: T; error?: string }> {
  const token = process.env.VPN_API_TOKEN || "";
  const base = vpnApiBase();
  if (!token) return { error: "VPN_API_TOKEN is not configured in the dashboard .env" };
  if (!base) return { error: "ROUTER_URL (or VPN_API_URL) is not set" };
  try {
    const res = await fetch(`${base}/api/v1/vpn/${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { error: `VPN manager returned ${res.status}` };
    return { data: (await res.json()) as T };
  } catch (e) {
    return { error: `VPN manager unreachable: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export async function vpnDaemonGet<T>(path: string, fallback: T): Promise<{ data: T; error?: string }> {
  warmVpnCache();
  const now = Date.now();
  const hit = state.data.get(path);
  const age = hit ? now - hit.t : Infinity;

  if (hit && age < FRESH_MS) return { data: hit.v as T };

  const run = () => {
    const pending = state.inflight.get(path);
    if (pending) return pending as Promise<{ data: T; error?: string }>;
    const p = fetchDaemon<T>(path)
      .then((res) => {
        if (res.data !== undefined) {
          state.data.set(path, { t: Date.now(), v: res.data });
          return { data: res.data };
        }
        return { data: fallback, error: res.error };
      })
      .finally(() => state.inflight.delete(path));
    state.inflight.set(path, p);
    return p;
  };

  if (hit && age < STALE_MS) {
    run().catch(() => {});
    return { data: hit.v as T };
  }

  return run();
}

export function warmVpnCache(): void {
  if (state.warmed || !process.env.VPN_API_TOKEN || !vpnApiBase() || process.env.NEXT_PHASE === "phase-production-build") {
    return;
  }
  state.warmed = true;
  const pass = () => {
    void Promise.allSettled([
      vpnDaemonGet("status", {}),
      vpnDaemonGet("profiles", { profiles: [] }),
      vpnDaemonGet("connections", { connections: [] }),
      vpnDaemonGet("policies", { policies: [] }),
      vpnDaemonGet("devices", { devices: [] }),
      vpnDaemonGet("providers", { adapters: [], accounts: [] }),
    ]);
  };
  const boot = setTimeout(pass, 400);
  boot.unref?.();
  const periodic = setInterval(pass, 55_000);
  periodic.unref?.();
}
