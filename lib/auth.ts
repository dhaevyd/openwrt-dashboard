import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

const DATA_DIR = process.env.DASHBOARD_DATA_DIR || path.join(process.cwd(), "data");
const AUTH_FILE = path.join(DATA_DIR, "auth.json");

export const SESSION_COOKIE = "d4rk_session";

/** DASHBOARD_AUTH=false disables login entirely; unset means enabled. */
export function authEnabled(): boolean {
  return (process.env.DASHBOARD_AUTH ?? "true").toLowerCase() !== "false";
}

/** When both env credentials are set they seed/override on change. */
export function usesEnvCredentials(): boolean {
  return Boolean((process.env.DASHBOARD_USER || "").trim() && process.env.DASHBOARD_PASS);
}

function envFingerprint(username: string, password: string): string {
  return createHash("sha256").update(`${username}\n${password}`).digest("hex");
}
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export type StoredAuth = {
  username: string;
  salt: string;
  hash: string;
  updatedAt: string;
  /** Fingerprint of the env credentials that last seeded this record. */
  envFingerprint?: string;
};

function sessionSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.VPN_API_TOKEN;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET (or VPN_API_TOKEN) must be set in production. Set a strong random secret in your .env file.");
    }
    return "d4rk-insecure-dev-secret";
  }
  if (secret.length < 32) {
    throw new Error("AUTH_SECRET is too short — use at least 32 characters.");
  }
  return secret;
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString("hex");
}

function makeRecord(username: string, password: string): StoredAuth {
  const salt = randomBytes(16).toString("hex");
  return {
    username,
    salt,
    hash: hashPassword(password, salt),
    updatedAt: new Date().toISOString(),
  };
}

async function writeAuth(rec: StoredAuth): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(AUTH_FILE, JSON.stringify(rec, null, 2), { mode: 0o600 });
}

async function readStored(): Promise<StoredAuth | null> {
  try {
    const raw = await fs.readFile(AUTH_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (parsed?.username && parsed?.salt && parsed?.hash) return parsed as StoredAuth;
  } catch {
    /* first boot or unreadable */
  }
  return null;
}

function passwordMatches(rec: StoredAuth, password: string): boolean {
  const expected = Buffer.from(rec.hash, "hex");
  const actual = Buffer.from(hashPassword(password, rec.salt), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Load credentials.
 *
 * Env creds seed the store and override it whenever DASHBOARD_USER/DASHBOARD_PASS
 * change. UI changes persist because the env fingerprint is unchanged.
 */
export async function ensureAuth(): Promise<StoredAuth> {
  const stored = await readStored();

  if (usesEnvCredentials()) {
    const username = (process.env.DASHBOARD_USER || "").trim();
    const password = process.env.DASHBOARD_PASS || "";
    const fp = envFingerprint(username, password);

    // Env unchanged since it last seeded the store → keep UI-managed creds.
    if (stored && stored.envFingerprint === fp) return stored;

    // First boot, env changed, or legacy record → (re)seed from env.
    const rec = { ...makeRecord(username, password), envFingerprint: fp };
    try {
      await writeAuth(rec);
    } catch {
      /* read-only filesystem: still allow this boot */
    }
    return rec;
  }

  if (stored) return stored;

  if (process.env.NODE_ENV === "production" && !usesEnvCredentials()) {
    throw new Error(
      "No credentials found. Set DASHBOARD_USER and DASHBOARD_PASS in your .env file before starting in production.",
    );
  }

  const rec = makeRecord("admin", "admin");
  try {
    await writeAuth(rec);
  } catch {
    /* read-only filesystem: still allow this boot */
  }
  return rec;
}

export async function getAuthUser(): Promise<string> {
  return (await ensureAuth()).username;
}

export async function verifyCredentials(username: string, password: string): Promise<boolean> {
  const rec = await ensureAuth();
  if (username !== rec.username) {
    // Burn the same work to reduce username enumeration timing differences.
    hashPassword(password, rec.salt);
    return false;
  }
  return passwordMatches(rec, password);
}

export async function updateCredentials(
  currentPassword: string,
  opts: { username?: string; newPassword?: string },
): Promise<{ username: string }> {
  const rec = await ensureAuth();
  if (!(await verifyCredentials(rec.username, currentPassword))) {
    throw new Error("Current password is incorrect");
  }

  const username = (opts.username ?? rec.username).trim();
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
    throw new Error("Username must be 3-32 chars: letters, numbers, dot, underscore or dash");
  }
  const newPassword = opts.newPassword ?? "";
  if (newPassword && newPassword.length < 8) {
    throw new Error("New password must be at least 8 characters");
  }

  const next = newPassword
    ? { ...makeRecord(username, newPassword), envFingerprint: rec.envFingerprint }
    : { ...rec, username, updatedAt: new Date().toISOString() };

  await writeAuth(next);
  return { username: next.username };
}

/** True when re-auth passes, or auth is disabled. */
export async function requireDashboardPassword(password: string | null | undefined): Promise<boolean> {
  if (!authEnabled()) return true;
  if (!password) return false;
  return verifyCredentials(await getAuthUser(), password);
}

export function createSession(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS }),
  ).toString("base64url");
  const sig = createHmac("sha256", sessionSecret()).update(payload).digest("hex");
  return `${payload}.${sig}`;
}
