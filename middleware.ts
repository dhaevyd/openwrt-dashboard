import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifyMobileBearerToken, verifySessionToken } from "@/lib/auth-edge";

const IS_PROD = process.env.NODE_ENV === "production";

// Reachable without a session.
const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/mobile/pair/claim",
  "/api/mobile/refresh",
  "/icon.svg",
  "/icon.png",
  "/apple-icon.png",
  "/favicon.ico",
]);

function logRequest(method: string, path: string, status: number, ms: number) {
  const fields = { method, path, status, ms };
  if (IS_PROD) {
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
    console.log(JSON.stringify({ ts: new Date().toISOString(), level, msg: "request", ...fields }));
  } else {
    const color = status >= 500 ? "\x1b[31m" : status >= 400 ? "\x1b[33m" : "\x1b[32m";
    console.log(`${color}${method} ${path} ${status}\x1b[0m \x1b[90m${ms}ms\x1b[0m`);
  }
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const expectedHost =
      req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
      req.headers.get("host") ||
      req.nextUrl.host;
    return originHost === expectedHost;
  } catch {
    return false;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");
  const t0 = Date.now();

  if (isApi && MUTATING_METHODS.has(req.method) && !sameOrigin(req)) {
    logRequest(req.method, pathname, 403, Date.now() - t0);
    return NextResponse.json({ error: "forbidden origin" }, { status: 403 });
  }

  // Assets and the login surface are always public.
  if (PUBLIC_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  const authDisabled = (process.env.DASHBOARD_AUTH ?? "true").toLowerCase() === "false";
  const cookieSession = authDisabled ? null : await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  const mobileSession =
    !authDisabled && !cookieSession && isApi
      ? await verifyMobileBearerToken(req.headers.get("authorization"))
      : null;
  if (!authDisabled && !cookieSession && !mobileSession) {
    if (isApi) {
      logRequest(req.method, pathname, 401, Date.now() - t0);
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  const res = NextResponse.next();
  if (mobileSession) {
    res.headers.set("x-mobile-device-id", mobileSession.d);
  }
  if (isApi) {
    res.headers.set("x-request-start", String(t0));
    queueMicrotask(() => {
      logRequest(req.method, pathname, res.status, Date.now() - t0);
    });
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
