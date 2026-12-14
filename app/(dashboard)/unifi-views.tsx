// Read-only pages shown when the router is a UniFi console.
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { unifiClients, unifiDevices, unifiNetworks, unifiWifi } from "@/lib/unifi";

type Row = { key: string; title: string; detail: string; badge?: { label: string; ok: boolean } };

const join = (...parts: (string | number | undefined | false)[]) => parts.filter(Boolean).join(" · ");

function fmtUptime(secs?: number) {
  if (!secs) return "";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  return d > 0 ? `up ${d}d ${h}h` : `up ${h}h ${Math.floor((secs % 3600) / 60)}m`;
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
            <div key={r.key} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{r.title}</p>
                <p className="text-xs font-mono text-[var(--foreground-muted)] break-all">{r.detail}</p>
              </div>
              {r.badge && <Badge variant={r.badge.ok ? "success" : "danger"}>{r.badge.label}</Badge>}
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
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">UniFi · read-only</p>
      </div>
      {children}
    </div>
  );
}

const deviceRows = () =>
  load(async () =>
    (await unifiDevices()).map((d) => ({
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
    })),
  );

const clientRows = () =>
  load(async () =>
    (await unifiClients()).map((c) => ({
      key: c.id,
      title: c.name || c.macAddress || c.id,
      detail: join(c.ipAddress, c.macAddress, c.type?.toLowerCase()),
    })),
  );

export async function UnifiOverview({ name }: { name: string }) {
  const [devices, clients] = await Promise.all([deviceRows(), clientRows()]);
  return (
    <Page title={name}>
      <Section title="Devices" data={devices} />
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
      detail: n.vlanId != null ? `VLAN ${n.vlanId}` : "",
      badge: n.enabled != null ? { label: n.enabled ? "enabled" : "disabled", ok: n.enabled } : undefined,
    })),
  );
  return (
    <Page title="Network">
      <Section title="Networks" data={networks} />
    </Page>
  );
}

export async function UnifiWifiView() {
  const wifi = await load(async () =>
    (await unifiWifi()).map((w) => ({
      key: w.id,
      title: w.name || w.id,
      detail: join(w.securityConfiguration?.type, w.broadcastingFrequenciesGHz?.map((f) => `${f} GHz`).join(", ")),
      badge: w.enabled != null ? { label: w.enabled ? "enabled" : "disabled", ok: w.enabled } : undefined,
    })),
  );
  return (
    <Page title="WiFi">
      <Section title="Networks" data={wifi} />
    </Page>
  );
}
