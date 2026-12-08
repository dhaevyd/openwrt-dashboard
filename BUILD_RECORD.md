---
name: project-d4rk-dashboard
description: "d4rknetwork router dashboard — build progress, what's done and what's left"
metadata:
  node_type: memory
  type: project
  originSessionId: d5f7f750-56b6-4183-920d-160ea38a06a5
  modified: 2026-12-07T07:38:33.711Z
---

# d4rknetwork Dashboard — Build Record

App lives at: `docker-vm:/home/dami/python/D4rknetwork/dashapp/`
Dev server: `ssh docker-vm "tail -f /tmp/d4rk-dev.log"` | URL: `http://192.168.2.203:53000`
Stack: Next.js 15 App Router, TypeScript, Tailwind, Lucide icons, Recharts

**Why:** Full router dashboard built on OpenWrt ubus JSON-RPC API + AdGuard Home HTTP API.

**How to apply:** When continuing this project, check this file first to know the current state before making changes.

---

## ✅ DONE

### VPN Manager (router-side daemon + `/vpn` page) — 2026-12-07
- Separate Go daemon `vpn-manager` on the router (`docker-vm:/home/dami/work/vpn-manager`), procd-supervised:
  - config `/etc/vpn-manager/config.json` (0600), key `/etc/vpn-manager/secrets.key`, snapshot `/etc/vpn-manager/recovery.json`
  - data on USB: `/mnt/wrt-storage/vpn-data/{database,logs,backups}` — refuses to start unless the data dir sits on a non-root mount (fail closed)
  - SQLite schema v3 (profiles/connections/policies/events), `VACUUM INTO` backups kept 7, AES-256-GCM at rest for profile secrets
- WireGuard tunnels: `.conf` import → validated → UCI/netifd interface (`vpn_<id>`), connect/disconnect, `wg show` peer stats
- Policy routing via `pbr` (installed on router): scope default/device(MAC)/network(CIDR), route_mode profile/wan, `fallback=block` ⇒ `strict_enforcement` (kill switch); apply is transactional with verify + rollback
- Boot/crash recovery: orphan cleanup → restore tunnels → reapply routing, before the API listens
- HTTP API on `:8787` (bearer token), SSE event feed, provider capability registry
- Dashboard `/vpn`: tunnel cards (state, iface, addresses, MTU, uptime), peer table, import modal, connect/disconnect/delete, routing policy editor with device dropdown + fail-closed badge
- Dashapp image now builds locally (`dashapp/Dockerfile`), container `d4rk-router` runs `d4rk-router:latest` on `:53000`
- Env additions in `dashapp/.env`: `VPN_API_URL`, `VPN_API_TOKEN`

### Infrastructure
- `lib/router.ts` — `ubus()` and `adguard()` fetch helpers with 25-min token cache
- `app/api/router/action/route.ts` — POST handler for: `reboot`, `interface_up/down/renew`, `wifi_up/down/reconf`, `uci_get/set/commit/apply`, `network_reload`, `password_set` (via `luci.setPassword`), `service_action` (rc.init), `port_forward_add`, `port_forward_delete`, `client_save`, `client_delete`
- `app/api/adguard/action/route.ts` — POST handler for: `rewrite_add`, `rewrite_delete`, `filter_set_enabled`, `filter_add`, `filter_delete`
- `app/api/router/bandwidth/route.ts` — GET `?device=br-lan` returns last 30s of RX/TX rates computed from `luci.getRealtimeStats`
- CSS theming: dark (default) + light mode (`#fffdf7` base), `--nav-active-text`, `--nav-hover` CSS vars, theme toggle in sidebar

### Components
- `components/dashboard/sidebar.tsx` — responsive sidebar + mobile drawer, `NEXT_PUBLIC_ROUTER_NAME` for display name, theme toggle
- `components/bandwidth-sparkline.tsx` — polling SVG sparkline (polls `/api/router/bandwidth` every 3s), shows RX (green) + TX (indigo)
- `components/ui/card.tsx`, `badge.tsx` — Card/CardHeader/CardTitle, Badge with variants

### Pages

#### Overview (`/`)
- CPU load, Memory%, Online device count (via `getHostHints`), DNS blocked%
- WAN status card → links to `/network`
- AdGuard Home card → links to `/adguard`
- WiFi radio cards → link to `/wifi`
- Clients card → links to `/clients`
- DNS Blocked card → links to `/adguard`
- Router name from `NEXT_PUBLIC_ROUTER_NAME` env var
- Model + OS from live `system.board` pull

#### Clients (`/clients`)
- Full table: all static + dynamic clients merged (128 static UCI entries + dynamic leases + hostHints)
- Columns: Device icon, Hostname, IP, MAC, Connection type (WiFi/LAN), Reservation type (Static/Dynamic), Online status — all sortable both ways
- Device type icons: auto-detected from MAC OUI + hostname keywords (vm, lxc, server, laptop, phone, tv, etc.)
- 3-dot row menu → Edit modal: rename hostname, change IP, device type dropdown, static reservation checkbox toggle
- Save creates/updates UCI dhcp host entry; uncheck static deletes it
- `DeviceType` exported from `page.tsx`, imported by `clients-table.tsx`

#### Network (`/network`)
- WAN + LAN live bandwidth sparklines (polling, real-time)
- Interface list: Up/Down/Renew buttons per interface, IP addresses, DNS servers, uptime
- Port forwarding table: view all DNAT rules, delete existing, add new (name, ext port, dest IP, dest port, proto)

#### WiFi (`/wifi`)
- Per-radio info: BSSID, channel, TX power, noise, mode, HT mode, country, hardware
- Associated stations table: MAC, signal (dBm), noise, TX/RX rate (Mbps), packet counts
- WiFi up/down/reconf action buttons

