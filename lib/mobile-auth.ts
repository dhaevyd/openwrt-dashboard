import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

const DATA_DIR = process.env.DASHBOARD_DATA_DIR || path.join(process.cwd(), "data");
const DEVICES_FILE = path.join(DATA_DIR, "mobile-devices.json");

const PAIRING_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const MOBILE_ACCESS_TTL_SECONDS = 60 * 60; // 1 hour (Edge-verified)
const MAX_ACTIVE_CHALLENGES = 5;

// Crockford Base32 alphabet (no 0/O/1/I/L ambiguity for human manual entry)
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

export interface PairingChallenge {
  id: string;
  /** Human-readable pairing code, e.g. D4RK-7K2M-9P4X */
  code: string;
  /** 16 lowercase hex chars (8 bytes) embedded in the D4rkOrbit optical glyph */
  glyphSecret: string;
  serverUrl: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  claimedByDeviceId?: string;
}

export interface StoredMobileDevice {
  id: string;
  name: string;
  model: string;
  osVersion: string;
  username: string;
  refreshTokenHash: string;
  pairedAt: string;
  lastSeenAt: string;
  revoked?: boolean;
}

export interface PublicMobileDevice {
  id: string;
  name: string;
  model: string;
  osVersion: string;
  username: string;
  pairedAt: string;
  lastSeenAt: string;
}

const g = globalThis as typeof globalThis & {
  __d4rkPairingChallenges?: Map<string, PairingChallenge>;
};

function challengeStore(): Map<string, PairingChallenge> {
  if (!g.__d4rkPairingChallenges) {
    g.__d4rkPairingChallenges = new Map();
  }
  return g.__d4rkPairingChallenges;
}

function pruneChallenges() {
  const now = Date.now();
  const store = challengeStore();
  for (const [id, c] of store) {
    if (Date.parse(c.expiresAt) <= now) {
      store.delete(id);
    }
  }
}

function signingSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.VPN_API_TOKEN;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET (or VPN_API_TOKEN) must be set in production.");
    }
    return "d4rk-insecure-dev-secret";
  }
  if (secret.length < 32) {
    throw new Error("AUTH_SECRET is too short — use at least 32 characters.");
  }
  return secret;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

