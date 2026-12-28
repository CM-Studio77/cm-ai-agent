@echo off
REM Author/Credit: Keshav Raj - Creative Mind Studios
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [CM AI Agent] ERROR: Node.js 20+ not found in PATH.
  pause
  exit /b 1
)
for /f %%V in ('node -p "Number(process.versions.node.split('.')[0])"') do set "NODE_MAJOR=%%V"
if not defined NODE_MAJOR set "NODE_MAJOR=0"
if %NODE_MAJOR% LSS 20 (
  echo [CM AI Agent] ERROR: Node.js 20+ is required. Found major version %NODE_MAJOR%.
  pause
  exit /b 1
)

node "scripts\check-gateway.mjs"
echo.
pause
