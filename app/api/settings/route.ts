import { NextRequest, NextResponse } from "next/server";
import { getDashboardSettings, setDashboardName } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getDashboardSettings());
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const name = body?.name;
    const settings = await setDashboardName(name);
    return NextResponse.json({ ok: true, ...settings });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 400 });
  }
}
