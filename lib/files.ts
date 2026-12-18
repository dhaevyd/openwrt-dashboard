// File manager for the router's own filesystem and mounted drives, over SSH.
// Reading is allowed everywhere except secrets. Writing only inside mounted drives.
// An unlocked session may also read secrets and edit existing files anywhere.
import path from "node:path";
import { runRouterCommand, spawnRouterCommand } from "./vpn-agent";

export type Entry = { name: string; dir: boolean; link: boolean; size: number; mode: string; modified: string };
export type Drive = { path: string; device: string; fs: string };

export class FileError extends Error {
  constructor(message: string, readonly status = 400, readonly code?: string) {
    super(message);
  }
}

const MAX_ENTRIES = 2000;
export const MAX_EDIT_BYTES = 512 * 1024;

// Kernel and device trees. Never opened, unlocked or not.
const ALWAYS_BLOCKED = ["/proc", "/sys", "/dev"];

// Keys, passwords and generated configs. /overlay, /rom and /tmp hold copies of them.
function protectedPaths(unlocked: boolean): string[] {
  if (unlocked) return ALWAYS_BLOCKED;
  const vpn = (process.env.VPN_DATA_DIR || "/mnt/wrt-storage/vpn-data").replace(/\/+$/, "");
  return [
    "/etc/shadow", "/etc/shadow-", "/etc/dropbear", "/etc/config", "/etc/vpn-manager", "/etc/openvpn",
    "/etc/wireguard", "/etc/uhttpd.key", "/etc/tailscale", "/etc/adguardhome", "/etc/adguardhome.yaml",
    "/root/.ssh", "/overlay", "/rom", "/tmp", "/var", ...ALWAYS_BLOCKED, vpn,
  ];
}

export const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function cleanPath(raw: unknown): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || /[\0\n\r]/.test(raw)) throw new FileError("Invalid path");
  return path.posix.normalize(raw).replace(/(.)\/+$/, "$1");
}

export function cleanName(raw: unknown): string {
  if (typeof raw !== "string" || !raw || raw === "." || raw === ".." || /[/\0\n\r]/.test(raw) || Buffer.byteLength(raw) > 240) {
    throw new FileError("Invalid name");
  }
  return raw;
}

async function sh(script: string, stdin?: string | Buffer, timeout = 60_000): Promise<string> {
  try {
    return (await runRouterCommand(script, timeout, stdin)).stdout;
  } catch (e) {
    const err = e as { code?: number; stderr?: string; message: string };
    if (err.code === 3) throw new FileError("That location is read-only. Changes are allowed on mounted drives only.", 403);
    if (err.code === 4) throw new FileError("That path is protected because it holds keys or passwords.", 403, "protected");
    if (err.code === 5) throw new FileError("Not found", 404);
    if (err.code === 6) throw new FileError("Something with that name already exists", 409);
    throw new FileError(err.stderr?.trim().split("\n")[0] || err.message, 502);
  }
}

export async function drives(): Promise<Drive[]> {
  const out = await sh("cat /proc/mounts");
  const unescape = (s: string) => s.replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
  const real = /^(ext[234]|vfat|exfat|ntfs3?|fuseblk|btrfs|f2fs|xfs|cifs|nfs4?)$/;
  const found = new Map<string, Drive>();
  for (const line of out.split("\n")) {
    const [device, target, fs, opts] = line.split(" ");
    if (!opts || !opts.split(",").includes("rw")) continue;
    if (!real.test(fs) && !device.startsWith("/dev/sd") && !device.startsWith("/dev/nvme")) continue;
    const mount = unescape(target);
    if (/^\/($|rom|overlay|boot|tmp|proc|sys|dev)(\/|$)/.test(mount)) continue;
    found.set(mount, { path: mount, device: unescape(device), fs });
  }
  return [...found.values()].sort((a, b) => a.path.localeCompare(b.path));
}

