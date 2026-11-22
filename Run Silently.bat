@echo off
rem Used by Auto-Start: no window, restarts itself if it stops. Log is overwritten each start.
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
:loop
"%NODE%" --no-warnings "%ROOT%app\server.js" > "%ROOT%data\server.log" 2>&1
ping -n 11 127.0.0.1 >nul
goto loop
