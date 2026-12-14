// Works out which router OS ROUTER_URL points at. ROUTER_TYPE overrides.
import http from "node:http";
import https from "node:https";

export type Platform = "openwrt" | "unifi";

let detected: { url: string; platform: Platform } | null = null;

// Sends no credentials: we do not yet know what is on the other end.
function probe(target: string, body?: string): Promise<{ status: number; text: string } | null> {
  return new Promise((resolve) => {
    const lib = target.startsWith("https:") ? https : http;
    const req = lib.request(
      target,
      { method: body ? "POST" : "GET", rejectUnauthorized: false, timeout: 4_000 },
      (res) => {
        let text = "";
        res.on("data", (c) => (text = (text + c).slice(0, 2_000)));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
    req.end(body);
  });
}

export async function getPlatform(): Promise<Platform> {
  const forced = (process.env.ROUTER_TYPE || "").trim().toLowerCase();
  if (forced === "openwrt" || forced === "unifi") return forced;

  const url = (process.env.ROUTER_URL || "").trim().replace(/\/+$/, "");
  if (!url) return "openwrt";
  if (detected?.url === url) return detected.platform;

  const ubus = await probe(`${url}/ubus`, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "list", params: ["00000000000000000000000000000000", "session"] }));
  if (ubus?.text.includes('"jsonrpc"')) {
    detected = { url, platform: "openwrt" };
    return "openwrt";
  }

  let host: string;
  try {
    host = new URL(url).host;
  } catch {
    return "openwrt";
  }
  // A UniFi console refuses the integration API without a key rather than 404ing.
  const unifi = await probe(`https://${host}/proxy/network/integration/v1/info`);
  if (unifi && [200, 401].includes(unifi.status)) {
    detected = { url, platform: "unifi" };
    return "unifi";
  }

  // Unreachable or unknown: keep the old behaviour and probe again next time.
  return "openwrt";
}
