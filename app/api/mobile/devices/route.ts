import { NextRequest, NextResponse } from "next/server";
import { listMobileDevices, revokeMobileDevice } from "@/lib/mobile-auth";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const devices = await listMobileDevices();
  return NextResponse.json({ devices }, { headers: NO_STORE });
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Missing device id" }, { status: 400, headers: NO_STORE });
  }

  const removed = await revokeMobileDevice(id);
  if (!removed) {
    return NextResponse.json({ error: "Device not found" }, { status: 404, headers: NO_STORE });
  }

  log.info("audit", { event: "mobile-device-revoked", deviceId: id });
  return NextResponse.json({ ok: true, id }, { headers: NO_STORE });
}
