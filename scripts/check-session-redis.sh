#!/bin/sh
# No host ports, mounted credentials, persistent volumes or external Redis.
set -eu
cd "$(dirname "$0")/.."
test -d node_modules/ioredis
id=$(docker run -d --rm --network none --read-only --tmpfs /data redis:7.2 \
  redis-server --save '' --appendonly no --bind 127.0.0.1 --maxmemory-policy noeviction)
trap 'docker stop -t 1 "$id" >/dev/null' EXIT
trap 'exit 1' INT TERM
docker run --rm --network "container:$id" --read-only \
  -v "$PWD/src/lib/admin:/app/src/lib/admin:ro" \
  -v "$PWD/scripts:/app/scripts:ro" -v "$PWD/node_modules:/app/node_modules:ro" \
  -w /app -e ISOLATED_REDIS_TEST=yes node:22-bookworm-slim node scripts/test-session-redis.cjs
