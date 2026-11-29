#!/usr/bin/env bash
# Starts the Minchu engine (FastAPI :8000) and web app (Next.js :3000) together.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
PY="$ROOT/engine/.venv/bin/python"
[ -x "$PY" ] || PY="$ROOT/engine/.venv/Scripts/python.exe"

if [ ! -d "$ROOT/engine/.venv" ]; then
  python3 -m venv "$ROOT/engine/.venv" || python -m venv "$ROOT/engine/.venv"
  PY="$ROOT/engine/.venv/bin/python"; [ -x "$PY" ] || PY="$ROOT/engine/.venv/Scripts/python.exe"
  "$PY" -m pip install -r "$ROOT/engine/requirements.txt"
fi
[ -d "$ROOT/web/node_modules" ] || (cd "$ROOT/web" && npm install)

LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
[ -n "${LAN_IP:-}" ] && export NEXT_PUBLIC_ENGINE_URL="http://$LAN_IP:8000"

(cd "$ROOT/engine" && "$PY" -m uvicorn minchu.main:app --host 0.0.0.0 --port 8000) &
ENGINE_PID=$!
trap 'kill $ENGINE_PID 2>/dev/null' EXIT
echo "Engine: http://localhost:8000  ·  Web: http://localhost:3000  ·  Phones: http://${LAN_IP:-<lan-ip>}:3000/phone"
cd "$ROOT/web" && npm run dev -- --hostname 0.0.0.0
