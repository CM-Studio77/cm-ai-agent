# CM AI Agent v4.0.0 — CM-Studio77 — Creative Mind Studios
# Registers CM AI Agent (http://127.0.0.1:8000/v1) inside
# agy-byom / BYOM Studio and syncs Antigravity.
# Reads GATEWAY_API_KEY from .env without printing it.
param(
  [switch]$Restart
)

$ErrorActionPreference = 'Stop'
$hubRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$envPath = Join-Path $hubRoot '.env'
if (-not (Test-Path -LiteralPath $envPath)) {
  $envPath = Join-Path $hubRoot '.env.example'
}

$gwHost = '127.0.0.1'
$gwPort = '8000'
$gwKey = ''
foreach ($line in Get-Content -LiteralPath $envPath) {
  $t = $line.Trim()
  if (-not $t -or $t.StartsWith('#')) { continue }
  $i = $t.IndexOf('=')
  if ($i -le 0) { continue }
  $k = $t.Substring(0, $i).Trim()
  $v = $t.Substring($i + 1).Trim().Trim('"').Trim("'")
  if ($k -eq 'GATEWAY_HOST' -and $v) { $gwHost = $v }
  elseif ($k -eq 'GATEWAY_PORT' -and $v) { $gwPort = $v }
  elseif ($k -eq 'GATEWAY_API_KEY') { $gwKey = $v }
}

$baseUrl = "http://${gwHost}:${gwPort}/v1"
$models = 'auto,gemini-fast,gemini-pro,groq-fast,cerebras-fast,hf-free,claude-smart,gpt-6.3-astra,codex-code,openrouter-free,ollama-local,lmstudio-local,custom-proxy'

try {
  $health = Invoke-RestMethod -Uri "http://${gwHost}:${gwPort}/health" -TimeoutSec 2
  Write-Host "[ai-hub] Verified hub is online at $baseUrl ($($health.configuredProviders)/$($health.totalProviders) providers configured)." -ForegroundColor Green
} catch {
  Write-Warning "CM AI Agent is not reachable on http://${gwHost}:${gwPort}/health yet. Start start.bat before using these models in Antigravity!"
}

if (-not (Get-Command agy-byom -ErrorAction SilentlyContinue)) {
  Write-Error "Connected model integration CLI not found in PATH. Enter settings manually from byom-studio-guide.md."
  exit 1
}

if ($gwKey) {
  $env:AI_HUB_GATEWAY_KEY = $gwKey
  agy-byom add-provider `
    --id ai-hub `
    --name "CM AI Agent" `
    --api openai-compatible `
    --base-url $baseUrl `
    --auth bearer `
    --api-key-env AI_HUB_GATEWAY_KEY `
    --model $models `
    --context 128000 `
    --max-tokens 8192 `
    --sync `
    --json
  Remove-Item Env:AI_HUB_GATEWAY_KEY -ErrorAction SilentlyContinue
} else {
  agy-byom add-provider `
    --id ai-hub `
    --name "CM AI Agent" `
    --api openai-compatible `
    --base-url $baseUrl `
    --auth none `
    --model $models `
    --context 128000 `
    --max-tokens 8192 `
    --sync `
    --json
}

Write-Output "Synced CM AI Agent ($baseUrl) into Antigravity."
if ($Restart) {
  & (Join-Path $hubRoot 'scripts\restart-antigravity.ps1') -NoWait
} else {
  Write-Output "Run restart_antigravity.bat (or quit & reopen Antigravity with Ctrl+Q) to refresh the model dropdown."
}
