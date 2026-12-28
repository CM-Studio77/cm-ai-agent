@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ================================================================
echo  CM AI Agent v4.0.0
echo  Built by CM Studio ^| CM-Studio77
echo ================================================================

if not exist ".env" (
  echo [CM AI Agent] Creating .env from .env.example...
  copy /Y ".env.example" ".env" >nul
  echo [CM AI Agent] Add a provider key in the dashboard or .env.
)

where node >nul 2>nul
if errorlevel 1 (
  echo [CM AI Agent] ERROR: Node.js 20+ not found in PATH.
  echo Install from https://nodejs.org/ and re-run start.bat.
  pause
  exit /b 1
)

if not exist "data" mkdir "data"
if not exist "logs" mkdir "logs"

for /f "usebackq tokens=1,2 delims=|" %%A in (`node -e "import('./src/env.mjs').then(({loadEnv})=>{const {env}=loadEnv(); console.log((env.GATEWAY_HOST||'127.0.0.1')+'|'+(env.GATEWAY_PORT||'8000'));})"`) do (
  set "GW_HOST=%%A"
  set "GW_PORT=%%B"
)
if "%GW_HOST%"=="" set "GW_HOST=127.0.0.1"
if "%GW_PORT%"=="" set "GW_PORT=8000"
set "HUB_URL=http://%GW_HOST%:%GW_PORT%"

curl.exe -fsS "%HUB_URL%/health" >nul 2>nul
if not errorlevel 1 (
  echo [CM AI Agent] Gateway is already running at %HUB_URL%.
  start "" "%HUB_URL%"
  node "scripts\check-gateway.mjs"
  exit /b 0
)

echo [CM AI Agent] Starting the local gateway at %HUB_URL%...
echo Dashboard opens automatically. Keep this window open, or press Ctrl+C to stop.
start "" /b cmd /c "timeout /t 2 /nobreak ^>nul ^&^& start "" "%HUB_URL%""
node "src\server.mjs"
