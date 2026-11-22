@echo off
title Install Git
echo.
echo   Installing Git. Please wait, this can take a few minutes.
echo   If Windows asks "Do you want to allow this app to make changes", click Yes.
echo.
where git >nul 2>&1
if %errorlevel%==0 goto already
where winget >nul 2>&1
if %errorlevel% neq 0 goto manual
winget install --id Git.Git -e --source winget --silent --accept-package-agreements --accept-source-agreements
if %errorlevel%==0 goto ok
:manual
echo.
echo   Could not install it automatically. Opening the Git download page for you.
echo   Download the installer, run it and keep clicking Next until it finishes.
start "" https://git-scm.com/download/win
goto done
:already
echo   Git is already installed. Nothing to do.
goto done
:ok
echo.
echo   Git is installed.
echo   IMPORTANT: close this window and any open Command Prompt, then open a NEW Command Prompt.
:done
echo.
pause