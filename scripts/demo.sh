#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"
export MEDGRID_DEMO=1 NEXT_PUBLIC_MEDGRID_DEMO=1

echo "Starting MedGrid Python ML Inference Service on :8001..."
.venv/bin/uvicorn ml_service.app:app --host 127.0.0.1 --port 8001 &
ML_PID=$!

echo "Starting MedGrid Node.js + Express Backend on :8000..."
node server/src/index.js &
API_PID=$!

echo "Starting MedGrid Next.js Frontend on :3000..."
npm run dev --prefix frontend &
WEB_PID=$!

cleanup() {
  echo "Stopping MedGrid services..."
  kill "$ML_PID" "$API_PID" "$WEB_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

wait
