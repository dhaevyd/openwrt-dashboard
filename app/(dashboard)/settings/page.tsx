import { ubus, routerUrl, adguardUrl } from "@/lib/router";
import { routerHost } from "@/lib/vpn-agent";
import { getDashboardSettings } from "@/lib/settings";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Settings, KeyRound, Layers, Globe, Package, HardDrive, Router } from "lucide-react";
import { RebootButton } from "./reboot-button";
import { PasswordForm } from "./password-form";
import { ServiceList } from "./service-list";
import { TimezonePicker } from "./timezone-picker";
import { PackageList } from "./package-list";
import { DashboardNameForm } from "./dashboard-name-form";
import { DashboardCredentialsForm } from "./dashboard-credentials-form";
import { MobilePairingPanel } from "./mobile-pairing-card";
import { SettingsTabs } from "./settings-tabs";
import { authEnabled, getAuthUser, usesEnvCredentials } from "@/lib/auth";
import { listMobileDevices } from "@/lib/mobile-auth";

type ProcdServices = Record<string, { instances?: Record<string, { running?: boolean }> }>;

export default async function SettingsPage() {
  const { name: dashboardName } = await getDashboardSettings();
  const appUsername = await getAuthUser();
  const showAuthSettings = authEnabled();
  const envManagedAuth = usesEnvCredentials();
  const sshHost = routerHost() || "<router-ip>";
  const [pairedDevices, board, services, timezones, currentTzResult, packageResult, procdRaw] = await Promise.all([
    listMobileDevices().catch(() => []),
    ubus("system", "board").catch(() => null),
    ubus("rc", "list", {}).catch(() => null),
    ubus("luci", "getTimezones", {}).catch(() => null),
    ubus("uci", "get", { config: "system", section: "@system[0]", option: "timezone" }).catch(() => null),
    ubus("rpc-sys", "packagelist", {}).catch(() => null),
    ubus("service", "list", {}).catch(() => null),
  ]);

  const currentTz: string = currentTzResult?.value ?? "UTC";

  // luci.getTimezones returns { zonename: { tzstring: "UTC offset" } } — flatten to { zonename: tzstring }
  const timezoneMap: Record<string, string> = {};
  for (const [name, val] of Object.entries(timezones ?? {})) {
    const v = val as string | { tzstring?: string };
    timezoneMap[name] = typeof v === "string" ? v : (v?.tzstring ?? name);
  }

  // rc list doesn't report "running" (AdGuard Home is one example), so ask procd.
  //  - procd lists the service and an instance is running -> running
  //  - procd answered but doesn't list the service        -> stopped
  //  - procd call failed (permissions, etc.)              -> unknown ("—")
  const procdLoaded = procdRaw !== null && typeof procdRaw === "object";
  const procd = (procdRaw ?? {}) as ProcdServices;
  function procdRunning(name: string): boolean | undefined {
    if (!procdLoaded) return undefined;
    const key = Object.keys(procd).find((k) => k.toLowerCase() === name.toLowerCase());
    if (!key) return false;
    return Object.values(procd[key]?.instances ?? {}).some((i) => i.running === true);
  }

  const serviceList = Object.entries(services ?? {})
    .map(([name, s]) => {
      const svc = (s ?? {}) as { running?: boolean };
      return { name, ...svc, running: svc.running ?? procdRunning(name) };
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .sort((a: any, b: any) => a.name.localeCompare(b.name));

  const packageCount = packageResult?.packages ? Object.keys(packageResult.packages).length : 0;

  const generalTab = (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Router Info */}
        <Card>
          <CardHeader>
            <CardTitle>Router Connection</CardTitle>
            <Settings className="w-4 h-4 text-[var(--foreground-muted)]" />
          </CardHeader>
          <div className="space-y-3 text-sm">
            {[
              ["Router URL", routerUrl() || "Not set"],
              ["AdGuard URL", adguardUrl() || "Not set"],
              ["Model", board?.model ?? "—"],
              ["Firmware", board?.release?.description ?? "—"],
              ["Kernel", board?.kernel ?? "—"],
            ].map(([key, val]) => (
              <div key={key} className="flex items-center justify-between gap-2">
                <span className="text-[var(--foreground-muted)] text-xs shrink-0">{key}</span>
                <span className="font-mono text-xs bg-[var(--nav-hover)] px-2 py-1 rounded truncate">{val}</span>
              </div>
            ))}
          </div>
        </Card>

        {/* Dashboard + System Actions */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Dashboard</CardTitle>
              <Router className="w-4 h-4 text-[var(--foreground-muted)]" />
            </CardHeader>
            <DashboardNameForm initialName={dashboardName} />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>System Actions</CardTitle>
            </CardHeader>
            <RebootButton requireDashboardAuth={showAuthSettings} />
          </Card>
        </div>
      </div>

      {/* Timezone */}
      {Object.keys(timezoneMap).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Timezone</CardTitle>
            <Globe className="w-4 h-4 text-[var(--foreground-muted)]" />
          </CardHeader>
          <TimezonePicker timezones={timezoneMap} currentTz={currentTz} />
        </Card>
      )}

      {/* Firmware Upgrade */}
      <Card>
        <CardHeader>
          <CardTitle>Firmware Upgrade</CardTitle>
          <HardDrive className="w-4 h-4 text-[var(--foreground-muted)]" />
        </CardHeader>
        <div className="space-y-4 text-sm">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-amber-300 text-xs space-y-1">
            <p className="font-semibold">Flashing firmware via the web UI is not supported.</p>
            <p className="text-amber-400/70">Use SSH to perform a sysupgrade safely.</p>
          </div>

          <div className="space-y-2">
            <p className="text-xs text-[var(--foreground-muted)]">Current firmware</p>
            <code className="block font-mono text-xs bg-black/20 px-3 py-2 rounded-lg">
              {board?.release?.description ?? "—"}
            </code>
          </div>

          <div className="space-y-2">
            <p className="text-xs text-[var(--foreground-muted)]">How to upgrade via SSH</p>
            <div className="rounded-lg bg-black/30 border border-[var(--border)] p-3 space-y-1.5 font-mono text-xs text-green-300">
              <p><span className="text-[var(--foreground-muted)]"># 1. Copy firmware to the router</span></p>
              <p>scp firmware.bin root@{sshHost}:/tmp/firmware.bin</p>
              <p className="pt-1"><span className="text-[var(--foreground-muted)]"># 2. Run sysupgrade (keeps config)</span></p>
              <p>sysupgrade -v /tmp/firmware.bin</p>
              <p className="pt-1"><span className="text-[var(--foreground-muted)]"># 3. Factory reset (optional)</span></p>
              <p>sysupgrade -n /tmp/firmware.bin</p>
            </div>
          </div>

          <p className="text-xs text-[var(--foreground-muted)]">
            Download firmware from{" "}
            <a
              href="https://firmware-selector.openwrt.org"
              target="_blank"
              rel="noopener noreferrer"
              className="text-indigo-400 hover:underline"
            >
              firmware-selector.openwrt.org
            </a>
            {board?.model ? ` for ${board.model}` : ""}.
          </p>
        </div>
      </Card>
    </>
  );

  const securityTab = (
    <div className={`grid grid-cols-1 ${showAuthSettings ? "md:grid-cols-2" : ""} gap-4`}>
      {showAuthSettings && (
        <Card>
          <CardHeader>
            <CardTitle>Dashboard Login</CardTitle>
            <KeyRound className="w-4 h-4 text-[var(--foreground-muted)]" />
          </CardHeader>
          <p className="text-xs text-[var(--foreground-muted)] mb-3">
            Credentials for this dashboard only. Default username is <span className="font-mono">admin</span>; both
            username and password can be changed here. Stored hashed in the dashboard data volume.
          </p>
          {envManagedAuth && (
            <p className="text-xs text-amber-400/90 mb-3">
              Env <span className="font-mono">DASHBOARD_USER</span> / <span className="font-mono">DASHBOARD_PASS</span>{" "}
              overrides this when changed; otherwise edits here persist.
            </p>
          )}
          <DashboardCredentialsForm initialUsername={appUsername} />
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Router Root Password</CardTitle>
          <KeyRound className="w-4 h-4 text-[var(--foreground-muted)]" />
        </CardHeader>
        <p className="text-xs text-[var(--foreground-muted)] mb-3">
          Changes the <span className="font-semibold">router&apos;s</span> root password over ubus
          (<span className="font-mono">luci.setPassword</span>). This is not the dashboard login.
        </p>
        <PasswordForm requireDashboardAuth={showAuthSettings} />
      </Card>
    </div>
  );

  const mobileTab = <MobilePairingPanel initialDevices={pairedDevices} />;

  const servicesTab = (
    <Card>
      <CardHeader>
        <CardTitle>Init Services ({serviceList.length})</CardTitle>
        <Layers className="w-4 h-4 text-[var(--foreground-muted)]" />
      </CardHeader>
      <ServiceList services={serviceList as Parameters<typeof ServiceList>[0]["services"]} />
    </Card>
  );

  const packagesTab = packageResult?.packages ? (
    <Card>
      <CardHeader>
        <CardTitle>
          Installed Packages
          <span className="ml-2 px-1.5 py-0.5 rounded text-xs font-normal bg-white/10 text-[var(--foreground-muted)]">
            {packageCount}
          </span>
        </CardTitle>
        <Package className="w-4 h-4 text-[var(--foreground-muted)]" />
      </CardHeader>
      <PackageList packages={packageResult.packages as Record<string, string>} />
    </Card>
  ) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">System configuration and actions</p>
      </div>

      <SettingsTabs
        serviceCount={serviceList.length}
        packageCount={packageCount}
        mobileDeviceCount={pairedDevices.length}
        general={generalTab}
        security={securityTab}
        mobile={mobileTab}
        services={servicesTab}
        packages={packagesTab}
      />
    </div>
  );
}