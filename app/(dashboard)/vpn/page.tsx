import { VpnManager, type ConnectionView, type ProfileView } from "./vpn-manager";
import { type DeviceView, type PolicyView, type RoutingStatus } from "./routing-panel";
import { ProvidersPanel, type ProviderAccount, type ProviderAdapter } from "./providers-panel";

const BASE = process.env.VPN_API_URL || "http://192.168.2.1:8787";
const TOKEN = process.env.VPN_API_TOKEN || "";

type DaemonStatus = {
  version?: string;
  schema_version?: number;
  protocols_supported?: string[];
  routing?: string;
  note?: string;
};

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
      <StepBar steps={["Providers", "Devices & Tunnels"]} current={currentStep} />

      <ProvidersPanel
        initialAdapters={providersRes.data.adapters ?? []}
        initialAccounts={providersRes.data.accounts ?? []}
      />

      {currentStep >= 2 && (
        <VpnManager
          status={statusRes.data}
          initialProfiles={profiles}
          initialConnections={initialConnections}
          initialPolicies={policiesRes.data.policies ?? []}
          initialDevices={devicesRes.data.devices ?? []}
          providers={providersRes.data.accounts ?? []}
          error={error}
        />
      )}
    </div>
  );
}

function StepBar({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-2 text-xs">
      {steps.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const active = n === current;
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              className={[
                "flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors",
                done
                  ? "border-green-500/40 text-green-400"
                  : active
                    ? "border-indigo-500/60 text-indigo-300"
                    : "border-[var(--border)] text-[var(--foreground-muted)]",
              ].join(" ")}
            >
              <span className="font-mono">{done ? "✓" : n}</span>
              {label}
            </span>
            {n < steps.length && <span className="text-[var(--border)]">──</span>}
          </li>
        );
      })}
    </ol>
  );
}
