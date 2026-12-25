// Edge-safe session verification (middleware runs on the Edge runtime).

export const SESSION_COOKIE = "d4rk_session";

function secret(): string | null {
  const s = process.env.AUTH_SECRET || process.env.VPN_API_TOKEN;
  if (s) return s;
  if (process.env.NODE_ENV === "production") return null;
  return "d4rk-insecure-dev-secret";
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) return null;
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function decodePayload(payload: string): { u?: string; exp?: number; d?: string; typ?: string } | null {
  try {
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json = atob(padded);
    return JSON.parse(json) as { u?: string; exp?: number; d?: string; typ?: string };
  } catch {
    return null;
  }
}

async function verifySignedPayload(
  payload: string,
  sig: string,
): Promise<{ u?: string; exp?: number; d?: string; typ?: string } | null> {
  const sigBytes = hexToBytes(sig);
  if (!sigBytes) return null;

  const s = secret();
  if (!s) return null;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(s),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(payload));
    if (!ok) return null;
  } catch {
    return null;
  }

  return decodePayload(payload);
}

export async function verifySessionToken(token: string | undefined | null): Promise<{ u: string } | null> {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;

  const data = await verifySignedPayload(payload, sig);
  if (!data || typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
  if (typeof data.u !== "string" || !data.u) return null;
  return { u: data.u };
}

/** Verify a mobile Authorization Bearer token (`d4m.<payload>.<hmac>`). */
export async function verifyMobileBearerToken(
  authHeader: string | undefined | null,
): Promise<{ u: string; d: string } | null> {
  if (!authHeader) return null;
  const match = /^Bearer\s+d4m\.([A-Za-z0-9_-]+)\.([0-9a-fA-F]+)$/.exec(authHeader.trim());
  if (!match) return null;

  const data = await verifySignedPayload(match[1], match[2]);
  if (!data || data.typ !== "mobile") return null;
  if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
  if (typeof data.u !== "string" || !data.u) return null;
  if (typeof data.d !== "string" || !data.d) return null;
  return { u: data.u, d: data.d };
}