// Shell guards. Symlinks are resolved on the router before any rule is applied.
// readable VAR: the path, and anything under it, holds no secrets.
function readable(variable: string, unlocked: boolean, wholeTree = false): string {
  return protectedPaths(unlocked)
    .map((p) =>
      `case "$${variable}/" in ${q(p)}/*) exit 4;; esac` +
      (wholeTree ? `\ncase ${q(p + "/")} in "\${${variable}%/}"/*) exit 4;; esac` : ""),
    )
    .join("\n");
}

const resolveReal = (variable: string, target: string) =>
  `${variable}=$(readlink -f -- ${q(target)}) || exit 5\n[ -e "$${variable}" ] || exit 5`;

// writable VAR: resolves the parent only, so a symlink is acted on, never followed.
async function writable(variable: string, target: string, unlocked: boolean): Promise<string> {
  const mounts = await drives();
  if (!mounts.length) throw new FileError("No writable drive is mounted", 403);
  const parent = path.posix.dirname(target);
  return [
    `d=$(readlink -f -- ${q(parent)}) || exit 5`,
    `[ -d "$d" ] || exit 5`,
    `${variable}="\${d%/}/"${q(path.posix.basename(target))}`,
    `case "$${variable}" in ${mounts.map((m) => `${q(m.path)}/?*`).join("|")}) ;; *) exit 3;; esac`,
    readable(variable, unlocked, true),
  ].join("\n");
}

export async function listDir(dir: string, unlocked = false): Promise<{ path: string; entries: Entry[]; truncated: boolean }> {
  const out = await sh([
    resolveReal("r", dir),
    readable("r", unlocked),
    `cd -- "$r" || exit 5`,
    `printf '%s\\0' "$r"`,
    `n=0`,
    `for f in * .[!.]* ..?*; do`,
    `  [ -e "$f" ] || [ -L "$f" ] || continue`,
    `  n=$((n+1)); [ $n -gt ${MAX_ENTRIES + 1} ] && break`,
    `  k=f; [ -d "$f" ] && k=d`,
    `  printf '%s\\0%s\\0%s\\0' $k "$(ls -ldn -- "$f")" "$f"`,
    `done`,
  ].join("\n"));
  const [real, ...rest] = out.split("\0");
  const entries: Entry[] = [];
  for (let i = 0; i + 2 < rest.length; i += 3) {
    const m = rest[i + 1].match(/^(\S+)\s+\d+\s+\d+\s+\d+\s+(\d+,\s*\d+|\d+)\s+(\w{3}\s+\d+\s+[\d:]+)/);
    if (!m) continue;
    entries.push({
      name: rest[i + 2],
      dir: rest[i] === "d",
      link: m[1].startsWith("l"),
      mode: m[1],
      size: Number(m[2]) || 0,
      modified: m[3].replace(/\s+/g, " "),
    });
  }
  return { path: real, entries: entries.slice(0, MAX_ENTRIES), truncated: entries.length > MAX_ENTRIES };
}

export async function readText(file: string, unlocked = false): Promise<string> {
  const out = await sh([resolveReal("r", file), readable("r", unlocked), `[ -f "$r" ] || exit 5`, `head -c ${MAX_EDIT_BYTES + 1} -- "$r"`].join("\n"));
  if (Buffer.byteLength(out) > MAX_EDIT_BYTES) throw new FileError("Too large to edit here. Download it instead.", 413);
  if (out.includes("\0") || out.includes("�")) throw new FileError("This is not a UTF-8 text file", 415);
  return out;
}

/** Runs the download rules on their own, so refusals can be shown before a download starts. */
export async function checkDownload(target: string, unlocked = false) {
  const checks = [
    resolveReal("r", target),
    `if [ -d "$r" ]; then`, readable("r", unlocked, true),
    `else`, readable("r", unlocked), `[ -f "$r" ] || exit 5`, `fi`,
  ].join("\n");
  const kind = (await sh(`${checks}\nif [ -d "$r" ]; then echo dir; else echo file; fi`)).trim();
  return { checks, kind };
}

