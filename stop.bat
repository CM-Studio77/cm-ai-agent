@echo off
setlocal
cd /d "%~dp0"

if not exist "data\gateway.pid" (
  echo [custom-ai-hub] No running PID file found (data\gateway.pid).
  exit /b 0
)

set /p HUB_PID=<"data\gateway.pid"
if "%HUB_PID%"=="" (
  echo [custom-ai-hub] PID file is empty.
  del /Q "data\gateway.pid" >nul 2>nul
  exit /b 0
)

echo [custom-ai-hub] Stopping gateway PID %HUB_PID%...
taskkill /PID %HUB_PID% /T /F >nul 2>nul
if exist "data\gateway.pid" del /Q "data\gateway.pid" >nul 2>nul
echo [custom-ai-hub] Stopped.
