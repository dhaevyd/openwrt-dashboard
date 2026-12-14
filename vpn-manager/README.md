# vpn-manager

OpenWrt VPN Manager daemon for the d4rknetwork dashboard.

Runs as a procd-supervised service on the router, owns VPN tunnels and policy
routing, and exposes a versioned HTTP API to the dashboard.

## Status

Shipped milestones:

- **M1** config load + validation, USB-mount guard (fail closed), SQLite
  (`<data_dir>/database/vpn.db`, WAL), file+stderr logging, `/healthz`,
  bearer-auth API, procd init script
- **M2** versioned migrations (profiles/connections/policies/events),
  `VACUUM INTO` backups (startup + shutdown, keep 7), `recovery.json` on
  internal flash written atomically
- **M3** WireGuard driver: `.conf` import → validated → AES-256-GCM at rest →
  UCI sections → netifd owns the interface; up/down; `wg show` statistics;
  secrets never returned by the API
- **M4** policy routing through `pbr`: device (MAC) / network (CIDR) / default
  scopes, transactional apply with verify + rollback, `strict_enforcement`
  (fail-closed) when any policy uses `fallback=block`
- **M6** boot/crash recovery: orphan cleanup → restore tunnels → reapply
  routing, all before the API starts serving
- Events (SSE) and provider capability registry; dashboard `/vpn` page with
  tunnel controls and a routing policy editor

OpenVPN: upload a client `.ovpn` with inline certificates. The agent
installs its router packages itself when deployed.

Not implemented: provider login adapters
(Proton/Windscribe), `apk` package build not run end-to-end yet.

## Layout

```
cmd/vpn-manager/          main entrypoint
internal/config/          config load + validate
internal/storage/         mount guard, sqlite open, migrations
internal/api/             HTTP API (v1), auth middleware
internal/logging/         slog setup (stderr + file)
configs/                  example config
packaging/openwrt/files/  procd init script
scripts/                  deploy + config generation helpers
```

## Build

```sh
make build          # host binary (dev)
make build-router   # statically linked armv7 build for OpenWrt (CGO/musl)
```

Cross builds need the OpenWrt toolchain for the target:

```sh
TOOLCHAIN=/path/to/toolchain-arm_cortex-a15+neon-vfpv4_gcc-14.3.0_musl_eabi
```

## Deploy

```sh
./scripts/mkconfig.sh     # writes /etc/vpn-manager/config.json with random token
make build-router
./scripts/deploy.sh
ssh root@192.168.2.1 '/etc/init.d/vpn-manager start'
ssh root@192.168.2.1 'curl -s localhost:8787/healthz'
```

## API

| method | path | auth | purpose |
|---|---|---|---|
| GET | `/healthz` | none | liveness, storage + DB readiness |
| GET | `/api/v1/vpn/status` | bearer | daemon/tunnel state |
| GET | `/api/v1/vpn/profiles` | bearer | list profiles (redacted) |
| POST | `/api/v1/vpn/profiles` | bearer | import a WireGuard profile |
| GET/DELETE | `/api/v1/vpn/profiles/{id}` | bearer | inspect / delete |
| POST | `/api/v1/vpn/profiles/{id}/connect` | bearer | bring tunnel up |
| POST | `/api/v1/vpn/profiles/{id}/disconnect` | bearer | bring tunnel down (config kept) |
| GET | `/api/v1/vpn/profiles/{id}/status` | bearer | live state + peer stats |
| GET | `/api/v1/vpn/connections` | bearer | persisted connection rows |
| GET/POST | `/api/v1/vpn/policies` | bearer | routing policies |
| DELETE | `/api/v1/vpn/policies/{id}` | bearer | delete policy (reconciles) |
| GET | `/api/v1/vpn/routing/status` | bearer | applied pbr state |
| POST | `/api/v1/vpn/routing/reconcile` | bearer | re-apply routing |
| GET | `/api/v1/vpn/devices` | bearer | DHCP leases + host hints |
| GET | `/api/v1/vpn/providers` | bearer | adapter capability matrix |
| GET | `/api/v1/vpn/events/stream` | bearer | SSE event feed |

## Routing semantics

- `scope=default` matches all LAN clients (`src_addr 0.0.0.0/0`)
- `scope=device` matches a client MAC (`ether saddr`), resolved by pbr
- `scope=network` matches a CIDR
- `route_mode=profile` sends traffic to that tunnel interface
- `route_mode=wan` explicitly keeps traffic on WAN
- `fallback=block` turns on pbr `strict_enforcement`: if the tunnel is down,
  matching traffic is dropped instead of leaking out of WAN
- Disconnect keeps the UCI interface (down), so pbr can still resolve it and
  fail closed; deleting a profile removes the configuration

## Packaging

`packaging/openwrt/` holds a standard OpenWrt package definition (Go package,
procd init, default config, postinst token generation). Build an `.apk` with
`scripts/build-apk.sh` (downloads the SDK). Until that is run, deploy with
`scripts/deploy.sh`, which streams the binary over ssh.

Secrets never leave the router: private keys and provider credentials will not
appear in API responses.
