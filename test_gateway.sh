#!/usr/bin/env bash
# Author/Credit: Keshav Raj — Creative Mind Studios
set -euo pipefail
ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo '[CM AI Agent] Node.js 20+ is required; run ./install.sh first.' >&2
  exit 1
fi
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( NODE_MAJOR < 20 )); then
  echo "[CM AI Agent] Found $(node --version); Node.js 20+ is required." >&2
  exit 1
fi
exec node scripts/check-gateway.mjs "$@"
