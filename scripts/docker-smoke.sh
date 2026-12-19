#!/usr/bin/env bash
# Builds the Docker image and checks that it starts and works: becomes ready, runs as an
# unprivileged user, keeps its database file across a restart and stops promptly.
# Used by CI, and runnable locally: scripts/docker-smoke.sh
set -euo pipefail

IMAGE=todo-list-smoke
NAME=todo-list-smoke
VOLUME=todo-list-smoke-data
PORT=${SMOKE_PORT:-3999}

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$VOLUME" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

fail() {
  echo "FAIL: $1"
  docker logs "$NAME" 2>&1 | tail -30 || true
  exit 1
}

wait_ready() {
  for _ in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:$PORT/ready" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  fail "$1"
}

docker build -t "$IMAGE" .
docker run -d --name "$NAME" -p "127.0.0.1:$PORT:3000" -v "$VOLUME:/data" "$IMAGE" >/dev/null

wait_ready "not ready after start"

user=$(docker exec "$NAME" id -u)
[ "$user" != "0" ] || fail "runs as root"

docker exec "$NAME" test -f /data/todo-list.db || fail "no database file in /data"

docker restart "$NAME" >/dev/null
wait_ready "not ready after restart"
docker exec "$NAME" test -f /data/todo-list.db || fail "database file lost on restart"

start=$(date +%s)
docker stop "$NAME" >/dev/null
elapsed=$(($(date +%s) - start))
[ "$elapsed" -le 5 ] || fail "took ${elapsed}s to stop: SIGTERM is not handled"

echo "OK: ready, non-root, data kept across a restart, stopped in ${elapsed}s"
