#!/bin/sh
set -eu

# The source is mounted for Fast Refresh. Keep the separate dependency volume
# in sync when a package is added, without reinstalling on every restart.
lock_hash=$(sha256sum package-lock.json | cut -d ' ' -f 1)
installed_hash=$(cat node_modules/.smartroom-lock 2>/dev/null || true)
if [ "$lock_hash" != "$installed_hash" ]; then
  npm ci --no-audit --no-fund
  printf '%s\n' "$lock_hash" > node_modules/.smartroom-lock
fi
exec "$@"
