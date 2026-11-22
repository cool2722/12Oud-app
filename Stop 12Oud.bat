@echo off
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*app?server.js*' -and $_.CommandLine -like '*12Oud*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo 12Oud stopped.
pause
