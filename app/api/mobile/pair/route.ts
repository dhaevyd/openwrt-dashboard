import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { encodeD4rkOrbit } from "@/lib/d4rk-orbit";
import { createPairingChallenge, getChallengeStatus } from "@/lib/mobile-auth";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function inferServerUrl(req: NextRequest): string {
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    req.nextUrl.protocol.replace(":", "") ||
    "http";
  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host") ||
    req.nextUrl.host;
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Missing challenge id" }, { status: 400, headers: NO_STORE });
  }
  return NextResponse.json(getChallengeStatus(id), { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { serverUrl?: string };
    const rawUrl = (body.serverUrl ?? "").trim() || inferServerUrl(req);

    // Normalize to origin (scheme + host + optional port)
    let normalizedUrl: string;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return NextResponse.json(
          { error: "Server URL must begin with http:// or https://" },
          { status: 400, headers: NO_STORE },
        );
      }
      normalizedUrl = parsed.origin;
    } catch {
      return NextResponse.json(
        { error: "Invalid server URL. Example: http://192.168.1.10:3000" },
        { status: 400, headers: NO_STORE },
      );
    }

    const createdBy = await getAuthUser().catch(() => "admin");
    const challenge = createPairingChallenge({ serverUrl: normalizedUrl, createdBy });

    const glyph = encodeD4rkOrbit({
      serverUrl: normalizedUrl,
      glyphSecret: challenge.glyphSecret,
    });

    log.info("audit", {
      event: "mobile-pair-created",
      challengeId: challenge.id,
      user: createdBy,
      serverUrl: normalizedUrl,
    });

    return NextResponse.json(
      {
        challengeId: challenge.id,
        code: challenge.code,
        serverUrl: normalizedUrl,
        expiresAt: challenge.expiresAt,
        glyph: {
          version: glyph.version,
          ringRadii: glyph.ringRadii,
          ringSectors: glyph.ringSectors,
          bits: glyph.bits,
          svg: glyph.svg,
        },
      },
      { headers: NO_STORE },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to generate pairing code" },
      { status: 400, headers: NO_STORE },
    );
  }
}
