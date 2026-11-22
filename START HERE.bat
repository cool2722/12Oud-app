@echo off
title 12Oud - setup
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\setup.ps1"
if errorlevel 1 (
  echo.
  echo   Setup could not finish. Please take a photo of this window and send it to your helper.
  echo.
  pause
)
