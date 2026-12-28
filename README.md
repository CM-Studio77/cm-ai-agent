# CM AI Agent

- **Version:** 4.0.0
- **Credits:** CM Studio · CM-Studio77
- **Repository:** [CM-Studio77/cm-ai-agent](https://github.com/CM-Studio77/cm-ai-agent)
- **Website:** [CM AI Agent on GitHub Pages](https://cm-studio77.github.io/cm-ai-agent/)

CM AI Agent is a desktop-first, privacy-minded local workspace for connecting cloud AI providers and local model runtimes through one OpenAI-compatible gateway. It includes a unified dashboard, model readiness, provider controls, a token/context explorer, quick chat, browser voice tools, and integrations for coding tools and Antigravity.

> [!IMPORTANT]
> The website is a static product page. It does not host the gateway, receive API keys, or provide remote chat. The Windows desktop app and gateway run locally on your machine.

## Features

- One loopback gateway at `http://127.0.0.1:8000` with OpenAI-compatible chat/models, Responses API, Anthropic Messages, and audio routes.
- Provider routing, configurable fallback, and optional key rotation across supported cloud APIs and local runtimes.
- Dashboard status for active/offline model routes and providers.
- Token totals and usage by model/provider inside a configurable window (60 minutes by default); prompts are not stored in usage history.
- Model explorer showing configured context-window and maximum-output metadata. These are catalog values; upstream service limits may differ or change.
- Chat, microphone level meter, browser speech recognition/synthesis, and optional Whisper transcription/TTS endpoints.
- Embedded integration implementation for Antigravity and IDE adapters. The product UI uses CM AI Agent branding; internal integration files remain in the project.
- Windows desktop shell with local gateway lifecycle management and microphone permissions.

## Get the Windows app

Download the latest installer from [GitHub Releases](https://github.com/CM-Studio77/cm-ai-agent/releases/latest). Run the installer, launch **CM AI Agent**, then open **Providers & Accounts** to add an API key or enable a local runtime. The packaged app stores `.env` and usage/custom-provider data in its local Windows user-data folder rather than the installation directory.

## Run from source

Requirements: Windows 10/11 and Node.js 20 or later. For the desktop shell, npm downloads Electron and electron-builder.

```powershell
npm.cmd install
npm.cmd run desktop
```

Build an NSIS Windows installer:

```powershell
npm.cmd run desktop:build
```

The installer is written to `release/`. To use the web dashboard without the Electron shell, double-click `start.bat` (or run `npm.cmd start`) and open `http://127.0.0.1:8000`.

On first launch from source, `start.bat` creates `.env` from `.env.example`. Add a real provider key in the dashboard or `.env`, or start Ollama/LM Studio and enable it. Do not commit `.env`.

## Quick verification

```powershell
npm.cmd run test-gateway
```

The checker tests local health, usage, and model listing without making paid inference requests. Chat plus SSE inference checks are opt-in (`npm.cmd run test-gateway -- --smoke-chat`) because they consume provider quota. Direct endpoints:

- `GET http://127.0.0.1:8000/health`
- `GET http://127.0.0.1:8000/usage` (gateway key required unless local auth is disabled)
- `GET http://127.0.0.1:8000/v1/models`
- `POST http://127.0.0.1:8000/v1/chat/completions`

## Connect your tools

- **Antigravity:** use the dashboard’s **Sync All** action or the included `adapters/antigravity/setup-byom-studio.ps1`, then restart Antigravity cleanly. The integration implementation remains under `src/byom-engine.mjs` and `adapters/`.
- **Codex CLI:** use `adapters/codex/config.toml` and set the local gateway API key in your environment.
- **Claude Code / Claude Desktop:** use the configs in `adapters/claude/`; Claude Desktop can use the included local MCP server.
- **Cursor / Cline / Continue:** use the project adapter files and `http://127.0.0.1:8000/v1` as the OpenAI-compatible base URL.

The local bearer key is in `.env` for source runs and in the app’s user-data `.env` for packaged runs. Use the dashboard’s copy action to retrieve it; never paste it into a public issue or commit.

## Token and context notes

- Prompt, completion, and total token counts use provider-reported usage when available. If a provider omits usage, the gateway estimates tokens from text length (approximately characters ÷ 4); estimates are not exact tokenization.
- The 60-minute window and optional soft limit are local bookkeeping only. They do not reset or extend provider quotas.
- Per-model context/output values are configured catalog metadata. They are not dynamically guaranteed limits from every upstream provider, and routed aliases may target providers with different caps.
- Recent usage stores request metadata and token counts, not prompt text or API keys.

## Project layout

```text
cm-ai-agent/
├── desktop/main.cjs                 # Electron desktop shell
├── config/models.json               # Provider/model catalog and fallback chain
├── src/                             # Gateway, router, integrations, usage, config
├── public/                          # Local dashboard UI
├── site/index.html                  # Static GitHub Pages product site
├── adapters/                        # Antigravity and coding-tool configs
├── scripts/                         # Local verification helpers
├── .env.example                     # Safe local configuration template
├── start.bat                        # Source-mode gateway + browser launcher
├── start_desktop.bat                # Source-mode desktop shell launcher
├── README.md
└── SETUP_GUIDE.md
```

## Security and privacy

The gateway defaults to `127.0.0.1`, keeps provider keys in a local `.env`, and protects local admin routes. `.env`, `data/`, logs, build output, and dependencies are ignored by Git. Avoid changing the bind address to a public interface unless you add a separately reviewed authentication and network-security layer.

## Credits

**CM AI Agent v4.0.0** · Built by **CM Studio · CM-Studio77**.
