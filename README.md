# Open-WRT Dashboard

A web dashboard for OpenWrt routers, with AdGuard Home stats and a built-in
WireGuard VPN manager (tunnels, providers, per-device policy routing). The
dashboard ships its own router agent (`vpn-manager`) and deploys it to the
router over SSH. There is no manual copy step.

## Before you start

This dashboard sits on top of a router you have already set up. Have all of this
working first:

**1. OpenWrt router**
- OpenWrt running, with internet and LAN working.
- **ARMv7** CPU. The bundled agent is built for `linux/arm` (armv7, musl) only.
- **SSH enabled.** The dashboard uses it to deploy and manage the VPN agent.
- **Web interface reachable** at the address you will put in `ROUTER_URL`. The
  dashboard logs in through the router's `/ubus` JSON-RPC endpoint with
  `ROUTER_USER` / `ROUTER_PASS`.
- **WireGuard and `pbr`** installed (tunnels and per-device routing).
- **TCP port `8787`** reachable from the dashboard host (the VPN agent API).

**2. Persistent storage on the router**
- A drive or partition that is **mounted at boot** (USB drive, extroot and so on).
- You choose the directory for VPN data. See [VPN data storage](#vpn-data-storage).

**3. AdGuard Home**
- AdGuard Home installed and running, with its web interface reachable.
- By default the dashboard looks for it on the **router's host, port 8080**.
  If yours is elsewhere, set `ADGUARD_URL`.
- If AdGuard has a login, set `ADGUARD_USER` and `ADGUARD_PASS`.

**4. Dashboard host**
- Any machine that can reach the router, with Docker and the Compose plugin.

| Service | Default port |
| --- | --- |
| Dashboard | `3000` |
| VPN agent (on the router) | `8787` |
| AdGuard Home (expected by the dashboard) | `8080` |

## Quick start

```bash
mkdir OpenWRT-Dashboard && cd OpenWRT-Dashboard

# 1. Create the compose file (copy it from the section below)
nano compose.yaml

# 2. Generate secrets (see below), then create .env (copy it from the section below)
nano .env

# 3. Start
docker compose up -d

# 4. Open the dashboard
#    http://<dashboard-host>:3000
```

Then open **VPN** in the sidebar and click **Deploy agent**.

## Generate your secrets

Run each command and paste the output into `.env`.

```bash
# VPN_API_TOKEN: shared secret between the dashboard and the router agent
openssl rand -hex 32

# AUTH_SECRET: signs login session cookies (use a different value from the token)
openssl rand -hex 32

# DASHBOARD_PASS: a strong login password
openssl rand -base64 18
```

No `openssl`? Use `head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'`.

> **Keep the values.** `VPN_API_TOKEN` is written into the router on first deploy.
> If you lose it, read it back from the router (see [Troubleshooting](#troubleshooting)).

## compose.yaml

```yaml
services:
  dashboard:
    image: ghcr.io/dhaevyd/d4rknetwork:latest
    container_name: d4rknetwork
    restart: unless-stopped
    env_file: .env
    ports:
      - "${DASHBOARD_PORT:-3000}:3000"
    volumes:
      - ./data:/app/data
```

The `./data` volume is required. It holds your dashboard login, the stored router
password and the pinned SSH host key. Without it, every container recreate resets them.

## .env

```bash
# ── Router ──────────────────────────────────────────────
# Address of your router's web interface, including http:// (or https://).
ROUTER_URL=http://CHANGE-ME
ROUTER_USER=root
ROUTER_PASS=
# ROUTER_SSH_PORT=22

# ── UniFi only (read-only) ──────────────────────────────
# Point ROUTER_URL at the console, then uncomment both.
# ROUTER_TYPE=unifi
# UNIFI_API_KEY=

# ── AdGuard Home ────────────────────────────────────────
# Leave ADGUARD_URL unset if AdGuard runs on the router at port 8080.
# ADGUARD_URL=http://CHANGE-ME:8080
# Only needed if AdGuard Home has a login.
# ADGUARD_USER=
# ADGUARD_PASS=

# ── Dashboard login ─────────────────────────────────────
DASHBOARD_AUTH=true
DASHBOARD_USER=admin
DASHBOARD_PASS=
# Signs session cookies. Generate with: openssl rand -hex 32
AUTH_SECRET=

# ── VPN manager ─────────────────────────────────────────
# Must match the token on the router agent. Generate with: openssl rand -hex 32
VPN_API_TOKEN=
# Directory on your router's mounted storage. Keep this set permanently.
VPN_DATA_DIR=/mnt/CHANGE-ME/vpn-data

# Optional
# VPN_API_URL=              # only if the agent is not at ROUTER_URL's host, port 8787
# DASHBOARD_PORT=3000       # host port for the dashboard
```

If a password contains `$`, wrap the value in single quotes so Compose doesn't
treat it as a variable.

## Variable reference

| Variable | Required | What it does |
| --- | --- | --- |
| `ROUTER_URL` | yes | Router address. The ubus login, SSH host and agent address (port 8787) are all derived from it. |
| `ROUTER_USER` | no | Router user. Defaults to `root`. |
| `ROUTER_PASS` | yes\* | Router password, used for the ubus login and for SSH. \*SSH alone does not need it if you set up key-based SSH yourself. |
| `ROUTER_SSH_PORT` | no | SSH port. Defaults to `22`. |
| `ADGUARD_URL` | no | AdGuard Home address. Defaults to the router's host on port `8080`. |
| `ADGUARD_USER` / `ADGUARD_PASS` | no | AdGuard Home login, if it has one. |
| `DASHBOARD_AUTH` | no | Set to `false` to turn off login completely. Defaults to `true`. |
| `DASHBOARD_USER` / `DASHBOARD_PASS` | recommended | Login credentials. If either is empty, the first boot creates **`admin` / `admin`**. |
| `AUTH_SECRET` | recommended | Signs session cookies. If unset, falls back to `VPN_API_TOKEN`, then to a **public default**. |
| `VPN_API_TOKEN` | yes, for VPN | Bearer token for the router agent. Without it the VPN page shows no providers or tunnels. |
| `VPN_DATA_DIR` | yes, for custom storage | Where the agent keeps VPN data on the router. Used at first setup **and by Clean reset**. Defaults to `/mnt/wrt-storage/vpn-data` if unset. |
| `VPN_API_URL` | no | Override the agent address. Default is `ROUTER_URL`'s host on port `8787`. |
| `DASHBOARD_DATA_DIR` | no | Data directory inside the container. Default `/app/data`. |

## VPN data storage

The agent keeps profiles, policies and encrypted secrets in `VPN_DATA_DIR` on the
router. It is set up to require a mounted filesystem and waits up to 180 s for
it at boot, so the directory must live on storage that is mounted when the
router starts. It will not survive a reboot on router RAM.

**Set it up on the router, before the first deploy:**

```bash
# 1. Find your storage and confirm it is mounted
df -h
mount | grep <your-storage>

# 2. (Optional) the dashboard creates the directory on first deploy,
#    but only if the mount is already there
ls -ld /mnt/<your-storage>
```

Then set `VPN_DATA_DIR` in `.env` to a directory on that mount, for example
`/mnt/<your-storage>/vpn-data`.

Rules:
- Must be an absolute path.
- Only letters, numbers, `.`, `_`, `-` and `/` are allowed (no spaces).
- Must not be `/`.

**Keep `VPN_DATA_DIR` in `.env` for good.**
- It is written into the agent config on first deploy only. Changing it later does not move existing data.
- **Clean reset deletes the path from `.env`**. If it differs from the path the agent is really using, the wrong directory is deleted and your real data stays behind.

## First run

1. Open `http://<dashboard-host>:3000` and log in with `DASHBOARD_USER` / `DASHBOARD_PASS`.
   Change the password under Settings if you want to.
2. Check the overview page. Router stats should load, and AdGuard stats should
   appear if AdGuard is reachable (see [Troubleshooting](#troubleshooting)).
3. Go to **VPN**. The agent card will say **not installed**. Click **Deploy agent**.
4. Deploy streams the agent over SSH, writes its config (including your
   `VPN_API_TOKEN` and `VPN_DATA_DIR`), starts the service and checks it. The
   card should turn **Online / compatible**.
5. **Step 1, Providers:** click **Add provider** (for example ProtonVPN or a plain WireGuard provider).
6. **Step 2, Tunnels:** import a WireGuard `.conf`, then assign devices to it.

## Updating

```bash
docker compose pull
docker compose up -d
```

Then open **VPN**. If the card says **version mismatch**, click **Update agent**.
The agent version always equals the dashboard version. Updating keeps your existing
agent config, token and data.

## Backups

- **Dashboard:** back up `./data` (login, router password, SSH host key).
- **Router:** back up `/etc/vpn-manager/config.json` and your `VPN_DATA_DIR` directory.

## HTTPS

The dashboard serves plain HTTP on port 3000. To use it outside a trusted LAN,
put it behind a reverse proxy that terminates TLS (Caddy, Nginx Proxy Manager,
Traefik) and don't publish port 3000 directly.

## Security notes

- Always set `DASHBOARD_USER`, `DASHBOARD_PASS` and `AUTH_SECRET`. Do not leave the default `admin` / `admin`.
- The router password is stored in plain text in `./data/router-auth.json` (file mode `600`). Protect that directory.
- The agent API listens on all router interfaces, port 8787, and is protected only by the token. Do not forward that port from WAN.
- Never commit `.env` to git. Add it to `.gitignore`.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| VPN page says **VPN_API_TOKEN is not configured**, with empty providers and tunnels | The container has no `VPN_API_TOKEN`. Add it to `.env`, run `docker compose up -d`, and hard-refresh. |
| **VPN manager returned 401** | The token differs from the one on the router. Read the router's value: `ssh root@<router> cat /etc/vpn-manager/config.json`, copy `api.token` into `.env`, and recreate the container. |
| Deploy fails with **VPN_API_TOKEN is not set** | Set the token before the first deploy. |
| Changed `VPN_API_TOKEN` after the agent was deployed | Deploy keeps the existing router config. Either put the old token back, or edit `api.token` in `/etc/vpn-manager/config.json` on the router and run `/etc/init.d/vpn-manager restart`. |
| Router stats are empty, or errors mention **ubus** or **Permission denied** | Check `ROUTER_URL`, `ROUTER_USER` and `ROUTER_PASS`, and that the router's web interface answers at that address. |
| Storage page is empty | The router did not return mount data over ubus. Check that the storage is mounted (`df -h` on the router) and that the router's web interface is working. |
| AdGuard stats or actions are empty | AdGuard is not at `ADGUARD_URL` (or router host, port 8080), or it needs `ADGUARD_USER` / `ADGUARD_PASS`. Open the AdGuard address in a browser from the dashboard host to confirm. |
| AdGuard stats load slowly | Stats can take several seconds on a router. The dashboard caches them for about 45 seconds. |
| Agent card says **router unreachable** | Check `ROUTER_URL`, `ROUTER_USER`, `ROUTER_PASS`, and that SSH is enabled on the router. |
| SSH fails after reinstalling or resetting the router | The router's host key changed and the dashboard pinned the old one. Delete `./data/known_hosts` and retry. |
| Agent card says **installed, not running** | Check that the storage behind `VPN_DATA_DIR` is mounted on the router, then restart the service: `/etc/init.d/vpn-manager restart`. |
| Agent card says **version mismatch** | Click **Update agent**. |
| `VPN_DATA_DIR` in `.env` differs from the path in `/etc/vpn-manager/config.json` | Make `.env` match the `data_dir` value in that file before you use **Clean reset**. |
| Login stopped working after editing `.env` | Changing `DASHBOARD_USER` or `DASHBOARD_PASS` in `.env` overwrites the stored login on the next start. Use the new values. |
| **Clean reset** | Deletes the agent, its config, all tunnels, profiles, policies, secrets and managed firewall and pbr config, plus the `VPN_DATA_DIR` directory. It cannot be undone. Use it only for a full start-over. |
## UniFi (read-only)

The dashboard detects a UniFi console at `ROUTER_URL` and shows read-only
Overview, Clients, Network and WiFi pages. Nothing is installed on the console.
It has not been tested against real hardware.

| Variable | Notes |
| --- | --- |
| `UNIFI_API_KEY` | Required. Created in UniFi Network under Integrations. |
| `UNIFI_SITE` | Optional site name. Defaults to `default`. |
| `UNIFI_VERIFY_TLS` | `true` to verify the certificate. Off by default because consoles use self-signed certificates. |
| `ROUTER_TYPE` | `openwrt` or `unifi` to skip detection. |

## Files

The Files page browses the router and its mounted drives over SSH (OpenWrt only).
The router's own storage is read-only; changes are allowed on mounted drives.
Keys, passwords, router config and the VPN data directory are blocked until you
press Unlock and enter the router password. That lasts 10 minutes and also lets
you edit existing system files. `/proc`, `/sys` and `/dev` stay blocked.
