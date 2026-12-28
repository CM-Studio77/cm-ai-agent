# CM AI Agent — Setup & Troubleshooting

**Version:** 4.0.0
**Credits:** CM Studio · CM-Studio77

This guide covers the Windows desktop app, local gateway, providers, Antigravity/IDE integrations, token reporting, and microphone/voice setup.

## 1. Install or run the app

### Recommended: Windows desktop installer

1. Download the latest installer from [GitHub Releases](https://github.com/CM-Studio77/cm-ai-agent/releases/latest).
2. Run the installer and launch **CM AI Agent** from Start or the desktop shortcut.
3. The app starts its local gateway and opens a desktop window. Its `.env`, usage history, and custom provider entries are stored in the app’s local Windows user-data folder, not under `Program Files`.

### Run from source

Install Node.js 20+ first, open PowerShell in the project folder, then:

```powershell
npm.cmd install
npm.cmd run desktop
```

Or start only the gateway and browser dashboard:

```powershell
./start.bat
```

The source launcher creates `.env` from `.env.example` on first run and opens `http://127.0.0.1:8000`. Keep the terminal open. Stop it with Ctrl+C or run `stop.bat`.

To build the installer locally:

```powershell
npm.cmd run desktop:build
```

Output: `release/CM-AI-Agent-Setup-4.0.0.exe` (exact version follows `package.json`).

## 2. Add a provider or local runtime

Open **Providers & Accounts**. Add a provider key in the dashboard (saved locally) or edit `.env` for a source run. Supported catalog entries include Gemini, Groq, Cerebras, OpenRouter, Hugging Face, Anthropic, OpenAI, Codestral, Ollama, LM Studio, vLLM, and custom OpenAI-compatible endpoints. Availability depends on provider account access, model name, service quota, and network reachability.

For local inference, start the runtime first (for example, Ollama), enable it in Providers & Accounts, then click **Detect Local AI**. A listed model is not necessarily ready until the provider/runtime is configured and reachable.

Never commit `.env` or paste an API key into a public issue. The repository `.gitignore` excludes `.env`, runtime `data/`, logs, dependency folders, and packaged output.

## 3. Confirm health and usage

Use the dashboard status or run:

```powershell
npm.cmd run test-gateway
```

The checker reports `/health`, `/usage`, and `/v1/models` without consuming upstream inference quota. An optional chat/streaming smoke test is available with `npm.cmd run test-gateway -- --smoke-chat`; it sends two short requests and may use provider quota.

- Health: `http://127.0.0.1:8000/health`
- Usage: `http://127.0.0.1:8000/usage` (requires the local bearer key unless local auth is disabled)
- Models: `http://127.0.0.1:8000/v1/models`
- OpenAI chat: `POST http://127.0.0.1:8000/v1/chat/completions`

## 4. Connect Antigravity and coding tools

- **Antigravity:** click **Sync All** in the dashboard or run `adapters\antigravity\setup-byom-studio.ps1`. If the model dropdown is stale, use the dashboard’s safe restart snippet or `restart_antigravity.bat`.
- **Codex CLI:** use `adapters/codex/config.toml` and set its environment key to the same local gateway key.
- **Claude Code / Claude Desktop:** use `adapters/claude/claude-code-settings.json` or `claude-desktop-mcp.json`; the local MCP server is `adapters/claude/mcp-server.mjs`.
- **Cursor / Cline / Continue:** use the included adapter configuration and base URL `http://127.0.0.1:8000/v1`.

If Antigravity does not close during restart, don’t force-kill it while a task or unsaved prompt is active. Focus the app, press **Ctrl+Q** or choose **File → Exit**, answer any save prompt, then run `restart_antigravity.bat` again.

## 5. Read token and model limits accurately

The **Tokens & Context** tab shows prompt, completion, and total tokens for the current local tracking window, plus breakdowns by model and provider. The default window is 60 minutes. The optional soft limit is only a local warning/control; it does not change a provider’s quota.

Context-window and maximum-output numbers come from this project’s configured model catalog. They can be stale or differ from a provider’s current endpoint limits, particularly for aliases with fallback targets. Use them as configuration guidance, not a guarantee. Usage uses upstream token counts when supplied; otherwise the gateway estimates from text length (roughly characters ÷ 4). Prompt contents are not written to usage history.

## 6. Microphone and voice troubleshooting

1. In the desktop app, press **Test Mic**. In browser mode, allow microphone access for the local page when prompted.
2. In Windows **Settings → Privacy & security → Microphone**, enable microphone access and desktop-app access.
3. In **Settings → System → Sound → Input**, select the actual mic, unmute it, and verify input level.
4. Close apps that may hold the device (Meet, Teams, Zoom, OBS, Recorder), then retry.
5. For browser speech recognition, use a supported Chromium browser and verify internet/service availability; it is a browser speech service and may not work offline. Browser text-to-speech uses voices installed on Windows.
6. **Record (Whisper)** requires an active `GROQ_API_KEY` or `OPENAI_API_KEY`. Without a transcription key, the microphone meter and browser speech tools may still work, but cloud transcription will not.

### Common microphone errors

- **Permission denied / not allowed:** allow mic access in Windows and the browser/desktop prompt; restart the app after changing Windows privacy permissions.
- **No device / not found:** reconnect/select the microphone in Windows Sound settings.
- **Device busy / not readable:** close another app using the mic.
- **No transcript:** check browser speech recognition support or add a transcription provider key for Whisper.

## 7. Troubleshooting model status

### A model appears unavailable

1. Confirm the gateway is running: `/health` should return HTTP 200 and show the local endpoint.
2. Open **Providers & Accounts** and check the provider status. Add a valid key or start/enable a local runtime.
3. Confirm the requested model ID is valid for that provider and that the provider account still has access/quota.
4. Click **Refresh**, then **Sync All** for Antigravity. Check `/v1/models` for `active` vs `missing_key` status.
5. If a service recently failed, its circuit breaker/cooldown may need time to recover; use the provider health indicators rather than repeatedly retrying.

A configured model alias can appear in a picker even if its upstream key is absent. “Listed” means configured; “active” means at least one eligible route is currently configured, not that a remote service is guaranteed to answer every request.

### Port 8000 is busy

Close the other local gateway instance before starting another. Check the dashboard for an already-running instance first. Do not launch duplicate copies against the same configuration folder.

### Antigravity restart appears stuck

If the app is waiting for an unsaved-work or graceful-close prompt, finish that prompt in the app (Ctrl+Q / File → Exit) and rerun the restart helper. The helper avoids force-killing work.

### `/usage` is unauthorized

Use the local `GATEWAY_API_KEY` shown by the dashboard’s reveal/copy controls. The local API key is not the same as a provider API key. Do not expose it publicly.

## 8. Public website and privacy

The GitHub Pages site is static and contains no server-side gateway. It does not collect provider credentials. All model routing, usage, provider configuration, and voice processing run on the user’s machine, subject to the selected provider’s own service terms.

## Credits

**CM AI Agent v4.0.0** · **CM Studio · CM-Studio77**
