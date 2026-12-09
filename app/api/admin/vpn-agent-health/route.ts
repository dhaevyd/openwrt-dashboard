import { NextResponse } from "next/server";

const BASE = process.env.VPN_API_URL || "http://192.168.2.1:8787";
const TOKEN = process.env.VPN_API_TOKEN || "";

export async function GET() {
  const start = Date.now();
  try {
    const res = await fetch(`${BASE}/api/v1/vpn/profiles`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return NextResponse.json({ ok: false, status: res.status, latencyMs });
    }
    return NextResponse.json({ ok: true, latencyMs });
  } catch (e) {
    return NextResponse.json({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      latencyMs: Date.now() - start,
    });
  }
}
