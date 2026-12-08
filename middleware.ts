import { NextRequest, NextResponse } from "next/server";

const IS_PROD = process.env.NODE_ENV === "production";

function logRequest(method: string, path: string, status: number, ms: number) {
  const fields = { method, path, status, ms };
  if (IS_PROD) {
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
    process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level, msg: "request", ...fields }) + "\n");
  } else {
    const color = status >= 500 ? "\x1b[31m" : status >= 400 ? "\x1b[33m" : "\x1b[32m";
    console.log(`${color}${method} ${path} ${status}\x1b[0m \x1b[90m${ms}ms\x1b[0m`);
  }
}

export function middleware(req: NextRequest) {
  // Only log API routes — skip static assets and page navigations
  if (!req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.next();
  }

  const t0 = Date.now();
  const res = NextResponse.next();

  // Next.js middleware can't await the response body, so we log on the way out
  // with the status from the response headers (default 200 if not overridden).
  res.headers.set("x-request-start", String(t0));

  // Log after response is constructed
  queueMicrotask(() => {
    logRequest(req.method, req.nextUrl.pathname, res.status, Date.now() - t0);
  });

  return res;
}

export const config = {
  matcher: "/api/:path*",
};
