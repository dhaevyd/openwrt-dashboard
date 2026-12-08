import { adguard } from "@/lib/router";
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const { action, params = {} } = await req.json();
  try {
    let result;
    switch (action) {
      case "rewrite_add":
        result = await adguard("/control/rewrite/add", "POST", { domain: params.domain, answer: params.answer });
        break;
      case "rewrite_delete":
        result = await adguard("/control/rewrite/delete", "POST", { domain: params.domain, answer: params.answer });
        break;
      case "filter_set_enabled":
        result = await adguard("/control/filtering/set_url", "POST", {
          url: params.url, enabled: params.enabled, whitelist: false,
          data: { url: params.url, name: params.name, enabled: params.enabled },
        });
        break;
      case "filter_add":
        result = await adguard("/control/filtering/add_url", "POST", { url: params.url, name: params.name, whitelist: false });
        break;
      case "filter_delete":
        result = await adguard("/control/filtering/remove_url", "POST", { url: params.url, whitelist: false });
        break;
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
