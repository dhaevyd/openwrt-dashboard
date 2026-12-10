import { promises as fs } from "node:fs";
import path from "node:path";

const ENV_NAME = process.env.DASHBOARD_NAME || process.env.NEXT_PUBLIC_ROUTER_NAME || "Router Dashboard";
const DATA_DIR = process.env.DASHBOARD_DATA_DIR || path.join(process.cwd(), "data");
const SETTINGS_FILE = path.join(DATA_DIR, "dashboard.json");

export type DashboardSettings = {
  name: string;
};

const MAX_NAME_LEN = 48;

export function sanitizeName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  // strip control chars + collapse whitespace
  const name = input.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!name || name.length > MAX_NAME_LEN) return null;
  return name;
}

async function readFile(): Promise<Partial<DashboardSettings> | null> {
  try {
    const raw = await fs.readFile(SETTINGS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** Current dashboard display name: saved setting → env → default. */
export async function getDashboardSettings(): Promise<DashboardSettings> {
  const saved = await readFile();
  const savedName = sanitizeName(saved?.name);
  return { name: savedName ?? ENV_NAME };
}

/** Persist a new dashboard name. Throws on invalid input or write failure. */
export async function setDashboardName(input: unknown): Promise<DashboardSettings> {
  const name = sanitizeName(input);
  if (!name) throw new Error(`Invalid name (1-${MAX_NAME_LEN} chars, no control characters)`);
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(SETTINGS_FILE, JSON.stringify({ name }, null, 2), "utf8");
  return { name };
}