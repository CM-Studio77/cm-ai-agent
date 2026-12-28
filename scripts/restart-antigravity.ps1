<#
Custom AI Agent v4.0.0
Credits: CM Studio · CM-Studio77

Safe Antigravity Restart & Sync Helper.
Why this exists:
  `agy-byom restart-antigravity` sends a graceful quit signal to Antigravity.
  If an active chat, unsaved file dialog, or background tray process blocks
  auto-close, it cannot close Antigravity automatically. This helper:
    1. Checks that Custom AI Hub is healthy on http://127.0.0.1:<PORT>/health
    2. Syncs `ai-hub` into agy-byom
    3. Attempts a clean restart (or waits for you to press Ctrl+Q / File -> Exit)
    4. Relaunches Antigravity using the agy-byom hook script
    5. Verifies `agy-byom doctor --json`
#>
param(
  [switch]$SyncOnly,
  [switch]$NoWait
)

$ErrorActionPreference = 'Continue'
$hubRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$setupScript = Join-Path $hubRoot 'adapters\antigravity\setup-byom-studio.ps1'
$launchHook = Join-Path $env:APPDATA 'agy-byom\launch-antigravity.cmd'

Write-Host '================================================================' -ForegroundColor Cyan
Write-Host ' CM AI Agent — Safe Antigravity Restart' -ForegroundColor Cyan
Write-Host ' Built by CM Studio · CM-Studio77' -ForegroundColor DarkCyan
Write-Host '================================================================' -ForegroundColor Cyan

# Read port from .env if present
$gwHost = '127.0.0.1'
$gwPort = '8000'
$envFile = Join-Path $hubRoot '.env'
if (Test-Path -LiteralPath $envFile) {
  foreach ($line in Get-Content -LiteralPath $envFile) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $i = $t.IndexOf('=')
    if ($i -le 0) { continue }
    $k = $t.Substring(0, $i).Trim()
    $v = $t.Substring($i + 1).Trim().Trim('"').Trim("'")
    if ($k -eq 'GATEWAY_HOST' -and $v) { $gwHost = $v }
    elseif ($k -eq 'GATEWAY_PORT' -and $v) { $gwPort = $v }
  }
}

$healthUrl = "http://${gwHost}:${gwPort}/health"
try {
  $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3
  Write-Host "[1/4] Custom AI Hub is ONLINE at http://${gwHost}:${gwPort} ($($health.configuredProviders)/$($health.totalProviders) providers configured)" -ForegroundColor Green
  if ($health.configuredProviders -eq 0) {
    Write-Host "      NOTE: No API keys configured yet. Open http://${gwHost}:${gwPort} -> Providers & Keys to add one." -ForegroundColor Yellow
  }
} catch {
  Write-Host "[1/4] WARNING: Custom AI Hub is NOT running on $healthUrl." -ForegroundColor Yellow
  Write-Host '      Run start.bat first so Antigravity does not mark ai-hub models as unavailable!' -ForegroundColor Yellow
}

if (-not (Get-Command agy-byom -ErrorAction SilentlyContinue)) {
  Write-Host '[2/4] ERROR: agy-byom CLI not found in PATH.' -ForegroundColor Red
  exit 1
}

Write-Host '[2/4] Syncing Custom AI Hub into agy-byom...' -ForegroundColor Cyan
& $setupScript

if ($SyncOnly) {
  Write-Host 'Sync completed (--SyncOnly specified). Quit & reopen Antigravity whenever ready.' -ForegroundColor Green
  exit 0
}

Write-Host '[3/4] Checking running Antigravity processes...' -ForegroundColor Cyan
$procs = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue
if ($procs) {
  Write-Host '      Attempting graceful quit via agy-byom restart-antigravity...' -ForegroundColor Gray
  agy-byom restart-antigravity --yes
  Start-Sleep -Seconds 3

  $stillRunning = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue
  if ($stillRunning) {
    Write-Host ''
    Write-Host '  [!] Antigravity is still open (blocked by an active task, unsaved prompt, or tray window).' -ForegroundColor Yellow
    Write-Host '      Please close Antigravity cleanly yourself: press Ctrl+Q (or File -> Exit).' -ForegroundColor White
    if ($NoWait) {
      Write-Host '      Then run this script again (or launch via %APPDATA%\agy-byom\launch-antigravity.cmd).' -ForegroundColor Yellow
      exit 0
    }
    Write-Host '      Waiting for Antigravity to exit (press Ctrl+C to cancel)...' -ForegroundColor Cyan
    while (Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue) {
      Start-Sleep -Seconds 2
    }
    Write-Host '      Antigravity exited cleanly!' -ForegroundColor Green
  }
} else {
  Write-Host '      Antigravity is not currently running.' -ForegroundColor Green
}

Write-Host '[4/4] Launching Antigravity with AGY-BYOM hook...' -ForegroundColor Cyan
if (Test-Path -LiteralPath $launchHook) {
  Start-Process -FilePath $launchHook
} else {
  Write-Host "      Hook not found at $launchHook — trying agy-byom restart-antigravity --yes" -ForegroundColor Yellow
  agy-byom restart-antigravity --yes
}

Start-Sleep -Seconds 6
Write-Host ''
Write-Host 'Running quick agy-byom check (verify catalog request + ai-hub probe):' -ForegroundColor Cyan
agy-byom status --json
Write-Host ''
Write-Host 'Done! Open Antigravity dropdown to select your models (and gpt-6-luna / gpt-5.6-luna if ChatGPT is synced).' -ForegroundColor Green
