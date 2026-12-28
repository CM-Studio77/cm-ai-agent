<p align="center">
  <img src="public/favicon.svg" alt="CM AI Agent logo" width="112" height="112" />
</p>

<h1 align="center">CM AI Agent</h1>

<p align="center">
  <strong>Local-first OpenAI-compatible AI gateway, multi-provider fallback router, Antigravity BYOM CLI, and desktop workspace.</strong><br />
  Connect OpenAI <code>gpt-6.3-astra</code>, <code>gpt-4.1</code>, Claude, Gemini, Groq, Cerebras, OpenRouter, Hugging Face, Codestral FIM, Ollama, LM Studio, and vLLM on Windows, macOS, Linux, WSL2, Termux, and Docker.
</p>

<p align="center">
  <a href="https://github.com/CM-Studio77/cm-ai-agent/releases/latest"><img alt="Latest Release" src="https://img.shields.io/github/v/release/CM-Studio77/cm-ai-agent?style=flat-square&color=22d3ee" /></a>
  <img alt="Node.js 20+" src="https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=node.js&logoColor=white" />
  <img alt="Platforms" src="https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2%20%7C%20Termux%20%7C%20Docker-6366f1?style=flat-square" />
  <a href="https://cm-studio77.github.io/cm-ai-agent/"><img alt="Docs Website" src="https://img.shields.io/badge/Website-GitHub%20Pages-0891b2?style=flat-square&logo=githubpages&logoColor=white" /></a>
</p>

<p align="center">
  <a href="https://cm-studio77.github.io/cm-ai-agent/"><strong>Website</strong></a> ·
  <a href="https://github.com/CM-Studio77/cm-ai-agent/releases/latest"><strong>Download Windows App</strong></a> ·
  <a href="SETUP_GUIDE.md"><strong>Setup Guide</strong></a> ·
  <a href="SETUP_GUIDE_HI.md"><strong>हिन्दी गाइड</strong></a> ·
  <a href="VIDEO_DEMO_SCRIPT_HI.md"><strong>Video Script</strong></a> ·
  <a href="docs/REFERENCE_ANALYSIS.md"><strong>Architecture</strong></a>
</p>

---

