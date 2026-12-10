
import { NextResponse } from "next/server";
import { runRouterCommand } from "@/lib/vpn-agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type DiagnosticTool = "ping" | "traceroute" | "nslookup";

function isIPv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;

  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const number = Number(part);
    return number >= 0 && number <= 255;
  });
}

function isHostname(value: string): boolean {
  const hostname = value.endsWith(".") ? value.slice(0, -1) : value;

  if (!hostname || hostname.length > 253) return false;

  // Allow normal hostnames, including single-label LAN names.
  const labels = hostname.split(".");

  return labels.every(
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(label)
  );
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const tool = body?.tool as DiagnosticTool;
    const target =
      typeof body?.target === "string" ? body.target.trim() : "";

    if (!["ping", "traceroute", "nslookup"].includes(tool)) {
      return NextResponse.json(
        { error: "Invalid diagnostic tool." },
        { status: 400 }
      );
    }

    if (!target || target.length > 253) {
      return NextResponse.json(
        { error: "Please enter a valid target." },
        { status: 400 }
      );
    }

    if (tool === "ping" && !isIPv4(target)) {
      return NextResponse.json(
        { error: "Ping requires a valid IPv4 address." },
        { status: 400 }
      );
    }

    if (tool === "traceroute" && !isIPv4(target)) {
      return NextResponse.json(
        { error: "Traceroute requires a valid IPv4 address." },
        { status: 400 }
      );
    }

    if (
      tool === "nslookup" &&
      !isIPv4(target) &&
      !isHostname(target)
    ) {
      return NextResponse.json(
        { error: "Enter a valid hostname or IPv4 address." },
        { status: 400 }
      );
    }

    // Only validated targets are interpolated into these fixed commands.
    const commands: Record<DiagnosticTool, string> = {
      ping: `ping -4 -c 4 ${target}`,
      traceroute: `traceroute -4 -m 20 -w 2 ${target}`,
      nslookup: `nslookup ${target}`,
    };

    const timeouts: Record<DiagnosticTool, number> = {
      ping: 15_000,
      traceroute: 50_000,
      nslookup: 15_000,
    };

    const started = Date.now();

    // Capture the command exit status without discarding useful output
    // when ping reports packet loss or traceroute encounters a problem.
    const remoteCommand =
      `${commands[tool]} 2>&1; ` +
      `code=$?; printf '\\n__DIAG_EXIT_CODE:%s\\n' "$code"`;

    const result = await runRouterCommand(
      remoteCommand,
      timeouts[tool]
    );

    const marker = result.stdout.match(
      /__DIAG_EXIT_CODE:(\d+)\s*$/
    );

    const exitCode = marker ? Number(marker[1]) : null;

    const output = result.stdout
      .replace(/\n?__DIAG_EXIT_CODE:\d+\s*$/, "")
      .trim()
      .slice(0, 20_000);

    return NextResponse.json(
      {
        tool,
        target,
        output: output || "The command returned no output.",
        exitCode,
        durationMs: Date.now() - started,
        success: exitCode === 0,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    const err = error as Error & {
      stdout?: string;
      stderr?: string;
    };

    const output = [err.stdout, err.stderr]
      .filter(Boolean)
      .join("\n")
      .trim();

    return NextResponse.json(
      {
        error: err.message || "Unable to execute diagnostic command.",
        output: output || undefined,
      },
      { status: 502 }
    );
  }
}
