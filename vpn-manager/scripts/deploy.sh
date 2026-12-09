#!/bin/sh
# Deploy the cross-built binary + init script to the router.
#
# The binary is installed as /usr/sbin/vpn-manager-<version> with a stable
# /usr/sbin/vpn-manager symlink, so `ls /usr/sbin/vpn-manager-*` and the
# dashboard both show exactly which build is running. The version also lands
# in /etc/vpn-manager/version and is used by the init script as the process
# name.
set -eu

ROUTER_HOST="${ROUTER_HOST:-root@192.168.2.1}"
BIN="${1:-bin/vpn-manager-armv7}"
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
VERSION="${VERSION:-$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$SCRIPT_DIR/../../package.json" 2>/dev/null | head -n1)}"
VERSION="${VERSION:-0.0.0-dev}"
VERSIONED="/usr/sbin/vpn-manager-$VERSION"

[ -f "$BIN" ] || { echo "missing $BIN (run make build-router)"; exit 1; }

KNOWN_HOSTS="${ROUTER_KNOWN_HOSTS:-/tmp/known_hosts}"
SSH_OPTS="-o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=$KNOWN_HOSTS -o LogLevel=ERROR -o ConnectTimeout=10 -p ${ROUTER_SSH_PORT:-22}"
if [ -n "${SSHPASS:-}" ]; then
  SSH="sshpass -e ssh $SSH_OPTS"
else
  SSH="ssh $SSH_OPTS"
fi

echo "== staging binary =="
$SSH "$ROUTER_HOST" "cat > /tmp/vpn-manager.new" < "$BIN"
echo "== staging init script =="
$SSH "$ROUTER_HOST" "cat > /tmp/vpn-manager.init.new" < packaging/openwrt/files/vpn-manager.init

echo "== installing $VERSION =="
$SSH "$ROUTER_HOST" "
set -e
mkdir -p /etc/vpn-manager
chmod 755 /tmp/vpn-manager.new
mv /tmp/vpn-manager.new $VERSIONED
ln -sfn $VERSIONED /usr/sbin/vpn-manager
echo '$VERSION' > /etc/vpn-manager/version
# keep only the current versioned binary
for f in /usr/sbin/vpn-manager-*; do
  [ \"\$f\" = '$VERSIONED' ] || rm -f \"\$f\"
done
chmod 755 /tmp/vpn-manager.init.new
mv /tmp/vpn-manager.init.new /etc/init.d/vpn-manager
if [ ! -s /etc/vpn-manager/config.json ]; then
  echo 'ERROR: /etc/vpn-manager/config.json missing or empty (run scripts/mkconfig.sh)'
  exit 1
fi
chmod 600 /etc/vpn-manager/config.json
/etc/init.d/vpn-manager enable
echo installed: $VERSIONED
ls -l $VERSIONED
"
