#!/usr/bin/env bash
# CM AI Agent v4.0.0 — CM Studio · CM-Studio77
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -f .env ]]; then
  echo "[custom-ai-hub] Creating .env from .env.example..."
  cp .env.example .env
fi

if ! command -v node >/dev/null 2>&1; then
  echo "[custom-ai-hub] ERROR: Node.js 20+ is required." >&2
  exit 1
fi

mkdir -p data logs
echo "[custom-ai-hub] Starting Custom AI Hub (AGY-BYOM Edition) v2.0.0..."
exec node src/server.mjs
