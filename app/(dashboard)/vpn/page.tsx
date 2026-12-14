import { getPlatform } from "@/lib/platform";
import { VpnManager, type ConnectionView, type ProfileView } from "./vpn-manager";
import { type DeviceView, type PolicyView, type RoutingStatus } from "./routing-panel";
import { ProvidersPanel, type ProviderAccount, type ProviderAdapter } from "./providers-panel";
import { VpnRefresh } from "./vpn-refresh";
import { VpnAgentControls } from "./vpn-agent-controls";
import { vpnApiBase } from "@/lib/vpn-agent";
import { markOnline } from "@/lib/presence";
import { authEnabled } from "@/lib/auth";

// Never prerender: router/agent data must be fetched at request time.
export const dynamic = "force-dynamic";

const BASE = vpnApiBase();
const DASHBOARD_AUTH_ON = authEnabled();
const TOKEN = process.env.VPN_API_TOKEN || "";

type DaemonStatus = {
  version?: string;
  schema_version?: number;
  protocols_supported?: string[];
  routing?: string;
  note?: string;
};

// Protocols the router can actually carry (installed netifd handlers), each
// with its own pill colour.
const SUPPORTED_PROTOCOLS: { name: string; className: string }[] = [
  { name: "wireguard", className: "bg-green-500/10 text-green-400 border-green-500/25" },
  { name: "openvpn", className: "bg-orange-500/10 text-orange-400 border-orange-500/25" },
  { name: "pptp", className: "bg-sky-500/10 text-sky-400 border-sky-500/25" },
  { name: "pppoe", className: "bg-purple-500/10 text-purple-400 border-purple-500/25" },
  { name: "pppoa", className: "bg-pink-500/10 text-pink-400 border-pink-500/25" },
  { name: "ppp", className: "bg-teal-500/10 text-teal-400 border-teal-500/25" },
];

async function daemon<T>(path: string, fallback: T): Promise<{ data: T; error?: string }> {
  if (!TOKEN) return { data: fallback, error: "VPN_API_TOKEN is not configured in the dashboard .env" };
  try {
    const res = await fetch(`${BASE}/api/v1/vpn/${path}`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { data: fallback, error: `VPN manager returned ${res.status}` };
    return { data: (await res.json()) as T };
  } catch (e) {
    return { data: fallback, error: `VPN manager unreachable: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export default async function VpnPage() {
  if ((await getPlatform()) === "unifi") return <p className="text-sm text-[var(--foreground-muted)]">VPN management is not available on UniFi yet.</p>;

  const [statusRes, profilesRes, connsRes, policiesRes, devicesRes, providersRes] = await Promise.all([
    daemon<DaemonStatus>("status", {}),
    daemon<{ profiles: ProfileView[] }>("profiles", { profiles: [] }),
    daemon<{ connections: ConnectionView[] }>("connections", { connections: [] }),
    daemon<{ policies: PolicyView[] }>("policies", { policies: [] }),
    daemon<{ devices: DeviceView[] }>("devices", { devices: [] }),
    daemon<{ adapters: ProviderAdapter[]; accounts: ProviderAccount[] }>("providers", { adapters: [], accounts: [] }),
  ]);

  const error = statusRes.error ?? profilesRes.error ?? connsRes.error ?? policiesRes.error;

  // Live per-profile status for the first paint
  const profiles = profilesRes.data.profiles ?? [];
  const devices = await markOnline(devicesRes.data.devices ?? []);
  const live = await Promise.all(
    profiles.map(async (p) => {
      const res = await daemon<ConnectionView>(`profiles/${p.id}/status`, {
        id: `conn_${p.id}`,
        profile_id: p.id,
        interface: p.interface,
        state: "down",
        updated_at: "",
      });
      return res.data;
    }),
  );
  const initialConnections = live.length > 0 ? live : (connsRes.data.connections ?? []);

  const providerCount = (providersRes.data.accounts ?? []).length;
  const currentStep = providerCount === 0 ? 1 : 2;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div>
          <h1 className="text-2xl font-semibold">VPN</h1>
          <p className="text-sm text-[var(--foreground-muted)] mt-0.5">
            WireGuard and OpenVPN tunnels · per-device policy routing · pbr
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {SUPPORTED_PROTOCOLS.map((proto) => (
            <span
              key={proto.name}
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${proto.className}`}
            >
              {proto.name}
            </span>
          ))}
          <VpnRefresh />
        </div>
      </div>

      {/* Agent lifecycle — dashboard owns deploy/remove and compatibility checks */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <span className="text-xs font-mono text-[var(--foreground-muted)]">AGENT</span>
          <h2 className="text-lg font-semibold">vpn-manager daemon</h2>
        </div>
        <VpnAgentControls requireDashboardAuth={DASHBOARD_AUTH_ON} />
      </div>

      <ProvidersPanel
        initialAdapters={providersRes.data.adapters ?? []}
        initialAccounts={providersRes.data.accounts ?? []}
        requireDashboardAuth={DASHBOARD_AUTH_ON}
      />

      {currentStep >= 2 && (
        <VpnManager
          initialProfiles={profiles}
          initialConnections={initialConnections}
          initialPolicies={policiesRes.data.policies ?? []}
          initialDevices={devices}
          providers={providersRes.data.accounts ?? []}
          error={error}
          requireDashboardAuth={DASHBOARD_AUTH_ON}
        />
      )}
    </div>
  );
}