/** Streams a file, or a folder as .tar.gz. */
export async function openDownload(target: string, unlocked = false) {
  const { checks, kind } = await checkDownload(target, unlocked);
  const name = path.posix.basename(target) || "root";
  const send = kind === "dir"
    ? `tar -C "\${r%/*}/" -czf - -- "\${r##*/}"`
    : `cat -- "$r"`;
  return { child: await spawnRouterCommand(`${checks}\n${send}`), name: kind === "dir" ? `${name}.tar.gz` : name };
}

export async function makeEntry(target: string, kind: "dir" | "file", unlocked = false) {
  await sh([
    await writable("p", target, unlocked),
    `[ -e "$p" ] || [ -L "$p" ] && exit 6`,
    kind === "dir" ? `mkdir -- "$p"` : `: > "$p"`,
  ].join("\n"));
}

export async function remove(target: string, unlocked = false) {
  await sh([await writable("p", target, unlocked), `[ -e "$p" ] || [ -L "$p" ] || exit 5`, `rm -rf -- "$p"`].join("\n"), undefined, 300_000);
}

export async function transfer(from: string, to: string, mode: "move" | "copy", unlocked = false) {
  const source = mode === "move"
    ? await writable("s", from, unlocked)
    : [resolveReal("s", from), readable("s", unlocked, true)].join("\n");
  await sh([
    source,
    await writable("p", to, unlocked),
    `[ -e "$s" ] || [ -L "$s" ] || exit 5`,
    `[ -e "$p" ] || [ -L "$p" ] && exit 6`,
    `case "$p/" in "$s"/*) echo "Cannot put a folder inside itself" >&2; exit 1;; esac`,
    mode === "move" ? `mv -- "$s" "$p"` : `cp -a -- "$s" "$p"`,
  ].join("\n"), undefined, 600_000);
}

export async function saveText(file: string, content: string, unlocked = false) {
  const size = Buffer.byteLength(content);
  if (size > MAX_EDIT_BYTES) throw new FileError("Too large to save here", 413);
  // Unlocked edits may touch system files, following links to the real one.
  const target = unlocked
    ? [resolveReal("p", file), readable("p", true)]
    : [await writable("p", file, false), `[ -L "$p" ] && exit 3`];
  await sh([
    ...target,
    `[ -f "$p" ] || exit 5`,
    `t="$p.save.$$"`,
    // cp first so the new file keeps the old one's permissions.
    `cp -p -- "$p" "$t" && cat > "$t" && [ "$(wc -c < "$t")" -eq ${size} ] && mv -f -- "$t" "$p" || { rm -f -- "$t"; exit 1; }`,
  ].join("\n"), content);
}

// Uploads arrive in chunks and are piped raw: stock OpenWrt has no base64 tool.
export async function uploadChunk(file: string, id: string, offset: number, total: number, chunk: Buffer, overwrite: boolean, unlocked = false) {
  if (!/^[a-z0-9]{8,32}$/.test(id)) throw new FileError("Invalid upload id");
  const end = offset + chunk.length;
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(total) || offset < 0 || end > total) throw new FileError("Invalid chunk");
  const exists = overwrite ? `[ -d "$p" ] && exit 6` : `[ -e "$p" ] || [ -L "$p" ] && exit 6`;
  await sh([
    await writable("p", file, unlocked),
    exists,
    `t="\${p%/*}/.upload-${id}"`,
    offset === 0 ? `rm -f -- "$t"; : > "$t"` : `[ -f "$t" ] && [ ! -L "$t" ] && [ "$(wc -c < "$t")" -eq ${offset} ] || exit 1`,
    `cat >> "$t" && [ "$(wc -c < "$t")" -eq ${end} ] || { rm -f -- "$t"; echo "Upload failed" >&2; exit 1; }`,
    end === total ? `mv -f -- "$t" "$p"` : `:`,
  ].join("\n"), chunk, 120_000);
}
