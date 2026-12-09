// Router SSH credentials, persisted in the dashboard data volume.
//
// ROUTER_PASS seeds the store; changing it in .env overrides once. The router
// password form updates the stored value, so the dashboard keeps working
// without editing .env or restarting.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

const DATA_DIR = process.env.DASHBOARD_DATA_DIR || path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "router-auth.json");

type StoredRouterAuth = {
  password: string;
  envFingerprint?: string;
  updatedAt: string;
};

function fingerprint(password: string): string {
  return createHash("sha256").update(password).digest("hex");
}

async function readStore(): Promise<StoredRouterAuth | null> {
  try {
    const raw = await fs.readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoredRouterAuth>;
    if (typeof parsed?.password === "string") return parsed as StoredRouterAuth;
  } catch {
    /* first boot */
  }
  return null;
}

async function writeStore(password: string, envFingerprint?: string): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const rec: StoredRouterAuth = { password, envFingerprint, updatedAt: new Date().toISOString() };
  await fs.writeFile(FILE, JSON.stringify(rec, null, 2), { mode: 0o600 });
}

/** Current router password: stored value, seeded/overridden by ROUTER_PASS changes. */
export async function getRouterPassword(): Promise<string> {
  const env = process.env.ROUTER_PASS || "";
  const stored = await readStore();

  if (env) {
    const fp = fingerprint(env);
    if (!stored || stored.envFingerprint !== fp) {
      await writeStore(env, fp).catch(() => {});
      return env;
    }
    return stored.password;
  }

  return stored?.password ?? process.env.ROUTER_PASS ?? "";
}

/** Called after a successful router password change; keeps the env fingerprint. */
export async function setRouterPassword(password: string): Promise<void> {
  const env = process.env.ROUTER_PASS || "";
  await writeStore(password, env ? fingerprint(env) : undefined);
}
