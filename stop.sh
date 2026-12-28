#!/usr/bin/env bash
# CM AI Agent v4.0.0 — CM Studio · CM-Studio77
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
