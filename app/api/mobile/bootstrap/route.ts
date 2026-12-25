import { NextRequest, NextResponse } from "next/server";
import { getDashboardSettings } from "@/lib/settings";
import { getPlatform } from "@/lib/platform";
import { adguardUrl } from "@/lib/router";
import { verifyMobileBearerToken } from "@/lib/auth-edge";
import { getMobileDevice } from "@/lib/mobile-auth";
import pkg from "@/package.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  const [settings, platform, mobileAuth] = await Promise.all([
    getDashboardSettings().catch(() => ({ name: "D4rknetwork" })),
    getPlatform().catch(() => "openwrt" as const),
    verifyMobileBearerToken(req.headers.get("authorization")),
  ]);

  const dns = (settings as { dns?: { adguard?: boolean; pihole?: boolean } }).dns;
  const adguardConfigured = Boolean(adguardUrl());
  const piholeConfigured = Boolean(process.env.PIHOLE_URL?.trim());
  const device = mobileAuth ? await getMobileDevice(mobileAuth.d) : null;

  return NextResponse.json(
    {
      serverName: settings.name || "D4rknetwork",
      version: pkg.version,
      platform,
      capabilities: {
        adguard: adguardConfigured && (dns?.adguard ?? true),
        pihole: piholeConfigured && (dns?.pihole ?? true),
        vpn: Boolean(process.env.VPN_API_TOKEN),
      },
      device,
      serverTime: new Date().toISOString(),
    },
    { headers: NO_STORE },
  );
}
