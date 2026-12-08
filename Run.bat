@echo off
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
echo [AI Shorts Studio] Launching Electron app...
node scripts\launch.js
if errorlevel 1 (
  echo.
  echo [ERROR] Launch failed. Press any key to close.
  pause >nul
)
