# Author/Credit: Keshav Raj — Creative Mind Studios
[CmdletBinding()]
param(
  [switch]$SyncOnly,
  [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cli = Join-Path $repoRoot 'cm-ai.bat'

Write-Host 'CM AI Agent — Keshav Raj — Creative Mind Studios' -ForegroundColor Cyan
if (-not (Test-Path -LiteralPath $cli)) {
  Write-Error 'cm-ai.bat is missing. Run this helper from a complete CM AI Agent checkout.'
  exit 1
}

Write-Host 'Syncing active CM AI Agent models first...' -ForegroundColor Cyan
& $cli sync
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Sync failed. No Antigravity restart was attempted. Run cm-ai doctor/verify and resolve the message above.' -ForegroundColor Yellow
  exit $LASTEXITCODE
}

if ($SyncOnly) {
  Write-Host 'Sync finished. Antigravity was not restarted.' -ForegroundColor Green
  exit 0
}

if (-not $Yes) {
  Write-Host 'Save your work before restarting Antigravity. The official AGY-BYOM command will request a graceful close.' -ForegroundColor Yellow
}
$restartArgs = @('restart-antigravity')
if ($Yes) { $restartArgs += '--yes' }
& $cli @restartArgs
$exitCode = $LASTEXITCODE
if ($exitCode -ne 0) {
  Write-Host 'Restart did not complete. No force-kill was attempted. Save your work, close Antigravity normally, reopen it, then run cm-ai verify.' -ForegroundColor Yellow
}
exit $exitCode
