import { NextResponse } from "next/server";
import { ubus } from "@/lib/router";

export const dynamic = "force-dynamic";

type RawProc = Record<string, unknown>;

function toNum(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = parseFloat(v.replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

// busybox top reports VSZ with a unit suffix: "729m", "8500" (kB), "1.2g".
function parseSize(v: unknown): number {
  if (typeof v === "number") return v * 1024;
  if (typeof v !== "string") return 0;
  const m = v.trim().toLowerCase().match(/^([0-9.]+)\s*([kmgt]?)b?$/);
  if (!m) return toNum(v) * 1024;
  const n = parseFloat(m[1]);
  const mult =
    m[2] === "k" ? 1024 : m[2] === "m" ? 1024 ** 2 : m[2] === "g" ? 1024 ** 3 : m[2] === "t" ? 1024 ** 4 : 1024;
  return Number.isFinite(n) ? n * mult : 0;
}

export async function GET() {
  try {
    const [info, procList] = await Promise.all([
      ubus("system", "info", {}).catch(() => null),
      ubus("luci", "getProcessList", {}).catch(() => null),
    ]);

    const mem = info?.memory ?? {};
    const total = toNum(mem.total);
    const rows: RawProc[] = procList?.result ?? [];

    const processes = rows
      .map((p) => {
        const vsz = parseSize(p.vsz ?? p.VSZ);
        return {
          pid: p.pid ?? p.PID,
          user: String(p.user ?? p.USER ?? ""),
          command: String(p.command ?? p.COMMAND ?? ""),
          vsz,
          memPct: total > 0 ? Math.round((vsz / total) * 100) : 0,
        };
      })
      .filter((p) => p.vsz > 0)
      .sort((a, b) => b.vsz - a.vsz)
      .slice(0, 20);

    return NextResponse.json({
      memory: {
        total,
        free: toNum(mem.free),
        available: toNum(mem.available),
        cached: toNum(mem.cached),
        buffered: toNum(mem.buffered),
        shared: toNum(mem.shared),
      },
      processes,
      updatedAt: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
