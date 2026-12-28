# Antigravity Connection Guide — CM AI Agent

**Credits:** CM Studio · CM-Studio77

After starting **`start.bat`** (and adding at least one real API key in the Web Dashboard or `.env`):

## Option A: One-Click CLI Registration (Recommended)
```powershell
powershell -ExecutionPolicy Bypass -File "adapters\antigravity\setup-byom-studio.ps1"
```
Then restart Antigravity safely with:
```cmd
restart_antigravity.bat
```

## Option B: Manual Entry in BYOM Studio UI
Open **BYOM Studio** sidecar (or `http://127.0.0.1:24180/studio`) → **Connect** → **Custom Provider**:

- **Provider ID:** `ai-hub`
- **Display Name:** `CM AI Agent`
- **API Dialect:** `openai-compatible`
- **Base URL:** `http://127.0.0.1:8000/v1`
- **Auth Type:** `bearer`
- **API Key:** value of `GATEWAY_API_KEY` from `.env` (copy with one click from `http://127.0.0.1:8000`)
- **Recommended Model Aliases:** `auto`, `gemini-fast`, `gemini-pro`, `groq-fast`, `cerebras-fast`, `hf-free`, `claude-smart`, `gpt-6.3-astra`, `codex-code`, `openrouter-free`, `ollama-local`, `lmstudio-local`, `custom-proxy`
- **Context Window:** `128000`
- **Max Output Tokens:** `8192`

Toggle your chosen model(s) **On** in the **Models** tab, then restart Antigravity cleanly (`Ctrl+Q` and reopen via `restart_antigravity.bat`).

> Verify tool calling works: `agy-byom test-tools --provider ai-hub --model auto --json`