function generateHumanCode(): string {
  const raw = randomBytes(8);
  let chars = "";
  for (let i = 0; i < 8; i++) {
    chars += CODE_ALPHABET[raw[i] % CODE_ALPHABET.length];
  }
  return `D4RK-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function normalizePairingCode(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = clean.startsWith("D4RK") ? clean.slice(4) : clean;
  if (body.length !== 8) return "";
  return `D4RK-${body.slice(0, 4)}-${body.slice(4, 8)}`;
}

/** Mint an Edge-verifiable mobile access token (`d4m.<payload>.<hmac>`). */
export function createMobileAccessToken(username: string, deviceId: string): {
  accessToken: string;
  expiresAt: string;
} {
  const expSec = Math.floor(Date.now() / 1000) + MOBILE_ACCESS_TTL_SECONDS;
  const payload = Buffer.from(
    JSON.stringify({ u: username, d: deviceId, typ: "mobile", exp: expSec }),
  ).toString("base64url");
  const sig = createHmac("sha256", signingSecret()).update(payload).digest("hex");
  return {
    accessToken: `d4m.${payload}.${sig}`,
    expiresAt: new Date(expSec * 1000).toISOString(),
  };
}

async function readDevices(): Promise<StoredMobileDevice[]> {
  try {
    const raw = await fs.readFile(DEVICES_FILE, "utf8");
    const parsed = JSON.parse(raw) as { devices?: StoredMobileDevice[] };
    return Array.isArray(parsed?.devices) ? parsed.devices : [];
  } catch {
    return [];
  }
}

async function writeDevices(devices: StoredMobileDevice[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${DEVICES_FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ devices }, null, 2), { mode: 0o600 });
  await fs.rename(tmp, DEVICES_FILE);
}

function toPublicDevice(d: StoredMobileDevice): PublicMobileDevice {
  return {
    id: d.id,
    name: d.name,
    model: d.model,
    osVersion: d.osVersion,
    username: d.username,
    pairedAt: d.pairedAt,
    lastSeenAt: d.lastSeenAt,
  };
}

export async function listMobileDevices(): Promise<PublicMobileDevice[]> {
  const devices = await readDevices();
  return devices
    .filter((d) => !d.revoked)
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
    .map(toPublicDevice);
}

export async function getMobileDevice(deviceId: string): Promise<PublicMobileDevice | null> {
  const devices = await readDevices();
  const found = devices.find((d) => d.id === deviceId && !d.revoked);
  return found ? toPublicDevice(found) : null;
}

export async function revokeMobileDevice(deviceId: string): Promise<boolean> {
  const devices = await readDevices();
  const next = devices.filter((d) => d.id !== deviceId);
  if (next.length === devices.length) return false;
  await writeDevices(next);
  return true;
}

/** Create a short-lived single-use pairing challenge (both manual code + optical glyph secret). */
export function createPairingChallenge(opts: {
  serverUrl: string;
  createdBy: string;
}): PairingChallenge {
  pruneChallenges();
  const store = challengeStore();

  // Keep store bounded by dropping oldest active challenge if needed
  while (store.size >= MAX_ACTIVE_CHALLENGES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
    else break;
  }

  const now = Date.now();
  const challenge: PairingChallenge = {
    id: `pair_${randomBytes(6).toString("hex")}`,
    code: generateHumanCode(),
    glyphSecret: randomBytes(8).toString("hex"),
    serverUrl: opts.serverUrl,
    createdBy: opts.createdBy,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PAIRING_TTL_MS).toISOString(),
  };

  store.set(challenge.id, challenge);
  return challenge;
}

export function getChallengeStatus(challengeId: string): {
  active: boolean;
  claimed: boolean;
  claimedByDeviceId?: string;
  expiresAt?: string;
} {
  pruneChallenges();
  const c = challengeStore().get(challengeId);
  if (!c) return { active: false, claimed: false };
  return {
    active: !c.claimedByDeviceId,
    claimed: Boolean(c.claimedByDeviceId),
    claimedByDeviceId: c.claimedByDeviceId,
    expiresAt: c.expiresAt,
  };
}

/** Claim a pairing challenge using either the 16-hex glyphSecret (optical scan) or manual code. */
export async function claimPairingChallenge(opts: {
  glyphSecret?: string;
  code?: string;
  deviceName?: string;
  deviceModel?: string;
  osVersion?: string;
}): Promise<
  | {
      ok: true;
      device: PublicMobileDevice;
      accessToken: string;
      accessTokenExpiresAt: string;
      refreshToken: string;
    }
  | { ok: false; error: string }
> {
  pruneChallenges();
  const store = challengeStore();

  const secretInput = (opts.glyphSecret ?? "").trim().toLowerCase();
  const codeInput = normalizePairingCode(opts.code ?? "");

  if (!secretInput && !codeInput) {
    return { ok: false, error: "Provide a pairing code or scanned D4rkOrbit glyph secret." };
  }

  let matched: PairingChallenge | null = null;
  for (const c of store.values()) {
    if (c.claimedByDeviceId) continue;
    if (secretInput && /^[0-9a-f]{16}$/.test(secretInput) && safeEqualHex(c.glyphSecret, secretInput)) {
      matched = c;
      break;
    }
    if (codeInput && c.code === codeInput) {
      matched = c;
      break;
    }
  }

  if (!matched) {
    return { ok: false, error: "Invalid or expired pairing code. Generate a fresh code in Settings." };
  }

  const nowIso = new Date().toISOString();
  const deviceId = `dev_${randomBytes(6).toString("hex")}`;
  const refreshToken = `d4r_${randomBytes(32).toString("hex")}`;

  const cleanStr = (v: string | undefined, fallback: string, max = 64) => {
    const s = (v ?? "").replace(/[\x00-\x1f\x7f]/g, "").trim();
    return (s || fallback).slice(0, max);
  };

  const record: StoredMobileDevice = {
    id: deviceId,
    name: cleanStr(opts.deviceName, "iPhone"),
    model: cleanStr(opts.deviceModel, "iPhone"),
    osVersion: cleanStr(opts.osVersion, "iOS"),
    username: matched.createdBy,
    refreshTokenHash: sha256Hex(refreshToken),
    pairedAt: nowIso,
    lastSeenAt: nowIso,
  };

  // Burn challenge immediately (single-use)
  matched.claimedByDeviceId = deviceId;

  const devices = await readDevices();
  devices.push(record);
  await writeDevices(devices);

  const { accessToken, expiresAt } = createMobileAccessToken(record.username, record.id);
  return {
    ok: true,
    device: toPublicDevice(record),
    accessToken,
    accessTokenExpiresAt: expiresAt,
    refreshToken,
  };
}

/** Exchange a persisted deviceId + refreshToken for a fresh Edge-verifiable access token. */
export async function refreshMobileAccessToken(
  deviceId: string,
  refreshToken: string,
): Promise<
  | { ok: true; accessToken: string; accessTokenExpiresAt: string; device: PublicMobileDevice }
  | { ok: false; error: string }
> {
  if (!deviceId || !refreshToken) {
    return { ok: false, error: "Missing deviceId or refreshToken" };
  }

  const devices = await readDevices();
  const device = devices.find((d) => d.id === deviceId && !d.revoked);
  if (!device) {
    return { ok: false, error: "Device not recognized or has been revoked" };
  }

  const hash = sha256Hex(refreshToken);
  if (!safeEqualHex(device.refreshTokenHash, hash)) {
    return { ok: false, error: "Invalid refresh token" };
  }

  device.lastSeenAt = new Date().toISOString();
  await writeDevices(devices);

  const { accessToken, expiresAt } = createMobileAccessToken(device.username, device.id);
  return {
    ok: true,
    accessToken,
    accessTokenExpiresAt: expiresAt,
    device: toPublicDevice(device),
  };
}
