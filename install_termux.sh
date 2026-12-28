#!/usr/bin/env bash
# Author/Credit: Keshav Raj — Creative Mind Studios
set -euo pipefail

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if ! command -v pkg >/dev/null 2>&1; then
  echo '[CM AI Agent] Termux pkg was not found.' >&2
  echo 'Install the supported Termux app from F-Droid or the official GitHub releases, then rerun.' >&2
  exit 1
fi

node_major=0
if command -v node >/dev/null 2>&1; then
  node_major="$(node -p 'Number(process.versions.node.split(".")[0])')"
fi
if (( node_major < 20 )); then
  echo '[CM AI Agent] Installing the Termux Node.js LTS runtime and Git...'
  pkg update -y
  pkg install -y nodejs-lts git
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo '[CM AI Agent] Node.js/npm are still unavailable; check the Termux package output.' >&2
  exit 1
fi
node_major="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( node_major < 20 )); then
  echo "[CM AI Agent] Termux provided Node.js $(node --version); version 20+ is required." >&2
  exit 1
fi

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo '[CM AI Agent] Created .env from .env.example; existing .env files are not overwritten.'
fi
mkdir -p data logs
chmod +x start.sh stop.sh test_gateway.sh install_termux.sh
npm ci --omit=dev

echo
echo '[CM AI Agent] Termux setup complete.'
echo 'Start       : ./start.sh'
echo 'Verify      : ./test_gateway.sh'
echo 'Stop        : ./stop.sh'
echo 'Dashboard   : http://127.0.0.1:8000'
echo 'Base URL    : http://127.0.0.1:8000/v1'
echo 'For a longer foreground session, run: termux-wake-lock'
