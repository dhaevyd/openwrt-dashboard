import { NextRequest, NextResponse } from "next/server";
import { getPlatform } from "@/lib/platform";
import { requireDashboardPassword } from "@/lib/auth";
import {
  unifiClientAction,
  unifiCreateVoucher,
  unifiDeleteVoucher,
  unifiPortCycle,
  unifiRestartDevice,
  unifiSetFirewallPolicyEnabled,
  unifiSetNetworkEnabled,
  unifiSetWifiEnabled,
} from "@/lib/unifi";
import { unifiSetTrafficRouteEnabled } from "@/lib/unifi-local";

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export async function POST(req: NextRequest) {
  if ((await getPlatform()) !== "unifi") {
    return NextResponse.json({ error: "UniFi actions are only available when connected to UniFi OS" }, { status: 400 });
  }

  const { action, params = {} } = (await req.json().catch(() => ({}))) as {
    action?: string;
    params?: Record<string, unknown>;
  };

  try {
    let result: unknown;
    switch (action) {
      case "device_restart": {
        const id = String(params.id ?? "");
        if (!SAFE_ID.test(id)) return NextResponse.json({ error: "Invalid device ID" }, { status: 400 });
        const pw = (typeof params.dashboardPassword === "string" ? params.dashboardPassword : "") || req.headers.get("x-dashboard-password") || "";
        if (!(await requireDashboardPassword(pw))) {
          return NextResponse.json({ error: "Dashboard password required to restart a UniFi device" }, { status: 403 });
        }
        result = await unifiRestartDevice(id);
        break;
      }
      case "port_cycle": {
        const id = String(params.id ?? "");
        const portIdx = Number(params.portIdx);
        if (!SAFE_ID.test(id) || !Number.isInteger(portIdx) || portIdx < 1 || portIdx > 128) {
          return NextResponse.json({ error: "Invalid device or port" }, { status: 400 });
        }
        result = await unifiPortCycle(id, portIdx);
        break;
      }
      case "client_reconnect":
      case "client_block":
      case "client_unblock": {
        const id = String(params.id ?? "");
        if (!SAFE_ID.test(id)) return NextResponse.json({ error: "Invalid client ID" }, { status: 400 });
        const map = {
          client_reconnect: "RECONNECT",
          client_block: "BLOCK",
          client_unblock: "UNBLOCK",
        } as const;
        result = await unifiClientAction(id, map[action]);
        break;
      }
      case "wifi_toggle": {
        const id = String(params.id ?? "");
        if (!SAFE_ID.test(id) || typeof params.enabled !== "boolean") {
          return NextResponse.json({ error: "Invalid WiFi toggle params" }, { status: 400 });
        }
        result = await unifiSetWifiEnabled(id, params.enabled);
        break;
      }
      case "network_toggle": {
        const id = String(params.id ?? "");
        if (!SAFE_ID.test(id) || typeof params.enabled !== "boolean") {
          return NextResponse.json({ error: "Invalid network toggle params" }, { status: 400 });
        }
        result = await unifiSetNetworkEnabled(id, params.enabled);
        break;
      }
      case "voucher_create": {
        const mins = Number(params.timeLimitMinutes ?? 60);
        if (!Number.isFinite(mins) || mins < 1 || mins > 525600) {
          return NextResponse.json({ error: "Invalid voucher duration" }, { status: 400 });
        }
        result = await unifiCreateVoucher({
          name: typeof params.name === "string" ? params.name.slice(0, 64) : "Guest",
          timeLimitMinutes: Math.round(mins),
        });
        break;
      }
      case "voucher_delete": {
        const id = String(params.id ?? "");
        if (!SAFE_ID.test(id)) return NextResponse.json({ error: "Invalid voucher ID" }, { status: 400 });
        result = await unifiDeleteVoucher(id);
        break;
      }
      case "firewall_policy_toggle": {
        const id = String(params.id ?? "");
        if (!SAFE_ID.test(id) || typeof params.enabled !== "boolean") {
          return NextResponse.json({ error: "Invalid firewall policy toggle params" }, { status: 400 });
        }
        result = await unifiSetFirewallPolicyEnabled(id, params.enabled);
        break;
      }
      case "traffic_route_toggle": {
        const id = String(params.id ?? "");
        if (!SAFE_ID.test(id) || typeof params.enabled !== "boolean") {
          return NextResponse.json({ error: "Invalid traffic route toggle params" }, { status: 400 });
        }
        result = await unifiSetTrafficRouteEnabled(id, params.enabled);
        break;
      }
      default:
        return NextResponse.json({ error: "Unknown UniFi action" }, { status: 400 });
    }
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
