@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Please RIGHT-CLICK this file and choose "Run as administrator".
  pause
  exit /b
)
cd /d "%~dp0"
echo Setting up 12Oud to start automatically when Windows starts...
schtasks /Create /TN "12Oud Server" /TR "\"%~dp0Run Silently.bat\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F
echo Allowing the app through Windows Firewall (home/work networks)...
netsh advfirewall firewall delete rule name="12Oud" >nul 2>&1
netsh advfirewall firewall add rule name="12Oud" dir=in action=allow protocol=TCP localport=8080 profile=private,domain
echo Stopping this PC from sleeping while plugged in...
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
schtasks /Run /TN "12Oud Server"
echo.
echo Done. 12Oud now starts by itself whenever this PC starts, even before anyone logs in.
echo Open it any time at http://localhost:8080
pause
