@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Please RIGHT-CLICK this file and choose "Run as administrator".
  pause
  exit /b
)
schtasks /End /TN "12Oud Server" >nul 2>&1
schtasks /Delete /TN "12Oud Server" /F
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*app?server.js*' -and $_.CommandLine -like '*12Oud*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
netsh advfirewall firewall delete rule name="12Oud" >nul 2>&1
echo Auto-start removed.
pause
