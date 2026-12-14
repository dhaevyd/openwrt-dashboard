import { getPresence } from "@/lib/presence";
import { getPlatform } from "@/lib/platform";
import { UnifiOverview } from "./unifi-views";

import { ubus, adguard } from "@/lib/router";
import { getDashboardSettings } from "@/lib/settings";
import { OverviewClient } from "./overview-client";

function getBridgeMembers(bridge: any): string[] {
  const members =
    bridge?.["bridge-members"] ??
    bridge?.ports ??
    bridge?.members ??
    [];

  if (!Array.isArray(members)) return [];

  return [...new Set(
    members
      .map((member: any) =>
        typeof member === "string" ? member : member?.name ?? member?.device,
      )
      .filter(
        (name: unknown): name is string =>
          typeof name === "string" &&
          /^[a-zA-Z0-9_.-]+$/.test(name) &&
          name !== "br-lan",
      ),
  )];
}

function isPhysicalLanPort(name: string, wanPhysName: string): boolean {
  if (name.startsWith("br-")) return false;
  if (/^eth\d/.test(name)) return false;
  if (/^phy\d/.test(name)) return false;
  if (/^wlan\d/.test(name)) return false;
  if (name === "lo") return false;
  if (name === wanPhysName || name === "wan") return false;
  return true;
}

function portFromStatus(name: string, status: any, type: "lan" | "wan") {
  if (!status) return { name, type, up: false, carrier: false, speed: null, duplex: null, statistics: null };
  return {
    name,
    type,
    up: Boolean(status.up),
    carrier: typeof status.carrier === "boolean" ? status.carrier : null,
    speed: typeof status.speed === "number" && status.speed > 0 ? status.speed : null,
    duplex: status.duplex ?? null,
    statistics: status.statistics ?? null,
  };
}

async function getPortStatus(bridgeName: string, wanPhysName: string) {
  const [bridge, wanStatus] = await Promise.all([
    ubus("network.device", "status", { name: bridgeName }).catch(() => null),
    ubus("network.device", "status", { name: wanPhysName }).catch(() => null),
  ]);

  const lanMembers = getBridgeMembers(bridge).filter(
    (m) => isPhysicalLanPort(m, wanPhysName),
  );

  const lanPorts = await Promise.all(
    lanMembers.map(async (name) => {
      const s = await ubus("network.device", "status", { name }).catch(() => null);
      return portFromStatus(name, s, "lan");
    }),
  );

  return [...lanPorts, portFromStatus(wanPhysName, wanStatus, "wan")];
}

export default async function OverviewPage() {
  const { name: routerName } = await getDashboardSettings();
  if ((await getPlatform()) === "unifi") return <UnifiOverview name={routerName} />;

  const [
    board,
    info,
    interfaces,
    wifi1,
    wifi2,
    wifiStat1,
    wifiStat2,
    agStats,
    hints,
    agRewrites,
    tempRaw,
    mountPoints,
    wanStats,
  ] = await Promise.all([
    ubus("system", "board").catch(() => null),
    ubus("system", "info").catch(() => null),
    ubus("network.interface", "dump").catch(() => null),
    ubus("iwinfo", "info", { device: "phy1-ap0" }).catch(() => null),
    ubus("iwinfo", "info", { device: "phy0-ap0" }).catch(() => null),
    ubus("network.device", "status", { name: "phy1-ap0" }).catch(() => null),
    ubus("network.device", "status", { name: "phy0-ap0" }).catch(() => null),
    adguard("/control/stats").catch(() => null),
    ubus("luci-rpc", "getHostHints", {}).catch(() => null),
    adguard("/control/rewrite/list").catch(() => null),
    ubus("file", "read", {
      path: "/sys/class/thermal/thermal_zone0/temp",
    }).catch(() => null),
    ubus("luci", "getMountPoints", {}).catch(() => null),
    ubus("network.device", "status", { name: "wan" }).catch(() => null),
  ]);

  const wan = interfaces?.interface?.find(
    (i: { interface: string }) =>
      i.interface === "wan" || i.interface === "pppoe-wan",
  );

  const lan = interfaces?.interface?.find(
    (i: { interface: string }) => i.interface === "lan",
  );

  const wanDevName: string = wan?.l3_device ?? "wan";
  const wanPhysDev: string = wan?.device ?? "wan";

  const wanCounters = wanDevName !== wanPhysDev
    ? await ubus("network.device", "status", { name: wanDevName }).catch(() => null)
    : null;

  const lanBridgeName: string =
    lan?.device ?? lan?.l3_device ?? "br-lan";

  const portStatus = await getPortStatus(lanBridgeName, wanPhysDev);

  return (
    <OverviewClient
      routerName={routerName}
      initial={{
        board,
        info,
        wan,
        wanCounters,
        portStatus,
        wifi: [
          wifi1
            ? {
                ...wifi1,
                dev: "phy1-ap0",
                stats: wifiStat1?.statistics,
              }
            : null,
          wifi2
            ? {
                ...wifi2,
                dev: "phy0-ap0",
                stats: wifiStat2?.statistics,
              }
            : null,
        ].filter(Boolean),
        agStats,
        agRewrites,
        hints,
        onlineCount: await onlineCount(hints),
        tempRaw,
        mountPoints,
      }}
    />
  );
}

async function onlineCount(hints: unknown): Promise<number | null> {
  const ips = Object.values((hints ?? {}) as Record<string, { ipaddrs?: string[] }>).flatMap((h) => h.ipaddrs ?? []);
  const presence = await getPresence(ips);
  return presence.checked ? new Set([...presence.wifi, ...presence.online.keys()]).size : null;
}
