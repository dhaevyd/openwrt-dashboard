import { NextResponse } from "next/server";
import { execFile } from "child_process";
import path from "path";

const VPN_MANAGER_DIR = path.resolve(process.cwd(), "vpn-manager");

export async function POST() {
  const output: string[] = [];
  const ts = () => new Date().toISOString();

  const run = (cmd: string, args: string[], cwd: string) =>
    new Promise<void>((resolve, reject) => {
      execFile(cmd, args, { cwd, env: { ...process.env }, timeout: 300_000 }, (err, stdout, stderr) => {
        if (stdout) output.push(...stdout.split("\n").filter(Boolean).map((l) => `[out] ${l}`));
        if (stderr) output.push(...stderr.split("\n").filter(Boolean).map((l) => `[err] ${l}`));
        if (err) reject(err);
        else resolve();
      });
    });

  try {
    output.push(`[${ts()}] Building ARM binary…`);
    await run("make", ["build-router"], VPN_MANAGER_DIR);
    output.push(`[${ts()}] Deploying to router…`);
    await run("bash", ["scripts/deploy.sh", "bin/vpn-manager-armv7"], VPN_MANAGER_DIR);
    output.push(`[${ts()}] Restarting vpn-manager service…`);
    await run("ssh", [
      "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null",
      "root@192.168.2.1", "service vpn-manager restart"
    ], VPN_MANAGER_DIR);
    output.push(`[${ts()}] Done ✓`);
    return NextResponse.json({ ok: true, output });
  } catch (e) {
    output.push(`[${ts()}] Error: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ ok: false, output }, { status: 500 });
  }
}
