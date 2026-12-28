# Author/Credit: Keshav Raj — Creative Mind Studios
[CmdletBinding()]
param(
  [switch]$GatewayOnly
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $Root

$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) {
  Write-Host '[CM AI Agent] Node.js 20+ is required.' -ForegroundColor Red
  Write-Host 'Install it with: winget install --id OpenJS.NodeJS.LTS --exact'
  Write-Host 'Then reopen PowerShell and run this installer again.'
  exit 1
}

$NodeVersion = (& $Node.Source --version).Trim()
$NodeMajor = 0
if ($NodeVersion -match '^v?(\d+)') { $NodeMajor = [int]$Matches[1] }
if ($NodeMajor -lt 20) {
  Write-Host "[CM AI Agent] Found $NodeVersion; Node.js 20 or later is required." -ForegroundColor Red
  Write-Host 'Upgrade with: winget upgrade --id OpenJS.NodeJS.LTS --exact'
  exit 1
}

$NpmPath = Join-Path (Split-Path -Parent $Node.Source) 'npm.cmd'
if (-not (Test-Path -LiteralPath $NpmPath)) {
  $Npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
  if ($Npm) { $NpmPath = $Npm.Source }
}
if (-not (Test-Path -LiteralPath $NpmPath)) {
  Write-Host '[CM AI Agent] npm.cmd was not found beside Node.js. Repair the Node.js LTS installation.' -ForegroundColor Red
  exit 1
}

if (-not (Test-Path -LiteralPath '.env')) {
  Copy-Item -LiteralPath '.env.example' -Destination '.env'
  Write-Host '[CM AI Agent] Created .env from .env.example; existing .env files are never overwritten.'
}
New-Item -ItemType Directory -Force -Path 'data', 'logs' | Out-Null

$NpmArgs = @('ci')
if ($GatewayOnly) { $NpmArgs += '--omit=dev' }
Write-Host "[CM AI Agent] Installing locked npm dependencies with Node $NodeVersion..."
& $NpmPath @NpmArgs
if ($LASTEXITCODE -ne 0) { throw "npm ci failed with exit code $LASTEXITCODE." }

Write-Host ''
Write-Host '[CM AI Agent] Setup complete.' -ForegroundColor Green
Write-Host 'Start gateway/dashboard : .\start.bat'
Write-Host 'Verify health/models    : .\test_gateway.bat'
Write-Host 'Stop gateway            : .\stop.bat'
Write-Host 'Default dashboard       : http://127.0.0.1:8000'
Write-Host 'Default OpenAI base URL : http://127.0.0.1:8000/v1'
Write-Host 'For source desktop builds, keep the default install (Electron dev dependencies included).'
