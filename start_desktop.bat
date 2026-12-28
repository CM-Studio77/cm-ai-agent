@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20+ is required. Install it from https://nodejs.org/.
  pause
  exit /b 1
)
if not exist "node_modules\electron\package.json" (
  echo Desktop dependencies are missing.
  echo Run: npm.cmd install
  pause
  exit /b 1
)
npm.cmd run desktop
