@echo off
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
powershell -NoProfile -ExecutionPolicy Bypass -Command "$q=[char]34; $s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\12Oud.lnk'); $s.TargetPath=$env:NODE; $s.Arguments='--no-warnings '+$q+$env:ROOT+'app\server.js'+$q+' --open'; $s.WorkingDirectory=$env:ROOT; $s.IconLocation=$env:ROOT+'app\public\12oud.ico'; $s.WindowStyle=7; $s.Description='12Oud Qatar Management System'; $s.Save()"
echo.
echo Done! A "12Oud" icon is now on your Desktop. Double-click it to start the app.
pause