- **Version:** 4.0.0
- **Author / credit:** CM-Studio77 — Creative Mind Studios
- **GitHub repository:** [CM-Studio77/cm-ai-agent](https://github.com/CM-Studio77/cm-ai-agent)
- **Website:** [CM AI Agent on GitHub Pages](https://cm-studio77.github.io/cm-ai-agent/)
- **Latest Windows desktop installer:** [GitHub Releases](https://github.com/CM-Studio77/cm-ai-agent/releases/latest)
- **हिन्दी सेटअप:** [SETUP_GUIDE_HI.md](SETUP_GUIDE_HI.md)
- **वीडियो डेमो स्क्रिप्ट:** [VIDEO_DEMO_SCRIPT_HI.md](VIDEO_DEMO_SCRIPT_HI.md)
- **Reference review:** [docs/REFERENCE_ANALYSIS.md](docs/REFERENCE_ANALYSIS.md)

CM AI Agent is a local AI model hub with an OpenAI-compatible gateway, a browser dashboard, cloud-provider routing, local runtime support, usage insights, voice tools, and an integrated AGY-BYOM bridge for Antigravity, Codex CLI, Claude Code (MCP), Cursor, Cline, and Continue. The gateway and browser dashboard run on Windows, macOS, Linux, WSL2, Android Termux, and Docker using Node.js 20+.

> [!IMPORTANT]
> The GitHub Pages website is static. It does not host the gateway, receive API keys, or provide remote chat. The gateway runs on the user's device or container. The currently published native desktop installer is Windows-only; macOS/Linux/WSL/Termux use the gateway and browser dashboard.

## Features

- Local loopback gateway at `http://127.0.0.1:8000` with OpenAI-compatible chat/models, Responses API, Anthropic Messages, and audio routes.
- Provider routing, configurable fallback, and optional key rotation across supported cloud APIs and local runtimes.
- Dashboard status for active/offline model routes and providers.
- Token totals and usage by model/provider inside a configurable window; prompts are not stored in usage history.
- Model explorer showing configured context-window and maximum-output metadata. These are catalog values; upstream limits may differ.
- Browser microphone, speech recognition/synthesis, and optional Whisper/TTS endpoints.
- Integrated AGY-BYOM support. The first-party `cm-ai` CLI provides `init`, `start`, `stop`, `status`, `list`, `health`, `add-model`, `remove-model`, `sync`, `doctor`, `fix`, `verify`, and `restart-antigravity`. Real Antigravity settings sync and process-aware restart use the official `agy-byom` executable; the gateway/dashboard still work without that optional adapter.
- Windows Electron shell and NSIS installer; all other platforms can use the browser dashboard.

## Supported models and aliases

| Alias | Routing / fallback chain | Configured context | Max output | Notes |
| --- | --- | --- | --- | --- |
| `auto` | Gemini 2.5 Flash → Groq → OpenRouter → Claude → OpenAI → Ollama | 128K | 8K | Recommended default |
| `gpt-6.3-astra` | OpenAI `gpt-6.3-astra` → OpenRouter → OpenAI `gpt-4.1` → Gemini 2.5 Pro → Groq | 1.05M | 128K | Uses `max_completion_tokens` and omits default `temperature`/`top_p` on direct OpenAI calls; access requires an eligible OpenAI/Codex key. Native audio/video & persistent reasoning require OpenAI's `/v1/responses` API directly. |
| `codex-code` | OpenAI `gpt-4.1` → OpenRouter → Gemini 2.5 Pro → Groq | 128K | 16K | Stable Codex CLI coding default |
| `codex-fim` | Codestral → Ollama → Groq → Gemini | 32K | 512 | Fill-in-the-Middle autocomplete |
| `gemini-fast` / `gemini-pro` | Google Gemini 2.5 Flash / Pro → OpenRouter | 1M | 8K | Vision & reasoning support |
| `claude-smart` / `claude-opus` / `claude-haiku` | Anthropic Claude → OpenRouter / fallback | 200K | 4K–8K | Native `/v1/messages` + OpenAI translation |
| `groq-fast` / `cerebras-fast` | Groq / Cerebras inference | 128K–131K | 8K | Low-latency free-tier friendly |
| `openrouter-free` / `hf-free` | OpenRouter `:free` / Hugging Face router | 128K | 4K | Multi-model open routers |
| `ollama-local` / `lmstudio-local` / `vllm-local` | Local offline runtimes (`11434`, `1234`, `8001`) | 32K | 4K | No API key required |

> Context-window and maximum-output figures above are catalog metadata configured in `config/models.json`; actual upstream limits and model access depend on your provider account and tier.

## First-party `cm-ai` CLI

Use one command at a time:

```text
Windows:     .\cm-ai.bat init   /   .\cm-ai.bat start   /   .\cm-ai.bat health
macOS/Linux: ./cm-ai init       /   ./cm-ai start       /   ./cm-ai health
```

`cm-ai health` checks the local gateway, model routes, and local runtimes without sending an inference request; `cm-ai health --deep` is opt-in for AGY-BYOM diagnostics. `cm-ai add-model` reads cloud keys from an environment variable rather than from command-line arguments. `cm-ai sync` sends only currently active model IDs to the official AGY-BYOM CLI. `cm-ai restart-antigravity` asks before a graceful restart unless `--yes` is explicitly supplied.

Example local Ollama model:

```bash
./cm-ai add-model --id ollama-qwen --name "Ollama Qwen" --base-url http://127.0.0.1:11434/v1 --model qwen2.5-coder:7b --no-key --sync
```

See [SETUP_GUIDE_HI.md](SETUP_GUIDE_HI.md) or [SETUP_GUIDE.md](SETUP_GUIDE.md) for full platform commands.

### Enable real Antigravity sync

The gateway and `cm-ai` model controls run independently. To update the actual Antigravity picker, install the [official AGY-BYOM CLI](https://github.com/minhdevtry/agy-byom) using its verified installer. The `--no-restart` option avoids restarting an already open Antigravity during installation:

```powershell
npx.cmd -y agy-byom@latest install --no-restart
```

```bash
npx -y agy-byom@latest install --no-restart
```

Then run `cm-ai sync`, `cm-ai doctor`, and `cm-ai verify`. To refresh the picker, save your work and run `cm-ai restart-antigravity` from a terminal outside Antigravity. Docker users run `cm-ai sync` from the host where the official CLI is installed.

## Prerequisites

- Node.js 20+ and npm. Node.js 22 LTS is a good default.
- Git to clone the repository.
- Docker Engine + the Docker Compose plugin, only for the container workflow.
- No Python runtime or virtual environment is required; this project is Node.js-only.

### Install Node.js and Git

Use the package manager for your system, then confirm `node --version` prints `v20` or later:

| Platform | Prerequisite command |
| --- | --- |
| Windows 10/11 | `winget install --id OpenJS.NodeJS.LTS --exact`; install Git with `winget install --id Git.Git --exact` |
| macOS (Intel/Apple Silicon) | `brew install node git` |
| Ubuntu/Debian | `sudo apt update && sudo apt install -y nodejs npm git` (verify Node is 20+; older distro packages need a current Node LTS install) |
| Fedora/CentOS Stream | `sudo dnf install -y nodejs npm git` (verify Node is 20+) |
| Arch Linux | `sudo pacman -S nodejs npm git` |
| Termux | `pkg update -y && pkg install -y nodejs-lts git` |
| WSL2 | Install Node.js and Git inside the WSL distribution; use the Linux commands above. |

## Clone, install, start, verify, stop

### Windows PowerShell

```powershell
git clone https://github.com/CM-Studio77/cm-ai-agent.git
Set-Location cm-ai-agent
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
.\cm-ai.bat init
.\cm-ai.bat start
```

The gateway stays in the current terminal. Open a second PowerShell window in the repo to run `.\cm-ai.bat health` and `.\cm-ai.bat list`; stop it with `.\cm-ai.bat stop` (or press Ctrl+C in the server window). `install.ps1 -GatewayOnly` omits Electron build dependencies; the default install includes them for the Windows desktop shell.

### macOS and Linux

```bash
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
bash install.sh
./cm-ai init
./cm-ai start
```

Open a second terminal in the repo and run `./cm-ai health` and `./cm-ai list`; stop with `./cm-ai stop` or Ctrl+C. `install.sh --with-desktop` installs the optional Electron development/build dependencies. The installer detects macOS, WSL2, Termux, and common package managers and gives a matching Node.js prerequisite hint. It never silently installs system packages with `sudo`.

### WSL2

Use the macOS/Linux commands inside the WSL filesystem (for example `~/cm-ai-agent`), not `/mnt/c` for a high-churn `node_modules` tree. Make sure `node --version` inside WSL is 20+. To use systemd background services, enable systemd in `/etc/wsl.conf`, then run `wsl --shutdown` from Windows before reopening the distribution.

### Android Termux

Install Termux from F-Droid or its official GitHub releases, then:

```bash
pkg update -y
pkg install -y git
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
bash install_termux.sh
./cm-ai init
./cm-ai start
```

In a second Termux session run `./cm-ai health` and `./cm-ai list`; stop with `./cm-ai stop`. Termux setup installs `nodejs-lts` if Node.js 20+ is missing. The Electron desktop shell is not supported on Android; use the local browser dashboard. Android battery management may stop long background jobs.

### Docker / Docker Compose

With Docker Engine + Compose or Docker Desktop installed:

```bash
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
docker compose up --build -d
docker compose exec cm-ai-agent node scripts/check-gateway.mjs
```

Open `http://127.0.0.1:8000`. The container's data, `.env`, custom providers, and usage are stored in the named volume `cm-ai-agent-state`; `docker compose down` preserves it. `docker compose down -v` deletes that persistent state. Compose publishes only on host loopback by default. Do not change the port binding to a public interface without separately reviewing authentication and network security. Add provider keys in the dashboard after first start; do not bake `.env` into the image.

## Start / verify / stop cheat sheet

Run the verification command in a second terminal while the foreground server is running.

| Platform | Start | Verify health, usage, and `/v1/models` | Stop |
| --- | --- | --- | --- |
| Windows | `.\cm-ai.bat start` | `.\cm-ai.bat health` / `.\cm-ai.bat list` | `.\cm-ai.bat stop` |
| macOS | `./cm-ai start` | `./cm-ai health` / `./cm-ai list` | `./cm-ai stop` |
| Linux | `./cm-ai start` | `./cm-ai health` / `./cm-ai list` | `./cm-ai stop` |
| WSL2 | `./cm-ai start` | `./cm-ai health` / `./cm-ai list` | `./cm-ai stop` |
| Termux | `./cm-ai start` | `./cm-ai health` / `./cm-ai list` | `./cm-ai stop` |
| Docker | `docker compose up --build -d` | `docker compose exec cm-ai-agent node scripts/check-gateway.mjs` | `docker compose down` |

`test_gateway.bat` and `test_gateway.sh` do not make paid inference requests by default. The optional `--smoke-chat` test uses upstream quota.

## Run in the background

- **Windows Task Scheduler:** create an At log on task for the current user. Set the action to `powershell.exe`, arguments `-NoProfile -ExecutionPolicy Bypass -File "C:\path\to\cm-ai-agent\scripts\start-background.ps1"`, and the Start in folder to the repo. Use `stop.bat` to stop it. Logs go to `logs/gateway.stdout.log` and `logs/gateway.stderr.log`.
- **macOS launchd:** create `~/Library/LaunchAgents/com.creativemindstudios.cmaiagent.plist`, replace the two `/absolute/path/...` placeholders, and use `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.creativemindstudios.cmaiagent.plist`. Stop with `launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.creativemindstudios.cmaiagent.plist`.
- **Linux/systemd user service:** create `~/.config/systemd/user/cm-ai-agent.service` with `ExecStart=/usr/bin/node /absolute/path/cm-ai-agent/src/server.mjs` and `WorkingDirectory=/absolute/path/cm-ai-agent`; then run `systemctl --user daemon-reload && systemctl --user enable --now cm-ai-agent.service`. Stop with `systemctl --user stop cm-ai-agent.service`.
- **WSL2:** the Linux systemd user-service instructions apply after systemd is enabled in the distribution.
- **Termux:** use `termux-wake-lock` if appropriate, then `nohup ./start.sh >logs/gateway.log 2>&1 &`; stop with `./stop.sh`. Android may still suspend/kill Termux in the background.
- **Docker:** `docker compose up -d` uses `restart: unless-stopped`; stop with `docker compose down`.

## Windows desktop app

Download the installer from [GitHub Releases](https://github.com/CM-Studio77/cm-ai-agent/releases/latest), run it, then launch **CM AI Agent**. The app's `.env`, usage history, and custom provider data live in its local Windows user-data folder. To build locally, install Node.js 20+ and run:

```powershell
npm.cmd ci
npm.cmd run desktop:build
```

The output is written to `release/`. The installer includes `cm-ai.bat` beside the app executable; run `.\cm-ai.bat help` or `.\cm-ai.bat health` from the install folder. It uses the app's user-data directory and can use Electron's bundled Node runtime if system Node.js is absent. Antigravity sync/doctor/verify/restart still require the official AGY-BYOM executable.

## Connect your tools

- **Antigravity:** install the official AGY-BYOM CLI using its verified installer, then run `cm-ai sync`, `cm-ai doctor`, and `cm-ai verify`. `cm-ai restart-antigravity` uses the upstream guarded restart flow; it does not force-kill the app. The Windows-only `adapters/antigravity/setup-byom-studio.ps1` remains an alternative setup helper.
- **Codex CLI:** use `adapters/codex/config.toml` and set the local gateway API key in your environment.
- **Claude Code / Claude Desktop:** use `adapters/claude/`; the local MCP server is `adapters/claude/mcp-server.mjs`.
- **Cursor / Cline / Continue:** use `http://127.0.0.1:8000/v1` as the OpenAI-compatible base URL.

The local bearer key is in `.env` for source runs, in the Docker state volume for containers, and in the app's user-data `.env` for packaged Windows runs. Never paste it into a public issue or commit it.

## Token and context notes

- Prompt, completion, and total token counts use provider-reported usage when available. If a provider omits usage, the gateway estimates tokens from text length; estimates are not exact tokenization.
- The 60-minute window and optional soft limit are local bookkeeping only and do not reset or extend provider quotas.
- Context-window and maximum-output values are configured catalog metadata, not guaranteed upstream limits.
- Recent usage stores request metadata and token counts, not prompt text or API keys.

## Project layout

```text
cm-ai-agent/
├── desktop/main.cjs                 # Windows Electron desktop shell
├── config/models.json               # Provider/model catalog and fallback chain
├── src/                             # Gateway, router, integrations, usage, config
├── public/                          # Local dashboard UI
├── scripts/cm-ai.mjs                # First-party cross-platform CLI
├── cm-ai.bat / cm-ai                # Windows and POSIX CLI launchers
├── site/index.html                  # Static GitHub Pages site + local config builder
├── adapters/                        # AGY-BYOM and coding-tool configs
├── docs/REFERENCE_ANALYSIS.md       # Architecture/workflow review
├── SETUP_GUIDE_HI.md                # Simple Hindi setup guide
├── VIDEO_DEMO_SCRIPT_HI.md          # Hindi recording plan and voiceover
├── scripts/                         # Checks and Windows background launcher
├── install.ps1 / install.sh         # Windows and macOS/Linux/WSL setup
├── install_termux.sh                # Android Termux setup
├── Dockerfile / docker-compose.yml  # Container setup
├── .env.example                     # Safe local configuration template
├── start.bat / start.sh             # Gateway launchers
└── README.md / SETUP_GUIDE.md
```

## Security and privacy

The source gateway defaults to `127.0.0.1`, keeps provider keys in a local `.env`, and protects local admin routes. Docker binds to `127.0.0.1` on the host and uses an isolated persistent volume. `.env`, `data/`, logs, build output, dependencies, and Docker build secrets are excluded from Git/Docker contexts. Avoid binding the gateway to a public interface unless you add a separately reviewed authentication and network-security layer.

## Credits

**CM AI Agent v4.0.0** · **CM-Studio77 — Creative Mind Studios**.
