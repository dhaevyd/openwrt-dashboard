#!/bin/sh
# Deploy the cross-built binary + init script to the router.
#
# OpenWrt ships dropbear without sftp-server, so we stream files over ssh
# instead of using scp.
set -eu

ROUTER_HOST="${ROUTER_HOST:-root@192.168.2.1}"
ROUTER_PASS="${ROUTER_PASS:-Qwerty=009}"
BIN="${1:-bin/vpn-manager-armv7}"

[ -f "$BIN" ] || { echo "missing $BIN (run make build-router)"; exit 1; }

SSH_OPTS="-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR"
SSH="sshpass -p $ROUTER_PASS ssh -n $SSH_OPTS $ROUTER_HOST"
SSH_STDIN="sshpass -p $ROUTER_PASS ssh $SSH_OPTS $ROUTER_HOST"

echo "== staging binary =="
$SSH_STDIN "cat > /tmp/vpn-manager.new" < "$BIN"
echo "== staging init script =="
$SSH_STDIN "cat > /tmp/vpn-manager.init.new" < packaging/openwrt/files/vpn-manager.init

echo "== installing =="
$SSH '
set -e
mkdir -p /etc/vpn-manager
chmod 755 /tmp/vpn-manager.new
mv /tmp/vpn-manager.new /usr/sbin/vpn-manager
chmod 755 /tmp/vpn-manager.init.new
mv /tmp/vpn-manager.init.new /etc/init.d/vpn-manager
if [ ! -s /etc/vpn-manager/config.json ]; then
  echo "ERROR: /etc/vpn-manager/config.json missing or empty (run scripts/mkconfig.sh)"
  exit 1
fi
chmod 600 /etc/vpn-manager/config.json
/etc/init.d/vpn-manager enable
echo installed: $(ls -l /usr/sbin/vpn-manager | awk "{print \$5}") bytes
'
