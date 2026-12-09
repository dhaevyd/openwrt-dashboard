import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, authEnabled, createSession, verifyCredentials } from "@/lib/auth";

const WINDOW_MS = 5 * 60_000;
const MAX_ATTEMPTS = 10;
const attempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

function rateLimited(key: string): boolean {
  const now = Date.now();
  const rec = attempts.get(key);
  if (!rec || rec.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  rec.count += 1;
  return rec.count > MAX_ATTEMPTS;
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
  if (rateLimited(key)) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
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
