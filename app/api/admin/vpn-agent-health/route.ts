import { NextResponse } from "next/server";
import { agentStatus } from "@/lib/vpn-agent";

export async function GET() {
  try {
    return NextResponse.json(await agentStatus());
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
