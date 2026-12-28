# CM AI Agent — Cross-Platform Setup & Troubleshooting

**Version:** 4.0.0
**Author / credit:** CM-Studio77 — Creative Mind Studios
**Repository:** [CM-Studio77/cm-ai-agent](https://github.com/CM-Studio77/cm-ai-agent)
**Hindi guide:** [SETUP_GUIDE_HI.md](SETUP_GUIDE_HI.md) · **Video demo:** [VIDEO_DEMO_SCRIPT_HI.md](VIDEO_DEMO_SCRIPT_HI.md)

This guide covers the Node.js gateway and browser dashboard on Windows, macOS, Linux, WSL2, Android Termux, and Docker. The packaged Electron desktop installer is currently Windows-only. No Python or virtual environment is needed.

## 1. Prerequisites

Install Node.js 20+ and Git. Check with `node --version`, `npm --version`, and `git --version`.

| Platform | Install command |
| --- | --- |
| Windows 10/11 | `winget install --id OpenJS.NodeJS.LTS --exact`; `winget install --id Git.Git --exact` |
| macOS Intel / Apple Silicon | `brew install node git` |
| Ubuntu / Debian | `sudo apt update && sudo apt install -y nodejs npm git`; make sure Node reports v20+ (older distro packages may be below the minimum) |
| Fedora / CentOS Stream | `sudo dnf install -y nodejs npm git`; verify Node v20+ |
| Arch Linux | `sudo pacman -S nodejs npm git` |
| Termux | `pkg update -y && pkg install -y nodejs-lts git` |
| WSL2 | Install Node.js and Git inside the WSL distribution, not only on Windows. |
| Docker | Install Docker Engine + Compose plugin or Docker Desktop. |

`install.sh` detects macOS, Linux, WSL2, Termux, and common package managers. It does not run privileged OS package installs automatically. `install_termux.sh` can install Termux's `nodejs-lts` package if Node 20+ is missing.

## 2. Clone and install

### Windows PowerShell

```powershell
git clone https://github.com/CM-Studio77/cm-ai-agent.git
Set-Location cm-ai-agent
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
.\cm-ai.bat init
.\cm-ai.bat start
```

The default Windows install runs `npm ci` including Electron development dependencies. For gateway-only setup use `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -GatewayOnly`.

### macOS / Linux / WSL2

```bash
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
bash install.sh
./cm-ai init
./cm-ai start
```

For optional Electron development dependencies, use `bash install.sh --with-desktop`. On WSL2, keep the checkout under the Linux home directory (for example `~/cm-ai-agent`) for better file performance. To enable systemd in WSL2, add `[boot]` / `systemd=true` to `/etc/wsl.conf`, run `wsl --shutdown` in Windows, and reopen the distro.

### Android Termux

Install Termux from F-Droid or the official Termux GitHub releases, then:

```bash
pkg update -y
pkg install -y git
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
bash install_termux.sh
./cm-ai init
./cm-ai start
```

Termux is gateway/dashboard-only; Electron is not supported on Android. Android battery optimization may suspend background work.

### Docker

```bash
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
docker compose up --build -d
docker compose exec cm-ai-agent node scripts/check-gateway.mjs
```

Open `http://127.0.0.1:8000`. Compose binds only to host loopback and uses the persistent named volume `cm-ai-agent-state`. `docker compose down` preserves the volume; `docker compose down -v` deletes the `.env`, usage, and custom-provider data in it. Configure provider keys through the local dashboard after startup. Never bake `.env` into a container image.

## 3. Start, test, stop

Keep a foreground start command open, then run the test in a second terminal.

| Platform | Start | Test | Stop |
| --- | --- | --- | --- |
| Windows | `.\cm-ai.bat start` | `.\cm-ai.bat health` / `.\cm-ai.bat list` | `.\cm-ai.bat stop` |
| macOS | `./cm-ai start` | `./cm-ai health` / `./cm-ai list` | `./cm-ai stop` |
| Linux | `./cm-ai start` | `./cm-ai health` / `./cm-ai list` | `./cm-ai stop` |
| WSL2 | `./cm-ai start` | `./cm-ai health` / `./cm-ai list` | `./cm-ai stop` |
| Termux | `./cm-ai start` | `./cm-ai health` / `./cm-ai list` | `./cm-ai stop` |
| Docker | `docker compose up --build -d` | `docker compose exec cm-ai-agent node scripts/check-gateway.mjs` | `docker compose down` |

The check verifies `/health`, `/usage`, and `/v1/models`. It skips chat inference by default so no provider quota is consumed. `--smoke-chat` is opt-in and sends two short requests.

Default addresses:

- Dashboard: `http://127.0.0.1:8000`
- OpenAI-compatible base URL: `http://127.0.0.1:8000/v1`
- Health: `http://127.0.0.1:8000/health`
- Models: `http://127.0.0.1:8000/v1/models`
- Usage: `http://127.0.0.1:8000/usage` (local bearer key required unless auth is disabled)

Set `GATEWAY_PORT` in `.env` to use a different port. The launchers preserve existing `.env` files and only create one from `.env.example` when missing.

## 4. Background operation

### Windows Task Scheduler

Create a task triggered **At log on** for the current Windows user. Set the action program to `powershell.exe`, arguments to `-NoProfile -ExecutionPolicy Bypass -File "C:\path\to\cm-ai-agent\scripts\start-background.ps1"`, and **Start in** to the repository folder. Use `stop.bat` to stop the gateway. Standard output and errors are written to `logs/gateway.stdout.log` and `logs/gateway.stderr.log`.

### macOS launchd

Create `~/Library/LaunchAgents/com.creativemindstudios.cmaiagent.plist` and replace the placeholders with the absolute repo path and `command -v node` result:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.creativemindstudios.cmaiagent</string>
  <key>ProgramArguments</key><array><string>/absolute/path/to/node</string><string>/absolute/path/to/cm-ai-agent/src/server.mjs</string></array>
  <key>WorkingDirectory</key><string>/absolute/path/to/cm-ai-agent</string>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/absolute/path/to/cm-ai-agent/logs/gateway.stdout.log</string>
  <key>StandardErrorPath</key><string>/absolute/path/to/cm-ai-agent/logs/gateway.stderr.log</string>
</dict></plist>
```

Then load/stop it with:

```bash
mkdir -p ~/Library/LaunchAgents
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.creativemindstudios.cmaiagent.plist
launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.creativemindstudios.cmaiagent.plist
```

### Linux / WSL2 systemd user service

Create `~/.config/systemd/user/cm-ai-agent.service`, replacing the paths with the output of `pwd` and `command -v node`:

```ini
[Unit]
Description=CM AI Agent local gateway
After=network.target

[Service]
Type=simple
WorkingDirectory=/absolute/path/to/cm-ai-agent
ExecStart=/absolute/path/to/node /absolute/path/to/cm-ai-agent/src/server.mjs
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
```

Enable/start or stop it:

```bash
systemctl --user daemon-reload
systemctl --user enable --now cm-ai-agent.service
systemctl --user stop cm-ai-agent.service
```

### Termux

```bash
termux-wake-lock
nohup ./start.sh >logs/gateway.log 2>&1 &
./stop.sh
```

Android can still suspend Termux; disable battery optimization for Termux only if you need persistent local service availability.

### Docker

The Compose service already uses `restart: unless-stopped`. Use `docker compose up -d` and `docker compose down` to control it.

## 5. Add providers and local runtimes

Open **Providers & Accounts**. Add a provider key in the dashboard (saved locally) or edit `.env` for source runs. Catalog entries include Gemini, Groq, Cerebras, OpenRouter, Hugging Face, Anthropic, OpenAI, Codestral, Ollama, LM Studio, vLLM, and custom OpenAI-compatible endpoints. Availability depends on the provider account, model name, quota, and network reachability.

For local inference, start the runtime first, enable it in **Providers & Accounts**, then click **Detect Local AI**. A listed model is not necessarily ready until the provider/runtime is configured and reachable. In Docker, local-host services may need a host-specific address; `127.0.0.1` inside a container refers to the container itself.

## 6. Connect Antigravity and coding tools

- **Antigravity:** the first-party `cm-ai sync`, `cm-ai doctor`, `cm-ai verify`, and safe `cm-ai restart-antigravity` commands use the official AGY-BYOM executable. Install it without an automatic app restart via `npx.cmd -y agy-byom@latest install --no-restart` (Windows) or `npx -y agy-byom@latest install --no-restart` (macOS/Linux). Docker users run the CLI from the host. The Windows-only `adapters/antigravity/setup-byom-studio.ps1` remains an alternative setup helper.
- **Codex CLI:** use `adapters/codex/config.toml` and set `AI_HUB_API_KEY` to match the local `GATEWAY_API_KEY`. Default model is `codex-code` (`gpt-4.1`); switch to `gpt-6.3-astra` if your OpenAI/Codex key or OpenRouter account has access. Direct OpenAI `gpt-6.3-astra` calls map to `max_completion_tokens` and omit default `temperature`/`top_p`; native audio/video and persistent reasoning require OpenAI's `/v1/responses` API directly.
- **Claude Code / Claude Desktop:** use the configs in `adapters/claude/`; the local MCP server is `adapters/claude/mcp-server.mjs`.
- **Cursor / Cline / Continue:** set the OpenAI-compatible base URL to `http://127.0.0.1:8000/v1`.

AGY-BYOM CLI-dependent controls are optional and depend on the host's `agy-byom` installation. The model gateway itself does not require the AGY-BYOM CLI to serve its local APIs. The first-party `cm-ai` CLI also provides `init`, `start`, `stop`, `status`, `list`, `health`, `add-model`, and `remove-model`; `health` does not send inference by default.

## 7. Tokens, context, voice, troubleshooting

- Token usage uses provider-reported counts when available; otherwise it estimates from text length. Estimates are not exact tokenization.
- The default 60-minute window and optional soft limit are local bookkeeping only; they do not reset upstream provider quotas.
- Context-window/output values are catalog metadata and may differ from current provider limits.
- Recent usage stores request metadata and token counts, not prompt contents or API keys.
- Browser speech recognition may require a supported Chromium browser and network service. Cloud Whisper transcription requires `GROQ_API_KEY` or `OPENAI_API_KEY`; browser mic meter and speech synthesis can work without those cloud keys.

### Gateway will not start

1. Confirm Node.js is v20+ with `node --version`.
2. Check that port 8000 is free, or choose another `GATEWAY_PORT`.
3. Confirm `.env` exists; the launchers create it from `.env.example` only when missing.
4. Check `logs/` for redirected background-service errors.
5. For Docker, run `docker compose ps` and `docker compose logs --tail=100 cm-ai-agent`.

### `/usage` returns 401

Use the local `GATEWAY_API_KEY` in `.env` or the dashboard's reveal/copy controls. This is not the same as a provider API key. Do not publish it.

### A model is unavailable

1. Confirm `/health` returns HTTP 200.
2. Check the provider status and add a valid key or start/enable a local runtime.
3. Confirm the model ID and account access/quota.
4. Refresh, then use **Sync All** for Antigravity if applicable.

### Security and data

The source default binds to loopback. Docker publishes only to host `127.0.0.1`; do not change this to `0.0.0.0` without a separate security review. `.env`, `data/`, logs, `node_modules/`, and release output are ignored by Git. Docker build context also excludes `.env`, local data, dependencies, and release output. Never commit provider keys.

## Credits

**CM AI Agent v4.0.0** · **CM-Studio77 — Creative Mind Studios**.
