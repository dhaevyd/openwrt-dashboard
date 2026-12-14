// Short-lived access to protected files, granted by proving the router password.
import { randomBytes } from "node:crypto";
import { routerUrl } from "./router";

export const UNLOCK_COOKIE = "d4rk_unlock";
export const UNLOCK_SECONDS = 10 * 60;
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60_000;

const sessions = new Map<string, number>(); // token -> expiry (ms)
let attempts = { count: 0, resetAt: 0 };

/** Asks the router itself, so a changed password takes effect at once. */
async function routerAccepts(password: string): Promise<boolean> {
  const res = await fetch(`${routerUrl()}/ubus`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "call",
      params: ["00000000000000000000000000000000", "session", "login",
        { username: process.env.ROUTER_USER || "root", password, timeout: 1 }],
    }),
  });
  const data = await res.json();
  return data?.result?.[0] === 0 && Boolean(data.result[1]?.ubus_rpc_session);
}

export async function unlock(password: string): Promise<{ token: string } | { error: string; status: number }> {
  const now = Date.now();
  // Counted across all clients, since the caller's address can be faked.
  if (attempts.resetAt <= now) attempts = { count: 0, resetAt: now + WINDOW_MS };
  if (attempts.count >= MAX_ATTEMPTS) {
    return { error: `Too many attempts. Try again in ${Math.ceil((attempts.resetAt - now) / 60_000)} minute(s).`, status: 429 };
  }
  attempts.count++;
  if (!password || !(await routerAccepts(password))) return { error: "Wrong router password", status: 403 };
  attempts = { count: 0, resetAt: 0 };
  const token = randomBytes(32).toString("hex");
  sessions.set(token, now + UNLOCK_SECONDS * 1000);
  return { token };
}

export function secondsLeft(token: string | undefined): number {
  if (!token) return 0;
  const expiry = sessions.get(token) ?? 0;
  if (expiry <= Date.now()) {
    sessions.delete(token);
    return 0;
  }
  return Math.ceil((expiry - Date.now()) / 1000);
}

export function lock(token: string | undefined) {
  if (token) sessions.delete(token);
}
