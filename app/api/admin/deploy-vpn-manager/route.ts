import { getPlatform } from "@/lib/platform";
import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import { existsSync } from "fs";
import path from "path";
import {
  AGENT_BINARY,
  AGENT_DIR,
  agentBinaryVersion,
  agentStatus,
  expectedAgentVersion,
  KNOWN_HOSTS_FILE,
  routerSshTarget,
  runRouterCommand,
  vpnApiBase,
} from "@/lib/vpn-agent";
import { getRouterPassword } from "@/lib/router-credentials";
import { requireDashboardPassword } from "@/lib/auth";

const ts = () => new Date().toISOString();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Data dir the agent provisions on the router. Kept configurable, validated.
function agentDataDir(): string {
  const raw = (process.env.VPN_DATA_DIR || "/mnt/wrt-storage/vpn-data").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9._/-]+$/.test(raw) || !raw.startsWith("/") || raw === "/") {
    throw new Error(`invalid VPN_DATA_DIR: ${raw}`);
  }
  return raw;
}

// First install (or after a clean reset): write config.json with the dashboard's
// API token so the app and daemon agree without any manual step.
async function ensureAgentConfig(output: string[]): Promise<void> {
  const check = await runRouterCommand("test -s /etc/vpn-manager/config.json && echo present || echo missing", 15_000);
  if (check.stdout.includes("present")) {
    output.push(`[${ts()}] Existing agent config kept`);
    return;
  }

  const token = process.env.VPN_API_TOKEN || "";
  if (!token) {
    throw new Error("VPN_API_TOKEN is not set — required to provision a fresh agent config");
  }
  const dataDir = agentDataDir();
  const config = JSON.stringify(
    {
      api: { listen: "0.0.0.0:8787", token },
      storage: {
        data_dir: dataDir,
        internal_dir: "/etc/vpn-manager",
        require_mount: true,
        mount_timeout_seconds: 180,
      },
      logging: { level: "info" },
      wireguard: { config_dir: "/etc/wireguard" },
    },
    null,
    2,
  ) + "\n";

  await runRouterCommand(
    "umask 077; mkdir -p /etc/vpn-manager; cat > /etc/vpn-manager/config.json",
    20_000,
    config,
  );
  await runRouterCommand(`mkdir -p '${dataDir}' && chmod 700 '${dataDir}' && echo ok`, 20_000);
  output.push(`[${ts()}] Provisioned agent config (data dir ${dataDir}, token from VPN_API_TOKEN)`);
}

