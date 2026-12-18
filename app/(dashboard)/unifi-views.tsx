// Full live-control pages shown when the router is a UniFi OS console.
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { authEnabled } from "@/lib/auth";
import {
  unifiClients,
  unifiDeviceDetail,
  unifiDevices,
  unifiFirewallPolicies,
  unifiFirewallZones,
  unifiNetworks,
  unifiVouchers,
  unifiVpnServers,
  unifiVpnTunnels,
  unifiWifi,
  type UnifiVoucher,
} from "@/lib/unifi";
import {
  unifiAlarms,
  unifiEvents,
  unifiLocalConfigured,
  unifiRogueAps,
  unifiSiteDpi,
  unifiTrafficRoutes,
} from "@/lib/unifi-local";
import {
  UnifiClientActions,
  UnifiDeviceActions,
  UnifiPortCycleBtn,
  UnifiToggleControl,
  UnifiVouchersPanel,
} from "./unifi-controls";

type Row = {
  key: string;
  title: string;
  detail: string;
  badge?: { label: string; ok: boolean };
  action?: React.ReactNode;
  extra?: React.ReactNode;
};

const join = (...parts: (string | number | undefined | false)[]) => parts.filter(Boolean).join(" · ");

function fmtUptime(secs?: number) {
  if (!secs) return "";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  return d > 0 ? `up ${d}d ${h}h` : `up ${h}h ${Math.floor((secs % 3600) / 60)}m`;
}

