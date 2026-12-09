import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, authEnabled, createSession, getAuthUser, updateCredentials } from "@/lib/auth";

export async function GET() {
  return NextResponse.json({ username: await getAuthUser() });
}

function secureCookie(req: Request): boolean {
  return (
    process.env.DASHBOARD_COOKIE_SECURE === "true" ||
    req.headers.get("x-forwarded-proto") === "https"
  );
}

export async function PATCH(req: Request) {
  if (!authEnabled()) {
    return NextResponse.json({ error: "Dashboard auth is disabled (DASHBOARD_AUTH=false)" }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    currentPassword?: string;
    username?: string;
    newPassword?: string;
  };

  if (!body.currentPassword) {
    return NextResponse.json({ error: "Current password is required" }, { status: 400 });
  }

  try {
    const { username } = await updateCredentials(body.currentPassword, {
      username: body.username,
      newPassword: body.newPassword,
    });
    const res = NextResponse.json({ ok: true, username });
    // Refresh the session cookie if the username changed.
    res.cookies.set(SESSION_COOKIE, createSession(username), {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie(req),
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    return res;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
