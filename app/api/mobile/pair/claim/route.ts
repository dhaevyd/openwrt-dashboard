import { NextRequest, NextResponse } from "next/server";
import { claimPairingChallenge } from "@/lib/mobile-auth";
import { getDashboardSettings } from "@/lib/settings";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

// Rate limit public pairing claims (10 attempts per 10 minutes per IP/global)
const WINDOW_MS = 10 * 60_000;
const MAX_ATTEMPTS = 10;
const attempts = new Map<string, { count: number; resetAt: number }>();

function rateKey(req: NextRequest): string {
  if (process.env.TRUST_PROXY === "true") {
    return (
      req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "global"
    );
  }
  return "global";
}

function checkRateLimit(key: string): { limited: boolean; retryAfter: number } {
  const now = Date.now();
  if (attempts.size > 500) {
    for (const [k, v] of attempts) {
      if (v.resetAt <= now) attempts.delete(k);
    }
  }
  const rec = attempts.get(key);
  if (!rec || rec.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { limited: false, retryAfter: 0 };
  }
  rec.count += 1;
  if (rec.count > MAX_ATTEMPTS) {
    return { limited: true, retryAfter: Math.ceil((rec.resetAt - now) / 1000) };
  }
  return { limited: false, retryAfter: 0 };
}

export async function POST(req: NextRequest) {
  const key = rateKey(req);
  const rl = checkRateLimit(key);
  if (rl.limited) {
    log.warn("audit", { event: "mobile-pair-rate-limited", key });
    return NextResponse.json(
      { error: `Too many pairing attempts. Try again in ${Math.ceil(rl.retryAfter / 60)} minute(s).` },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(rl.retryAfter) } },
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    glyphSecret?: string;
    code?: string;
    deviceName?: string;
    deviceModel?: string;
    osVersion?: string;
  };

  const result = await claimPairingChallenge({
    glyphSecret: body.glyphSecret,
    code: body.code,
    deviceName: body.deviceName,
    deviceModel: body.deviceModel,
    osVersion: body.osVersion,
  });

  if (!result.ok) {
    log.warn("audit", { event: "mobile-pair-failed", reason: result.error });
    return NextResponse.json({ error: result.error }, { status: 401, headers: NO_STORE });
  }

  attempts.delete(key);
  const settings = await getDashboardSettings().catch(() => ({ name: "D4rknetwork" }));

  log.info("audit", {
    event: "mobile-pair-ok",
    deviceId: result.device.id,
    deviceName: result.device.name,
    user: result.device.username,
  });

  return NextResponse.json(
    {
      ok: true,
      serverName: settings.name || "D4rknetwork",
      deviceId: result.device.id,
      username: result.device.username,
      accessToken: result.accessToken,
      accessTokenExpiresAt: result.accessTokenExpiresAt,
      refreshToken: result.refreshToken,
      device: result.device,
    },
    { headers: NO_STORE },
  );
}
