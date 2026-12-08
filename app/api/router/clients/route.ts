import { ubus } from "@/lib/router";
import { NextResponse } from "next/server";
import fs from "fs";

export async function GET() {
  // Try ubus dhcp leases first, fall back to parsing lease file via SSH isn't available
  // so we use the rpcd luci API
  const leases = await ubus("luci-rpc", "getDHCPLeases", {}).catch(() => null)
    ?? await ubus("dhcp", "ipv4leases", {}).catch(() => null);

  // Also get wifi associations for online status
  const [assoc1, assoc2] = await Promise.all([
    ubus("iwinfo", "assoclist", { device: "phy1-ap0" }).catch(() => null),
    ubus("iwinfo", "assoclist", { device: "phy0-ap0" }).catch(() => null),
  ]);

  const wifiMacs = new Set<string>();
  for (const assoc of [assoc1, assoc2]) {
    if (assoc?.results) {
      for (const r of assoc.results) wifiMacs.add(r.mac?.toLowerCase());
    }
  }

  // rpcd returns { dhcp_leases: [...] }; tolerate the older { leases: [...] } shape.
  const leaseList: unknown = Array.isArray(leases)
    ? leases
    : (leases?.dhcp_leases ?? leases?.leases ?? []);
  const rows = Array.isArray(leaseList) ? leaseList : [];

  const clients = rows.map((l: {
    macaddr?: string; mac?: string;
    ipaddr?: string; ip?: string;
    hostname?: string; name?: string;
    expires?: number;
  }) => ({
    mac: (l.macaddr ?? l.mac ?? "").toLowerCase(),
    ip: l.ipaddr ?? l.ip ?? "",
    hostname: l.hostname ?? l.name ?? "Unknown",
    expires: l.expires,
    wifi: wifiMacs.has((l.macaddr ?? l.mac ?? "").toLowerCase()),
  }));

  return NextResponse.json({ clients });
}
