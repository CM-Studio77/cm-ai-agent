@echo off
REM Author/Credit: Keshav Raj - Creative Mind Studios
setlocal
if not exist "%~dp0cm-ai.bat" (
  echo [CM AI Agent] cm-ai.bat is missing. Run this from the project folder.
  exit /b 1
)
call "%~dp0cm-ai.bat" stop
exit /b %ERRORLEVEL%
