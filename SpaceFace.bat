@echo off
REM SpaceFace.bat now runs the lean player build (same as "Play SpaceFace.bat").
REM The zero-build dev path with every dev tool moved to "SpaceFace Dev.bat".
REM Nothing else changed: same port, same saves, same game.
setlocal
pushd "%~dp0"
title SpaceFace
echo.
echo ============================================
echo   SpaceFace - Launching the player build...
echo ============================================
echo.
echo Lean build (no dev tools). For the dev build with every tool,
echo use "SpaceFace Dev.bat".
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo ERROR: Node.js is not installed or not in your PATH.
    echo.
    echo Please install Node.js from https://nodejs.org/
    echo Then run this file again.
    echo.
    pause
    popd
    exit /b 1
)

node scripts\launch-player.mjs
set EXIT_CODE=%errorlevel%

echo.
if %EXIT_CODE% neq 0 (
    echo SpaceFace launcher stopped with an error.
    pause
    popd
    exit /b %EXIT_CODE%
)

popd
