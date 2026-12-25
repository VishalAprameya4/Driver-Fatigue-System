#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/backend"
if [ ! -d ".venv-linux" ]; then
  python3 -m venv .venv-linux
fi
source .venv-linux/bin/activate
pip install -r requirements.txt
uvicorn server:app --host 127.0.0.1 --port 8000