function fmtBytes(bytes = 0) {
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

// Each section loads on its own, so one unsupported endpoint does not blank the page.
async function load(rows: () => Promise<Row[]>): Promise<{ rows: Row[]; error?: string }> {
  try {
    return { rows: await rows() };
  } catch (e) {
    return { rows: [], error: e instanceof Error ? e.message : String(e) };
  }
}

function Section({ title, data }: { title: string; data: { rows: Row[]; error?: string } }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title} {data.error ? "" : `(${data.rows.length})`}</CardTitle>
      </CardHeader>
      {data.error ? (
        <p className="text-sm text-red-400">{data.error}</p>
      ) : data.rows.length === 0 ? (
        <p className="text-sm text-[var(--foreground-muted)]">Nothing reported.</p>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {data.rows.map((r) => (
            <div key={r.key} className="py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{r.title}</p>
                  <p className="text-xs font-mono text-[var(--foreground-muted)] break-all">{r.detail}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {r.badge && <Badge variant={r.badge.ok ? "success" : "danger"}>{r.badge.label}</Badge>}
                  {r.action}
                </div>
              </div>
              {r.extra}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">UniFi OS · live control</p>
      </div>
      {children}
    </div>
  );
}

const deviceRows = (requireAuth: boolean) =>
  load(async () => {
    const devs = await unifiDevices();
    return Promise.all(
      devs.map(async (d) => {
        const detail = await unifiDeviceDetail(d.id).catch(() => null);
        const poePorts = (detail?.interfaces?.ports ?? []).filter((p) => p.poe?.enabled);
        return {
          key: d.id,
          title: d.name || d.model || d.id,
          detail: join(
            d.model,
            d.ipAddress,
            fmtUptime(d.stats?.uptimeSec),
            d.stats?.cpuUtilizationPct != null && `CPU ${Math.round(d.stats.cpuUtilizationPct)}%`,
            d.stats?.memoryUtilizationPct != null && `mem ${Math.round(d.stats.memoryUtilizationPct)}%`,
          ),
          badge: d.state ? { label: d.state.toLowerCase(), ok: d.state === "ONLINE" } : undefined,
          action: <UnifiDeviceActions id={d.id} label={d.name || d.model || d.id} requireAuth={requireAuth} />,
          extra: poePorts.length > 0 ? (
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[10px] uppercase tracking-wider text-[var(--foreground-muted)] mr-1">PoE Ports:</span>
              {poePorts.map((p) => (
                <UnifiPortCycleBtn
                  key={p.idx}
                  deviceId={d.id}
                  deviceName={d.name || d.model || d.id}
                  portIdx={p.idx}
                  speedMbps={p.speedMbps}
                  poePower={p.poe?.power}
                />
              ))}
            </div>
          ) : undefined,
        };
      }),
    );
  });

const clientRows = () =>
  load(async () =>
    (await unifiClients()).map((c) => ({
      key: c.id,
      title: c.name || c.macAddress || c.id,
      detail: join(c.ipAddress, c.macAddress, c.type?.toLowerCase()),
      action: <UnifiClientActions id={c.id} label={c.name || c.macAddress || c.id} />,
    })),
  );

export async function UnifiOverview({ name }: { name: string }) {
  const requireAuth = authEnabled();
  const [devices, clients] = await Promise.all([deviceRows(requireAuth), clientRows()]);
  return (
    <Page title={name}>
      <Section title="Devices & PoE Ports" data={devices} />
      <Section title="Clients" data={clients} />
    </Page>
  );
}

export async function UnifiClients() {
  return (
    <Page title="Clients">
      <Section title="Connected clients" data={await clientRows()} />
    </Page>
  );
}

export async function UnifiNetworkView() {
  const networks = await load(async () =>
    (await unifiNetworks()).map((n) => ({
      key: n.id,
      title: n.name || n.id,
      detail: n.vlanId != null ? `VLAN ${n.vlanId}` : "Default network",
      action:
        n.enabled != null ? (
          <UnifiToggleControl id={n.id} label={n.name || n.id} enabled={n.enabled} kind="network" />
        ) : undefined,
    })),
  );
  return (
    <Page title="Network">
      <Section title="Networks" data={networks} />
    </Page>
  );
}

export async function UnifiWifiView() {
  const [wifis, vouchersRes, rfRes] = await Promise.all([
    load(async () =>
      (await unifiWifi()).map((w) => ({
        key: w.id,
        title: w.name || w.id,
        detail: join(
          w.securityConfiguration?.type,
          w.broadcastingFrequenciesGHz?.length ? w.broadcastingFrequenciesGHz.map((b) => `${b} GHz`).join(", ") : "",
        ),
        action:
          w.enabled != null ? (
            <UnifiToggleControl id={w.id} label={w.name || w.id} enabled={w.enabled} kind="wifi" />
          ) : undefined,
      })),
    ),
    unifiVouchers()
      .then((list) => ({ list, error: undefined as string | undefined }))
      .catch((e) => ({ list: [] as UnifiVoucher[], error: e instanceof Error ? e.message : String(e) })),
    unifiLocalConfigured()
      ? load(async () =>
          (await unifiRogueAps()).slice(0, 30).map((ap) => ({
            key: ap.bssid,
            title: ap.essid || "(hidden SSID)",
            detail: join(ap.bssid, ap.channel && `ch ${ap.channel}`, ap.rssi && `${ap.rssi} dBm`, ap.security),
          })),
        )
      : Promise.resolve(null),
  ]);

  return (
    <Page title="WiFi">
      <Section title="WiFi broadcasts" data={wifis} />
      <Card>
        <CardHeader>
          <CardTitle>Guest WiFi Vouchers ({vouchersRes.list.length})</CardTitle>
        </CardHeader>
        <UnifiVouchersPanel initialVouchers={vouchersRes.list} error={vouchersRes.error} />
      </Card>
      {rfRes && <Section title="RF Environment / Nearby APs" data={rfRes} />}
    </Page>
  );
}

export async function UnifiFirewallView() {
  const [zones, policies] = await Promise.all([
    load(async () =>
      (await unifiFirewallZones()).map((z) => ({
        key: z.id,
        title: z.name || z.id,
        detail: `${z.networkIds?.length ?? 0} network(s)`,
      })),
    ),
    load(async () =>
      (await unifiFirewallPolicies()).map((p) => ({
        key: p.id,
        title: p.name || p.id,
        detail: join(p.action?.type, p.source?.zoneId && `from ${p.source.zoneId}`, p.destination?.zoneId && `to ${p.destination.zoneId}`),
        action:
          p.enabled != null ? (
            <UnifiToggleControl id={p.id} label={p.name || p.id} enabled={p.enabled} kind="firewall_policy" />
          ) : undefined,
      })),
    ),
  ]);
  return (
    <Page title="Firewall">
      <Section title="Firewall zones" data={zones} />
      <Section title="Firewall policies" data={policies} />
    </Page>
  );
}

export async function UnifiVpnView() {
  const [servers, tunnels, routes] = await Promise.all([
    load(async () =>
      (await unifiVpnServers()).map((s) => ({
        key: s.id,
        title: s.name || s.id,
        detail: s.type || "VPN server",
        badge: s.enabled != null ? { label: s.enabled ? "enabled" : "disabled", ok: s.enabled } : undefined,
      })),
    ),
    load(async () =>
      (await unifiVpnTunnels()).map((t) => ({
        key: t.id,
        title: t.name || t.id,
        detail: join(t.type, t.status),
        badge: t.enabled != null ? { label: t.enabled ? "enabled" : "disabled", ok: t.enabled } : undefined,
      })),
    ),
    unifiLocalConfigured()
      ? load(async () =>
          (await unifiTrafficRoutes()).map((r) => ({
            key: r._id,
            title: r.description || r._id,
            detail: join(r.matching_target, r.network_id && `net ${r.network_id}`),
            action:
              r.enabled != null ? (
                <UnifiToggleControl id={r._id} label={r.description || r._id} enabled={r.enabled} kind="traffic_route" />
              ) : undefined,
          })),
        )
      : Promise.resolve({
          rows: [],
          error: "Set UNIFI_USER and UNIFI_PASS in .env to view & toggle UniFi Traffic Routes.",
        }),
  ]);
  return (
    <Page title="VPN & Traffic Routes">
      <Section title="VPN servers" data={servers} />
      <Section title="Site-to-site tunnels" data={tunnels} />
      <Section title="Traffic routes" data={routes} />
    </Page>
  );
}

export async function UnifiLogsView() {
  if (!unifiLocalConfigured()) {
    return (
      <Page title="Activity & DPI">
        <Card>
          <p className="text-sm text-[var(--foreground-muted)]">
            Set <span className="font-mono text-[var(--foreground)]">UNIFI_USER</span> and{" "}
            <span className="font-mono text-[var(--foreground)]">UNIFI_PASS</span> in <span className="font-mono">.env</span>{" "}
            to enable UniFi OS Events, Alarms, and DPI traffic stats.
          </p>
        </Card>
      </Page>
    );
  }

  const [alarms, events, dpi] = await Promise.all([
    load(async () =>
      (await unifiAlarms()).slice(0, 25).map((a) => ({
        key: a._id,
        title: a.msg || a.key || a._id,
        detail: a.time ? new Date(a.time).toLocaleString() : "",
      })),
    ),
    load(async () =>
      (await unifiEvents(50)).map((e) => ({
        key: e._id,
        title: e.msg || e.key || e._id,
        detail: join(e.subsystem, e.time ? new Date(e.time).toLocaleString() : ""),
      })),
    ),
    load(async () =>
      (await unifiSiteDpi())
        .sort((a, b) => ((b.rx_bytes ?? 0) + (b.tx_bytes ?? 0)) - ((a.rx_bytes ?? 0) + (a.tx_bytes ?? 0)))
        .slice(0, 20)
        .map((d, i) => ({
          key: `${d.cat ?? i}`,
          title: `Category #${d.cat ?? i}`,
          detail: `Rx ${fmtBytes(d.rx_bytes)} · Tx ${fmtBytes(d.tx_bytes)}`,
        })),
    ),
  ]);

  return (
    <Page title="Activity & DPI">
      <Section title="Active alarms" data={alarms} />
      <Section title="DPI traffic by category" data={dpi} />
      <Section title="Recent events" data={events} />
    </Page>
  );
}
