# Author/Credit: Keshav Raj — Creative Mind Studios
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location -LiteralPath $Root
$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js 20+ is required. Run install.ps1 first.' }
$NodeVersion = (& $Node.Source --version).Trim()
$NodeMajor = 0
if ($NodeVersion -match '^v?(\d+)') { $NodeMajor = [int]$Matches[1] }
if ($NodeMajor -lt 20) { throw "Found $NodeVersion; Node.js 20+ is required." }

if (-not (Test-Path -LiteralPath '.env')) {
  Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
New-Item -ItemType Directory -Force -Path 'data', 'logs' | Out-Null

$Port = 8000
$PortLine = Select-String -LiteralPath '.env' -Pattern '^\s*GATEWAY_PORT\s*=\s*(\d+)\s*$' | Select-Object -First 1
if ($PortLine -and $PortLine.Matches[0].Groups[1].Success) {
  $Port = [int]$PortLine.Matches[0].Groups[1].Value
}
try {
  $response = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 -UseBasicParsing
  if ($response.StatusCode -eq 200) {
    Write-Host "CM AI Agent is already running at http://127.0.0.1:$Port"
    exit 0
  }
} catch { }

$stdout = Join-Path $Root 'logs\gateway.stdout.log'
$stderr = Join-Path $Root 'logs\gateway.stderr.log'
$Process = Start-Process -FilePath $Node.Source -ArgumentList @('src/server.mjs') -WorkingDirectory $Root -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr
Write-Host "Started CM AI Agent PID $($Process.Id)."
Write-Host "Dashboard : http://127.0.0.1:$Port"
Write-Host "Base URL  : http://127.0.0.1:$Port/v1"
Write-Host 'Use .\stop.bat to stop it. Logs are under .\logs\.'
