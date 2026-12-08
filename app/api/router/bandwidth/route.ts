import { ubus } from "@/lib/router";
import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const device = req.nextUrl.searchParams.get("device") || "br-lan";
  const raw = await ubus("luci", "getRealtimeStats", { mode: "interface", device }).catch(() => null);
  const samples: number[][] = raw?.result ?? [];

  const rates: { ts: number; rx: number; tx: number }[] = [];
  for (let i = 1; i < samples.length; i++) {
    const dt = samples[i][0] - samples[i - 1][0];
    if (dt <= 0) continue;
    rates.push({
      ts: samples[i][0],
      rx: Math.max(0, Math.round((samples[i][1] - samples[i - 1][1]) / dt)),
      tx: Math.max(0, Math.round((samples[i][3] - samples[i - 1][3]) / dt)),
    });
  }
  return NextResponse.json({ samples: rates.slice(-30) });
}