#### Activity/Logs (`/logs`)
- **Tab 1 — DNS Log**: AdGuard querylog (200 entries), blocked entries highlighted red
- **Tab 2 — Processes**: `luci.getProcessList` — PID, User, CPU%, MEM%, VSZ, Command; sortable by CPU/MEM; kernel threads dimmed
- **Tab 3 — Connections**: `luci.getConntrackList` — src/dst/port, protocol, bytes, timeout; sorted by bytes desc

#### AdGuard (`/adguard`)
- **Tab 1 — Overview**: stat tiles (Total Queries green, Blocked red, Safe Browsing amber, Avg Response indigo) + top blocked domains, queried domains, top clients
- **Tab 2 — Query Log**: searchable by domain or client IP, 200 entries, status colored
- **Tab 3 — DNS Rewrites**: table of domain→answer rewrites, add new, delete existing
- **Tab 4 — Blocklists**: filter list with rules count + last updated, enable/disable toggle, add new URL
- Auto-revalidates every 60s

#### Settings (`/settings`)
- Router info: model, firmware, kernel, URLs from env
- System actions: Reboot button
- Change password form (calls `luci.setPassword`)
- Init services list (`rc.list`): running/stopped/enabled status, Start/Stop/Enable/Disable buttons

---

## ❌ REMAINING (~20 features)

### Overview
- [x] Live bandwidth sparklines on the overview WAN card
- [x] CPU temp (via rpcd ACL on thermal zones), storage rows with free space + dropdown
- [x] WAN total received/sent (device counters)

### Clients
- [ ] Kick/ban WiFi client button (`hostapd.del_client`) — **blocked**: hostapd not in LuCI ACL
- [ ] Persistent hostname labels stored on router via UCI `d4rk` config — **blocked**: `d4rk` config not in LuCI ACL (returns `[6]` permission denied). Need to add `d4rk` to `/usr/share/rpcd/acl.d/` and `service rpcd restart`.

### WiFi
- [ ] Edit SSID/password/channel (UCI `wireless` → `network.wireless.reconf`)
- [ ] Scan for nearby networks (`iwinfo.scan`)
- [ ] Per-client signal strength bars (assoclist already fetched, just display improvement)
- [ ] Kick client button per WiFi row (same ACL blocker as above)

### Settings
- [ ] Timezone picker (`luci.getTimezones` + UCI `system.@system[0].timezone`)
- [ ] Firmware upgrade flow (`rpc-sys.upgrade_test` → `upgrade_start`)
- [ ] Installed packages list (`rpc-sys.packagelist`)

### New Pages (not yet created)
- [ ] **Firewall page** (`/firewall`) — dedicated page for firewall zones + rules (port forwarding already on network page)
- [ ] **Containers page** (`/containers`) — `container.list/state/start/stop`
- [ ] **Storage page** (`/storage`) — `luci.getBlockDevices`, `luci.getMountPoints`, `luci.getUSBDevices`

### ACL blockers (requires router SSH to fix)
Both `hostapd` client management and `d4rk` UCI config require adding entries to the LuCI ubus ACL:
1. Create `/usr/share/rpcd/acl.d/d4rk.json` with read/write for `d4rk` UCI + hostapd access
2. `service rpcd restart` on the router
Then re-test with the dashboard.

---

## Key API Facts (confirmed working)

| Call | Returns |
|------|---------|
| `ubus("system","board")` | `{model, kernel, release:{distribution,version}}` |
| `ubus("system","info")` | `{memory:{total,available}, load:[],uptime}` |
| `ubus("luci","getRealtimeStats",{mode:"interface",device})` | `[[ts,rx_bytes,rx_pkts,tx_bytes,tx_pkts],...]` — 60 samples |
| `ubus("luci","getProcessList",{})` | `{result:[{PID,USER,"%CPU","%MEM",COMMAND}]}` |
| `ubus("luci","getConntrackList",{})` | `{result:[{src,dst,sport,dport,layer4,bytes,timeout}]}` |
| `ubus("luci-rpc","getHostHints",{})` | `{mac:{ipaddrs:[],name}}` — ipaddrs populated = online |
| `ubus("luci-rpc","getDHCPLeases",{})` | `{dhcp_leases:[{macaddr,ipaddr,hostname}]}` |
| `ubus("uci","get",{config:"dhcp",type:"host"})` | `{values:{cfgID:{name,ip,mac}}}` — 128 static entries |
| `ubus("uci","get",{config:"firewall",type:"redirect"})` | `{values:{cfgID:{name,src_dport,dest_ip,dest_port}}}` |
| `ubus("rc","list",{})` | `{svcname:{start,stop,enabled,running}}` |
| `ubus("rc","init",{name,action})` | start/stop/enable/disable a service |
| `adguard("/control/stats")` | `{num_dns_queries, top_blocked_domains:[{d:n}], ...}` |
| `adguard("/control/rewrite/list")` | `[{domain,answer,enabled}]` |
| `adguard("/control/filtering/status")` | `{filters:[{id,url,name,rules_count,enabled}]}` |
| `adguard("/control/querylog?limit=N")` | `{data:[{time,question,client,reason,elapsedMs}]}` |

---

## Env vars (`.env` on docker-vm)
```
ROUTER_URL=http://192.168.2.1
ROUTER_USER=root
ROUTER_PASS=Qwerty=009
ADGUARD_URL=http://192.168.2.1:8080
ADGUARD_USER=dami
ADGUARD_PASS=Qazwsxedc009
PORT=53000
HOSTNAME=0.0.0.0
NEXT_PUBLIC_ROUTER_NAME=d4rknetwork
```
