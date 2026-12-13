#!/usr/bin/env bash
# Starts Postgres, waits until it accepts connections, then starts the app.
set -euo pipefail

export POSTGRES_USER=lens POSTGRES_DB=lens POSTGRES_HOST_AUTH_METHOD=trust

docker-entrypoint.sh postgres \
    -c listen_addresses='' \
    -c shared_buffers=256MB \
    -c max_wal_size=2GB \
    -c synchronous_commit=off &
postgres_pid=$!

for _ in $(seq 1 120); do
    if psql -U lens -d lens -Atc 'select 1' >/dev/null 2>&1; then
        ready=1
        break
    fi
    if ! kill -0 "$postgres_pid" 2>/dev/null; then
        echo "focus-lens: Postgres exited during startup" >&2
        exit 1
    fi
    sleep 0.5
done
if [ -z "${ready:-}" ]; then
    echo "focus-lens: Postgres did not become ready within 60 seconds" >&2
    exit 1
fi

gosu lens /opt/venv/bin/uvicorn lens.api.app:app --host 0.0.0.0 --port 8080 --no-access-log &
app_pid=$!

trap 'kill -TERM "$app_pid" "$postgres_pid" 2>/dev/null' TERM INT
wait -n "$app_pid" "$postgres_pid"
status=$?
kill -TERM "$app_pid" "$postgres_pid" 2>/dev/null || true
wait || true
exit "$status"
