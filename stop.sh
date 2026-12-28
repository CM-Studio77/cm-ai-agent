#!/usr/bin/env bash
# Author/Credit: Keshav Raj — Creative Mind Studios
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -f data/gateway.pid ]]; then
  echo "[custom-ai-hub] No running PID file found (data/gateway.pid)."
  exit 0
fi

HUB_PID="$(cat data/gateway.pid)"
if [[ -n "${HUB_PID}" ]] && kill -0 "${HUB_PID}" 2>/dev/null; then
  echo "[custom-ai-hub] Stopping gateway PID ${HUB_PID}..."
  kill "${HUB_PID}"
fi
rm -f data/gateway.pid
echo "[custom-ai-hub] Stopped."
