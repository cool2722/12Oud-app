@echo off
set "ROOT=%~dp0"
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like ('*' + $env:ROOT + 'app*server.js*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo 12Oud stopped.
timeout /t 3 >nul
