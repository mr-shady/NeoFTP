@echo off
cd /d "%~dp0"
if exist "release\NeoFTP-0.3.0-Windows-Portable.exe" (
  start "" "release\NeoFTP-0.3.0-Windows-Portable.exe"
  exit /b 0
)
if not exist "dist\electron\main.cjs" (
  echo Building NeoFTP desktop app...
  call npm run build:desktop
)
start "" npx electron .
