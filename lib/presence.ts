// Who is on the network right now. A DHCP lease only says who was here, so this
// asks the router: WiFi associations, then a live ARP check for everyone else.
import { log } from "./logger";
import { runRouterCommand } from "./vpn-agent";

export type Presence = {
  wifi: Set<string>;           // MACs associated to the router's own radios
  online: Map<string, string>; // MAC -> IPv4 that answered just now
  checked: boolean;            // false when the router could not be asked
};

const CACHE_MS = 15_000;
let cache: { at: number; value: Promise<Presence> } | null = null;

const isIPv4 = (ip: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(ip);

export function presenceScript(ips: string[]): string {
  const known = [...new Set(ips.filter(isIPv4))].map((ip) => `'${ip}'`).join(" ");
  return `
for d in $(iwinfo 2>/dev/null | awk '/ESSID/{print $1}'); do
  iwinfo "$d" assoclist 2>/dev/null | awk '/^[0-9A-Fa-f][0-9A-Fa-f]:/{print "W " $1}'
done
table=$(ip -4 neigh show)
for ip in $( { printf '%s\\n' ${known}; printf '%s\\n' "$table" | awk '{print $1}'; } | sort -u ); do
  (
    line=$(printf '%s\\n' "$table" | awk -v ip="$ip" '$1 == ip {print; exit}')
    case "$line" in *REACHABLE*|*PERMANENT*) exit 0 ;; esac
    set -- $line
    # Forget the old entry, so only a fresh answer can bring it back.
    [ "$2" = dev ] && ip neigh flush to "$ip" dev "$3" >/dev/null 2>&1
    ping -c 1 -W 1 "$ip" >/dev/null 2>&1 && echo "P $ip"
  ) &
done
wait
ip -4 neigh show | sed 's/^/N /'
`;
}

export function parsePresence(out: string): Presence {
  const wifi = new Set<string>();
  const online = new Map<string, string>();
  const replied = new Set<string>();
  for (const line of out.split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === "W") wifi.add(parts[1].toLowerCase());
    else if (parts[0] === "P") replied.add(parts[1]);
    else if (parts[0] === "N") {
      const at = parts.indexOf("lladdr");
      // STALE and FAILED prove nothing about now.
      if (at > 0 && (parts[parts.length - 1] === "REACHABLE" || replied.has(parts[1]))) {
        online.set(parts[at + 1].toLowerCase(), parts[1]);
      }
    }
  }
  return { wifi, online, checked: true };
}

export function getPresence(ips: string[]): Promise<Presence> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const value = runRouterCommand(presenceScript(ips), 20_000)
    .then((r) => parsePresence(r.stdout))
    .catch((e): Presence => {
      log.warn("presence check failed", { err: String(e) });
      cache = null;
      return { wifi: new Set(), online: new Map(), checked: false };
    });
  cache = { at: Date.now(), value };
  return value;
}

// The router agent calls a device online while it holds a lease. Replace that
// with the live answer; keep the agent's view only if the router can't be asked.
export async function markOnline<T extends { mac: string; ip?: string; online?: boolean }>(devices: T[]): Promise<T[]> {
  const presence = await getPresence(devices.flatMap((d) => d.ip ?? []));
  if (!presence.checked) return devices;
  return devices.map((d) => {
    const mac = d.mac.toLowerCase();
    return { ...d, online: presence.wifi.has(mac) || presence.online.has(mac) };
  });
}
