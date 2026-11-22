@echo off
rem Used by the advanced auto-start. No window; restarts itself if it stops.
cd /d "%~dp0..\.."
set "ROOT=%CD%\"
set "NODE=%ROOT%runtime\node\node.exe"
if not exist "%NODE%" exit /b 1
:loop
"%NODE%" --no-warnings "%ROOT%app\server.js" > "%ROOT%data\server.log" 2>&1
ping -n 11 127.0.0.1 >nul
goto loop
