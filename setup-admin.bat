@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install Node.js 18 LTS or newer from https://nodejs.org/
  pause
  exit /b 1
)
node setup-admin.js
pause
