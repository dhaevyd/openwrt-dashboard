import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, authEnabled, createSession, verifyCredentials } from "@/lib/auth";

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
const attempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(req: Request): string {
  if (process.env.TRUST_PROXY === "true") {
    return (
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "global"
    );
  }
  // Without a trusted reverse proxy, forwarding headers are client-spoofable.
  return "global";
}

function rateLimited(key: string): { limited: boolean; retryAfter: number } {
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

function clearLimit(key: string) {
  attempts.delete(key);
}

function secureCookie(req: Request): boolean {
  return (
    process.env.DASHBOARD_COOKIE_SECURE === "true" ||
    req.headers.get("x-forwarded-proto") === "https"
  );
}

export async function POST(req: Request) {
  if (!authEnabled()) {
    return NextResponse.json({ error: "Dashboard auth is disabled (DASHBOARD_AUTH=false)" }, { status: 400 });
  }
  const key = clientKey(req);
  const rl = rateLimited(key);
  if (rl.limited) {
    return NextResponse.json(
      { error: `Too many attempts. Try again in ${Math.ceil(rl.retryAfter / 60)} minute(s).` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfter) } },
    );
  }

  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");

  if (!username || !password || !(await verifyCredentials(username, password))) {
    return NextResponse.json({ error: "Invalid username or password" }, { status: 401 });
  }

  clearLimit(key);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, createSession(username), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie(req),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
}