// Deploy the agent that ships inside this dashboard image. Nothing is built on
// the router and no manual copy step is involved: the dashboard streams the
// binary + init script over SSH and restarts the procd service.
export async function POST() {
  // The agent is OpenWrt software; never push it to another router OS.
  if ((await getPlatform()) !== "openwrt") {
    return NextResponse.json({ ok: false, error: "The agent only installs on OpenWrt", output: ["The agent only installs on OpenWrt"] }, { status: 400 });
  }

  const output: string[] = [];
  const version = expectedAgentVersion();

  const run = (cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) =>
    new Promise<void>((resolve, reject) => {
      execFile(cmd, args, { cwd, env, timeout: 300_000 }, (err, stdout, stderr) => {
        if (stdout) output.push(...stdout.split("\n").filter(Boolean).map((l) => `[out] ${l}`));
        if (stderr) output.push(...stderr.split("\n").filter(Boolean).map((l) => `[err] ${l}`));
        if (err) reject(err);
        else resolve();
      });
    });

  output.push(`[${ts()}] Router target ${routerSshTarget()} (from ROUTER_URL)`);

  if (!existsSync(AGENT_BINARY)) {
    output.push(`[${ts()}] Error: agent binary missing from dashboard image (${AGENT_BINARY})`);
    return NextResponse.json({ ok: false, version, output }, { status: 500 });
  }

  const binaryVersion = agentBinaryVersion();
  if (binaryVersion && binaryVersion !== version) {
    output.push(
      `[${ts()}] Error: shipped agent binary is v${binaryVersion}, VERSION says v${version}. Rebuild the dashboard image.`,
    );
    return NextResponse.json({ ok: false, version, output }, { status: 500 });
  }

  const sshEnv: NodeJS.ProcessEnv = {
    ...process.env,
    SSHPASS: await getRouterPassword(),
    ROUTER_HOST: routerSshTarget(),
    ROUTER_SSH_PORT: process.env.ROUTER_SSH_PORT || "22",
    ROUTER_KNOWN_HOSTS: KNOWN_HOSTS_FILE,
    VERSION: version,
  };

  try {
    // Stop any stale instance before swapping the binary.
    output.push(`[${ts()}] Stopping existing agent (if any)…`);
    try {
      await runRouterCommand(
        "/etc/init.d/vpn-manager stop 2>/dev/null || true; pkill -f '[v]pn-manager' 2>/dev/null || true; sleep 1; echo stopped",
        20_000,
      );
    } catch {
      output.push(`[${ts()}] Could not stop existing agent — continuing`);
    }

    await ensureAgentConfig(output);

    output.push(`[${ts()}] Installing v${version} from dashboard image…`);
    const routerArch = process.env.ROUTER_ARCH || "armv7";
    await run("sh", [path.join(AGENT_DIR, "scripts", "deploy.sh"), `bin/vpn-manager-${routerArch}`], AGENT_DIR, sshEnv);

    // The agent installs its own router packages (WireGuard, OpenVPN, pbr).
    output.push(`[${ts()}] Checking router dependencies…`);
    // A failed install (router offline, no space) must not leave the agent stopped.
    try {
      const deps = await runRouterCommand("/usr/sbin/vpn-manager -install-deps 2>&1", 300_000);
      output.push(...deps.stdout.split("\n").filter(Boolean).map((l) => `[out] ${l}`));
      if (/installed:.*wireguard-tools/.test(deps.stdout)) {
        output.push(`[${ts()}] ⚠ WireGuard was just installed — reboot the router once before connecting a WireGuard tunnel`);
      }
    } catch (e) {
      const detail = (e as { stdout?: string }).stdout?.trim() || (e instanceof Error ? e.message : String(e));
      output.push(`[${ts()}] ⚠ Dependency install failed: ${detail}`);
    }

    output.push(`[${ts()}] Starting vpn-manager service…`);
    await runRouterCommand(
      "/etc/init.d/vpn-manager enable; /etc/init.d/vpn-manager restart; sleep 2; echo started",
      30_000,
    );

    output.push(`[${ts()}] Verifying deployed agent…`);
    // procd needs a few seconds to start the daemon; poll instead of judging too early.
    let status = await agentStatus(true);
    const deadline = Date.now() + 20_000;
    while (status.status !== "online" && Date.now() < deadline) {
      await sleep(1_500);
      status = await agentStatus(true);
    }

    if (status.status === "online") {
      output.push(`[${ts()}] Agent v${status.daemon.version} online and compatible ✓ (${status.daemon.latencyMs}ms)`);
      // Confirm the daemon can still read its state and list connections.
      try {
        const res = await fetch(`${vpnApiBase()}/api/v1/vpn/connections`, {
          headers: process.env.VPN_API_TOKEN ? { Authorization: `Bearer ${process.env.VPN_API_TOKEN}` } : {},
          signal: AbortSignal.timeout(8_000),
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as { connections?: { up?: boolean; state?: string }[] };
          const conns = data.connections ?? [];
          const up = conns.filter((c) => c.up || c.state === "connected").length;
          output.push(`[${ts()}] State check: ${conns.length} tunnel(s) known, ${up} up ✓`);
        } else {
          output.push(`[${ts()}] State check returned HTTP ${res.status}`);
        }
      } catch (e) {
        output.push(`[${ts()}] State check skipped: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else {
      output.push(`[${ts()}] ⚠ Agent did not report online within 20s (state: ${status.status})`);
      if (status.agent.installedVersion) {
        output.push(`[${ts()}] Installed: v${status.agent.installedVersion} (${status.agent.binary ?? "?"})`);
      }
      if (status.daemon.error) output.push(`[${ts()}] Daemon error: ${status.daemon.error}`);
    }

    output.push(`[${ts()}] Done ${status.status === "online" ? "✓" : "with warnings"}`);
    return NextResponse.json({ ok: status.status === "online", version, status, output });
  } catch (e) {
    output.push(`[${ts()}] Error: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ ok: false, version, output }, { status: 500 });
  }
}

// Remove the deployed agent. Keeps /etc/vpn-manager/config.json and the data
// dir so a redeploy keeps profiles, secrets and policies.
export async function DELETE(req: NextRequest) {
  // The agent is OpenWrt software; never push it to another router OS.
  if ((await getPlatform()) !== "openwrt") {
    return NextResponse.json({ ok: false, error: "The agent only installs on OpenWrt", output: ["The agent only installs on OpenWrt"] }, { status: 400 });
  }

  if (!(await requireDashboardPassword(req.headers.get("x-dashboard-password")))) {
    return NextResponse.json({ error: "Dashboard password required to remove the agent" }, { status: 403 });
  }
  const purge = req.nextUrl.searchParams.get("purge") === "1";
  const output: string[] = [];
  output.push(`[${ts()}] ${purge ? "Clean reset" : "Removing"} vpn-manager on ${routerSshTarget()}…`);

  const lines = [
    "/etc/init.d/vpn-manager stop 2>/dev/null || true",
    "/etc/init.d/vpn-manager disable 2>/dev/null || true",
    "pkill -f '[v]pn-manager' 2>/dev/null || true",
    "sleep 1",
    "rm -f /etc/init.d/vpn-manager /usr/sbin/vpn-manager /usr/sbin/vpn-manager-* /etc/vpn-manager/version",
  ];

  if (purge) {
    const dataDir = agentDataDir();
    lines.push(
      "# remove manager-owned UCI interfaces + peers",
      "for s in $(uci show network | grep '=interface' | cut -d. -f2 | cut -d= -f1 | grep '^vpn_'); do uci -q delete \"network.$s\"; done",
      "for s in $(uci show network | grep '=wireguard_vpn_' | cut -d. -f2 | cut -d= -f1); do uci -q delete \"network.$s\"; done",
      "# remove vpnman_* firewall zones and forwarding rules",
      "while true; do k=$(uci show firewall | grep 'vpnman_' | cut -d. -f1-2 | head -n1); [ -z \"$k\" ] && break; uci -q delete \"$k\"; done",
      "uci commit network 2>/dev/null || true",
      "uci commit firewall 2>/dev/null || true",
      "# disable managed pbr config so all traffic returns to WAN",
      "printf \"config pbr 'config'\\n\\toption enabled '0'\\n\" > /etc/config/pbr",
      "service pbr reload 2>/dev/null || true",
      "# remove config + persisted data",
      "rm -rf /etc/vpn-manager",
      `rm -rf '${dataDir}'`,
      "/etc/init.d/network reload 2>/dev/null || true",
      "service firewall reload 2>/dev/null || true",
      "echo purged",
    );
  } else {
    lines.push(
      "echo removed",
      "ls /usr/sbin/vpn-manager* /etc/init.d/vpn-manager 2>/dev/null || echo 'no agent files left'",
    );
  }

  try {
    const { stdout, stderr } = await runRouterCommand(lines.join("\n"), 120_000);
    if (stdout) output.push(...stdout.split("\n").filter(Boolean).map((l) => `[out] ${l}`));
    if (stderr) output.push(...stderr.split("\n").filter(Boolean).map((l) => `[err] ${l}`));
    output.push(
      purge
        ? `[${ts()}] Clean reset done ✓ — agent, config, data, UCI and pbr state removed`
        : `[${ts()}] Agent removed ✓ — config.json and data dir kept`,
    );
    const status = await agentStatus(true);
    return NextResponse.json({ ok: true, status, output });
  } catch (e) {
    output.push(`[${ts()}] Error: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ ok: false, output }, { status: 500 });
  }
}
