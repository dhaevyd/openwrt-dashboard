
import { NextResponse } from "next/server";
import { ubus, adguard } from "@/lib/router";

export const dynamic = "force-dynamic";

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

async function getPortStatus(bridgeName: string) {
  const bridge = await ubus("network.device", "status", {
    name: bridgeName,
  }).catch(() => null);

  const members = getBridgeMembers(bridge);

  const ports = await Promise.all(
    members.map(async (name) => {
      const status = await ubus("network.device", "status", { name }).catch(
        () => null,
      );

      if (!status) {
        return {
          name,
          up: false,
          carrier: false,
          speed: null,
          duplex: null,
          statistics: null,
        };
      }

      return {
        name,
        up: Boolean(status.up),
        carrier:
          typeof status.carrier === "boolean" ? status.carrier : null,
        speed:
          typeof status.speed === "number" && status.speed > 0
            ? status.speed
            : null,
        duplex: status.duplex ?? null,
        statistics: status.statistics ?? null,
      };
    }),
  );

  return ports;
}

export async function GET() {
  const [
    board,
    info,
    interfaces,
    wifi1,
    wifi2,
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

  const wanCounters =
    wanStats?.statistics
      ? wanStats
      : wanDevName !== "wan"
        ? await ubus("network.device", "status", {
            name: wanDevName,
          }).catch(() => null)
        : null;

  const lanBridgeName: string =
    lan?.device ?? lan?.l3_device ?? "br-lan";

  const portStatus = await getPortStatus(lanBridgeName);

  return NextResponse.json(
    {
      board,
      info,
      wan,
      lan,
      wanCounters,
      portStatus,
      wifi: [wifi1, wifi2].filter(Boolean),
      agStats,
      agRewrites,
      hints,
      tempRaw,
      mountPoints,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
