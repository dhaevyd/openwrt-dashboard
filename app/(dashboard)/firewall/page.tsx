import { ubus } from "@/lib/router";
import { getPlatform } from "@/lib/platform";
import { UnifiFirewallView } from "../unifi-views";
import { FirewallClient } from "./firewall-client";

export default async function FirewallPage() {
  if ((await getPlatform()) === "unifi") return <UnifiFirewallView />;
  const [zonesResult, rulesResult] = await Promise.all([
    ubus("uci", "get", { config: "firewall", type: "zone" }).catch(() => null),
    ubus("uci", "get", { config: "firewall", type: "rule" }).catch(() => null),
  ]);

  const zones = Object.entries(zonesResult?.values ?? {}).map(([id, v]: [string, unknown]) => {
    const z = v as { name?: string; input?: string; output?: string; forward?: string; masq?: string; mtu_fix?: string };
    return {
      id,
      name: z.name ?? id,
      input: z.input ?? "",
      output: z.output ?? "",
      forward: z.forward ?? "",
      masq: z.masq,
      mtu_fix: z.mtu_fix,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const rules = Object.entries(rulesResult?.values ?? {}).map(([id, v]: [string, unknown]) => {
    const r = v as { name?: string; src?: string; dest?: string; proto?: string; target?: string; src_port?: string; dest_port?: string };
    return {
      id,
      name: r.name ?? id,
      src: r.src,
      dest: r.dest,
      proto: r.proto,
      target: r.target,
      src_port: r.src_port,
      dest_port: r.dest_port,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  return <FirewallClient zones={zones} rules={rules} />;
}
