import { adguard } from "@/lib/router";
import { NextResponse } from "next/server";

export async function GET() {
  const [stats, status, topStats] = await Promise.all([
    adguard("/control/stats"),
    adguard("/control/status"),
    adguard("/control/stats/top"),
  ]);

  return NextResponse.json({ stats, status, topStats });
}
