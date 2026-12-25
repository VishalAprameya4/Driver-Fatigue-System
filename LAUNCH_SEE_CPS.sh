#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "============================================================"
echo "  SEE - Cyber-Physical Driver Safety System Launcher"
echo "============================================================"

# 1. Setup Linux Python venv if needed
VENV_DIR="$ROOT_DIR/backend/.venv-linux"
if [ ! -x "$VENV_DIR/bin/python" ]; then
  echo "[1/4] Creating Linux Python virtual environment..."
  python3 -m venv "$VENV_DIR"
fi

if ! "$VENV_DIR/bin/python" -c "import fastapi, uvicorn, websockets, serial, cv2, mediapipe, numpy, requests; assert hasattr(mediapipe, 'solutions')" >/dev/null 2>&1; then
  echo "[2/4] Installing backend dependencies..."
  "$VENV_DIR/bin/pip" install -q --upgrade pip
  "$VENV_DIR/bin/pip" install -q -r "$ROOT_DIR/backend/requirements.txt"
fi

# 2. Ensure frontend Linux binaries exist
if [ ! -d "$ROOT_DIR/frontend/node_modules/@esbuild/linux-x64" ]; then
  echo "[2/4] Installing frontend dependencies..."
  (cd "$ROOT_DIR/frontend" && npm ci)
fi

cleanup() {
  echo ""
  echo "Shutting down SEE CPS Backend & Frontend..."
  [ -n "${BACK_PID:-}" ] && kill "$BACK_PID" 2>/dev/null || true
  [ -n "${FRONT_PID:-}" ] && kill "$FRONT_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# 3. Start Backend & Frontend
echo "[3/4] Starting Backend (port 8000)..."
(cd "$ROOT_DIR/backend" && "$VENV_DIR/bin/python" -m uvicorn server:app --host 127.0.0.1 --port 8000) &
BACK_PID=$!

echo "[4/4] Starting Frontend (port 5173)..."
if (cd "$ROOT_DIR/frontend" && npm run build); then FRONT_CMD=preview; else FRONT_CMD=dev; fi
(cd "$ROOT_DIR/frontend" && exec npm run "$FRONT_CMD") &
FRONT_PID=$!

# 4. Wait until both respond, then open browser
echo "Waiting for services to come online..."
ready=false
for _ in $(seq 1 60); do
  if curl -sf http://127.0.0.1:8000/api/health >/dev/null 2>&1 && curl -sf http://127.0.0.1:5173 >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 0.5
done
if ! "$ready"; then
  echo "Backend or dashboard did not start. Check the output above." >&2
  exit 1
fi

URL="http://localhost:5173"
echo "Opening $URL ..."
if command -v wslview >/dev/null 2>&1; then
  wslview "$URL" >/dev/null 2>&1 &
elif command -v cmd.exe >/dev/null 2>&1; then
  cmd.exe /c start "" "$URL" >/dev/null 2>&1 || true
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 &
fi

echo "Running! Press Ctrl+C to stop both servers."
wait "$BACK_PID" "$FRONT_PID"
