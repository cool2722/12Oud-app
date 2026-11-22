@echo off
rem ADVANCED: starts 12Oud when Windows boots, even before anyone signs in (for an always-on PC).
rem Most people do NOT need this - use "Phone & Setup" > "Start 12Oud automatically" instead.
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Please RIGHT-CLICK this file and choose "Run as administrator".
  pause
  exit /b
)
cd /d "%~dp0..\.."
set "ROOT=%CD%\"
if not exist "%ROOT%runtime\node\node.exe" (
  echo Please run "START HERE.bat" once first.
  pause
  exit /b
)
schtasks /Create /TN "12Oud Server" /TR "\"%~dp0Run silently.bat\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F
netsh advfirewall firewall delete rule name="12Oud" >nul 2>&1
netsh advfirewall firewall add rule name="12Oud" dir=in action=allow program="%ROOT%runtime\node\node.exe" enable=yes profile=any
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
schtasks /Run /TN "12Oud Server"
echo.
echo Done. 12Oud now starts by itself whenever this PC starts.
pause
