import { NextRequest, NextResponse } from "next/server";
import { refreshMobileAccessToken } from "@/lib/mobile-auth";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    deviceId?: string;
    refreshToken?: string;
  };

  const deviceId = String(body.deviceId ?? "").trim();
  const refreshToken = String(body.refreshToken ?? "").trim();

  const result = await refreshMobileAccessToken(deviceId, refreshToken);
  if (!result.ok) {
    log.warn("audit", { event: "mobile-refresh-denied", deviceId, reason: result.error });
    return NextResponse.json({ error: result.error }, { status: 401, headers: NO_STORE });
  }

  return NextResponse.json(
    {
      ok: true,
      accessToken: result.accessToken,
      accessTokenExpiresAt: result.accessTokenExpiresAt,
      device: result.device,
    },
    { headers: NO_STORE },
  );
}
