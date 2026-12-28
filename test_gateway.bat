@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [CM AI Agent] ERROR: Node.js 20+ not found in PATH.
  pause
  exit /b 1
)

node "scripts\check-gateway.mjs"
echo.
pause
