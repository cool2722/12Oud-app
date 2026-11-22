@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Please RIGHT-CLICK this file and choose "Run as administrator".
  pause
  exit /b
)
schtasks /End /TN "12Oud Server" >nul 2>&1
schtasks /Delete /TN "12Oud Server" /F
netsh advfirewall firewall delete rule name="12Oud" >nul 2>&1
echo Removed. (Run "Stop 12Oud.bat" to stop the running app.)
pause
