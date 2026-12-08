// Server-side proxy to the on-router VPN Manager daemon.
// The bearer token stays on the server; the browser never sees it.
import { NextRequest, NextResponse } from "next/server";

const BASE = process.env.VPN_API_URL || "http://192.168.2.1:8787";
const TOKEN = process.env.VPN_API_TOKEN || "";

async function forward(req: NextRequest, path: string[]) {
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
    const text = await res.text();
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
