#!/bin/sh
# Run the dashboard as the unprivileged nextjs user while allowing a mounted
# data volume to be owned by root on first boot.
set -e

if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/data
  chown -R nextjs:nodejs /app/data 2>/dev/null || true
  exec su-exec nextjs:nodejs "$@"
fi

exec "$@"
