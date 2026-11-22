@echo off
title 12Oud Qatar - Management System (keep this window open)
cd /d "%~dp0"
set "ROOT=%~dp0"
set "NODE="
for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE set "NODE=%%i"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%LocalAppData%\Programs\nodejs\node.exe" set "NODE=%LocalAppData%\Programs\nodejs\node.exe"
if not defined NODE (
  echo Node.js was not found on this PC.
  echo Please install the LTS version from https://nodejs.org and then try again.
  pause
  exit /b 1
)
"%NODE%" --no-warnings "%ROOT%app\server.js" --open
echo.
echo The app has stopped. Press any key to close this window.
pause >nul
