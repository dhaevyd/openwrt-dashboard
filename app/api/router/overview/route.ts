import { ubus } from "@/lib/router";
import { NextResponse } from "next/server";

export async function GET() {
  const [board, info, interfaces, wifi1, wifi2] = await Promise.all([
    ubus("system", "board"),
    ubus("system", "info"),
    ubus("network.interface", "dump"),
    ubus("iwinfo", "info", { device: "phy1-ap0" }),
    ubus("iwinfo", "info", { device: "phy0-ap0" }),
  ]);

  const wan = interfaces?.interface?.find((i: { interface: string }) => i.interface === "wan" || i.interface === "wan6");
  const lan = interfaces?.interface?.find((i: { interface: string }) => i.interface === "lan");

  return NextResponse.json({
    board,
    system: {
      uptime: info?.uptime,
      load: info?.load,
      memory: info?.memory,
    },
    wan: {
      up: wan?.up ?? false,
      ip: wan?.["ipv4-address"]?.[0]?.address ?? null,
      proto: wan?.proto ?? null,
    },
    lan: {
      ip: lan?.["ipv4-address"]?.[0]?.address ?? "192.168.2.1",
      uptime: lan?.uptime,
    },
    wifi: [wifi1, wifi2].filter(Boolean).map((w) => ({
      ssid: w.ssid,
      channel: w.channel,
      frequency: w.frequency,
      txpower: w.txpower,
      noise: w.noise,
      hwmodes_text: w.hwmodes_text,
      encryption: w.encryption?.enabled,
    })),
  });
}
