#!/usr/bin/env bash
# Author/Credit: Keshav Raj — Creative Mind Studios
set -euo pipefail

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo '[CM AI Agent] Node.js 20+ is required; run ./install.sh first.' >&2
  exit 1
fi
NODE_VERSION="$(node --version)"
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( NODE_MAJOR < 20 )); then
  echo "[CM AI Agent] Found $NODE_VERSION; Node.js 20+ is required." >&2
  exit 1
fi

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo '[CM AI Agent] Created .env from .env.example; existing .env files are not overwritten.'
fi
mkdir -p data logs

echo '[CM AI Agent] Starting the local gateway and dashboard. Press Ctrl+C to stop.'
exec node src/server.mjs
