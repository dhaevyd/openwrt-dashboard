#!/bin/sh
# Generate a config.json with a random API token and write it to the router.
set -eu

ROUTER_HOST="${ROUTER_HOST:-root@192.168.2.1}"
ROUTER_PASS="${ROUTER_PASS:-Qwerty=009}"
TOKEN="${TOKEN:-$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)}"

SSH_OPTS="-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR"
SSH_STDIN="sshpass -p $ROUTER_PASS ssh $SSH_OPTS $ROUTER_HOST"

$SSH_STDIN "umask 077 && mkdir -p /etc/vpn-manager && cat > /etc/vpn-manager/config.json" <<JSON
{
  "api": {
    "listen": "0.0.0.0:8787",
    "token": "$TOKEN"
  },
  "storage": {
    "data_dir": "/mnt/wrt-storage/vpn-data",
    "internal_dir": "/etc/vpn-manager",
    "require_mount": true,
    "mount_timeout_seconds": 180
  },
  "logging": {
    "level": "info"
  },
  "wireguard": {
    "config_dir": "/etc/wireguard"
  }
}
JSON

echo "config written to $ROUTER_HOST:/etc/vpn-manager/config.json"
echo "API token: $TOKEN"
