import { ubus } from "@/lib/router";
import { NextResponse } from "next/server";

export async function GET() {
  const [interfaces, routes] = await Promise.all([
    ubus("network.interface", "dump"),
    ubus("network", "get_routes", {}).catch(() => null),
  ]);

  return NextResponse.json({
    interfaces: interfaces?.interface ?? [],
    routes: routes?.routes ?? [],
  });
}
