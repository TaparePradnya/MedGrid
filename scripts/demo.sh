#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
export MEDGRID_DEMO=1 NEXT_PUBLIC_MEDGRID_DEMO=1 NEXT_TELEMETRY_DISABLED=1
api_pid='' worker_pid='' web_pid=''
cleanup(){ for pid in "$web_pid" "$worker_pid" "$api_pid"; do if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; fi; done; }
trap cleanup EXIT
trap 'exit 130' INT TERM
.venv/bin/python -m uvicorn backend.api:app --host 127.0.0.1 --port 8000 &
api_pid=$!
.venv/bin/python -m backend.worker &
worker_pid=$!
frontend/node_modules/.bin/next dev frontend --hostname localhost --port 3000 &
web_pid=$!
while kill -0 "$api_pid" 2>/dev/null && kill -0 "$worker_pid" 2>/dev/null && kill -0 "$web_pid" 2>/dev/null; do sleep 1; done
exit 1
