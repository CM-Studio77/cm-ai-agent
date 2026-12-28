@echo off
REM Author/Credit: Keshav Raj - Creative Mind Studios
setlocal
set "PACKAGED_SCRIPT=%~dp0resources\app.asar.unpacked\scripts\cm-ai.mjs"
if exist "%PACKAGED_SCRIPT%" goto packaged

:source
where node >nul 2>nul
if errorlevel 1 (
  echo [CM AI Agent] Node.js 20+ is required. Run install.ps1 first.
  exit /b 1
)
node "%~dp0scripts\cm-ai.mjs" %*
exit /b %ERRORLEVEL%

:packaged
if not defined CM_AI_HOME set "CM_AI_HOME=%APPDATA%\CM AI Agent"
where node >nul 2>nul
if errorlevel 1 goto electron_runtime
node "%PACKAGED_SCRIPT%" %*
exit /b %ERRORLEVEL%

:electron_runtime
if not exist "%~dp0CM AI Agent.exe" (
  echo [CM AI Agent] Packaged Node runtime was not found.
  exit /b 1
)
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0CM AI Agent.exe" "%PACKAGED_SCRIPT%" %*
exit /b %ERRORLEVEL%
