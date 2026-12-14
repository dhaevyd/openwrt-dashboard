// Server-side proxy to the on-router VPN Manager daemon.
// The bearer token stays on the server; the browser never sees it.
import { NextRequest, NextResponse } from "next/server";
import { vpnApiBase } from "@/lib/vpn-agent";
import { requireDashboardPassword } from "@/lib/auth";
import { markOnline } from "@/lib/presence";

const BASE = vpnApiBase();
const TOKEN = process.env.VPN_API_TOKEN || "";

async function forward(req: NextRequest, path: string[]) {
  // Destructive VPN actions require the dashboard password when auth is on.
  const sensitive = req.method === "DELETE" && (path[0] === "providers" || path[0] === "profiles");
  if (sensitive) {
    const password = req.headers.get("x-dashboard-password");
    if (!(await requireDashboardPassword(password))) {
      return NextResponse.json({ error: "Dashboard password required for this action" }, { status: 403 });
    }
  }

  if (!TOKEN) {
    return NextResponse.json({ error: "VPN_API_TOKEN is not configured" }, { status: 500 });
  }

  const url = new URL(req.url);
  const target = `${BASE}/api/v1/vpn/${path.join("/")}${url.search}`;
  const init: RequestInit = {
    method: req.method,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(60_000), // connect operations can take ~30s
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = await req.text();
  }

  try {
    const res = await fetch(target, init);
    let text = await res.text();
    if (req.method === "GET" && res.ok && path.join("/") === "devices") {
      const body = JSON.parse(text);
      text = JSON.stringify({ ...body, devices: await markOnline(body.devices ?? []) });
    }
    return new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
    });
  } catch (e) {
    return NextResponse.json(
      { error: `VPN manager unreachable: ${e instanceof Error ? e.message : String(e)}` },
      { status: 502 },
    );
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return forward(req, path);
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return forward(req, path);
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return forward(req, path);
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return forward(req, path);
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return forward(req, path);
}
