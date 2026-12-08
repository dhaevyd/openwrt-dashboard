import { ubus, adguard } from "@/lib/router";
import { getDashboardSettings } from "@/lib/settings";
import { OverviewClient } from "./overview-client";

export default async function OverviewPage() {
  const { name: routerName } = await getDashboardSettings();
  const [board, info, interfaces, wifi1, wifi2, wifiStat1, wifiStat2, agStats, hints, agRewrites, tempRaw, mountPoints, wanStats] =
    await Promise.all([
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
      ubus("file", "read", { path: "/sys/class/thermal/thermal_zone0/temp" }).catch(() => null),
      ubus("luci", "getMountPoints", {}).catch(() => null),
      ubus("network.device", "status", { name: "wan" }).catch(() => null),
    ]);

  const wan = interfaces?.interface?.find(
    (i: { interface: string }) => i.interface === "wan" || i.interface === "pppoe-wan",
  );
  const wanDevName: string = wan?.l3_device ?? "wan";
  const wanCounters =
    wanStats?.statistics
      ? wanStats
      : wanDevName !== "wan"
        ? await ubus("network.device", "status", { name: wanDevName }).catch(() => null)
        : null;

  return (
    <OverviewClient
      routerName={routerName}
      initial={{
        board, info, wan,
        wanCounters,
        wifi: [
          wifi1 ? { ...wifi1, dev: "phy1-ap0", stats: wifiStat1?.statistics } : null,
          wifi2 ? { ...wifi2, dev: "phy0-ap0", stats: wifiStat2?.statistics } : null,
        ].filter(Boolean),
        agStats,
        agRewrites,
        hints,
        tempRaw,
        mountPoints,
      }}
    />
  );
}
