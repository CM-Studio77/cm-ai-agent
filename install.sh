#!/usr/bin/env bash
# Author/Credit: Keshav Raj — Creative Mind Studios
set -euo pipefail

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

WITH_DESKTOP=0
if [[ "${1:-}" == "--with-desktop" ]]; then
  WITH_DESKTOP=1
elif [[ $# -gt 0 ]]; then
  echo "Usage: $0 [--with-desktop]" >&2
  exit 2
fi

PLATFORM="Linux"
PACKAGE_MANAGER="none"
if [[ "${PREFIX:-}" == *"com.termux"* || "${OSTYPE:-}" == linux-android* ]]; then
  PLATFORM="Termux"
  command -v pkg >/dev/null 2>&1 && PACKAGE_MANAGER="pkg"
elif [[ "${OSTYPE:-}" == darwin* ]]; then
  PLATFORM="macOS"
  command -v brew >/dev/null 2>&1 && PACKAGE_MANAGER="brew"
elif [[ -r /proc/version ]] && grep -qi microsoft /proc/version; then
  PLATFORM="WSL2"
fi

if [[ "$PACKAGE_MANAGER" == "none" ]]; then
  if command -v apt-get >/dev/null 2>&1; then PACKAGE_MANAGER="apt";
  elif command -v dnf >/dev/null 2>&1; then PACKAGE_MANAGER="dnf";
  elif command -v pacman >/dev/null 2>&1; then PACKAGE_MANAGER="pacman";
  elif command -v brew >/dev/null 2>&1; then PACKAGE_MANAGER="brew";
  elif command -v pkg >/dev/null 2>&1; then PACKAGE_MANAGER="pkg";
  fi
fi

install_hint() {
  case "$PLATFORM:$PACKAGE_MANAGER" in
    macOS:brew) echo 'Install prerequisites with: brew install node git';;
    Termux:pkg) echo 'Install prerequisites with: pkg install nodejs-lts git';;
    *:apt) echo 'Install prerequisites with: sudo apt update && sudo apt install -y nodejs npm git (then confirm node --version is v20+)';;
    *:dnf) echo 'Install prerequisites with: sudo dnf install -y nodejs npm git (then confirm node --version is v20+)';;
    *:pacman) echo 'Install prerequisites with: sudo pacman -S nodejs npm git';;
    *) echo 'Install Node.js 20+ and Git from https://nodejs.org/ and https://git-scm.com/, then reopen this shell.';;
  esac
}

if ! command -v node >/dev/null 2>&1; then
  echo "[CM AI Agent] Detected $PLATFORM; Node.js 20+ is required." >&2
  install_hint >&2
  exit 1
fi
NODE_VERSION="$(node --version)"
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( NODE_MAJOR < 20 )); then
  echo "[CM AI Agent] Found $NODE_VERSION; Node.js 20+ is required." >&2
  install_hint >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo '[CM AI Agent] npm was not found; repair the Node.js installation.' >&2
  exit 1
fi

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo '[CM AI Agent] Created .env from .env.example; existing .env files are not overwritten.'
fi
mkdir -p data logs
chmod +x start.sh stop.sh install.sh install_termux.sh test_gateway.sh 2>/dev/null || true

if (( WITH_DESKTOP )); then
  echo "[CM AI Agent] Installing gateway and Electron desktop dependencies for $PLATFORM..."
  npm ci
else
  echo "[CM AI Agent] Installing locked gateway dependencies for $PLATFORM..."
  npm ci --omit=dev
fi

echo
echo '[CM AI Agent] Setup complete.'
echo 'Start gateway/dashboard : ./start.sh'
echo 'Verify health/models    : ./test_gateway.sh'
echo 'Stop gateway            : ./stop.sh'
echo 'Default dashboard       : http://127.0.0.1:8000'
echo 'Default OpenAI base URL : http://127.0.0.1:8000/v1'
echo 'Python is not required; this gateway and dashboard run on Node.js only.'
if [[ "$PLATFORM" == WSL2 ]]; then
  echo 'WSL2 detected; run Linux commands in the WSL filesystem (for example ~/cm-ai-agent).'
fi
