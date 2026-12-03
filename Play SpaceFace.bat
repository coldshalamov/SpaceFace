@echo off
setlocal
pushd "%~dp0"
title Play SpaceFace
echo.
echo ============================================
echo   SpaceFace - Player launcher (lean build)
echo ============================================
echo.
echo Rebuilds the player bundle only when the source tree changed,
echo then launches the game with no dev tools - the smoothest setup
echo measured on this machine (ruling R27: smooth play before load time).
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

rem 2026-12-01: serve the proven working source through the player shell.
rem The stale build\web bundle can stall on the opening-scene handover.
node scripts\launch-player.mjs --web-root=.
set EXIT_CODE=%errorlevel%

echo.
if %EXIT_CODE% neq 0 (
    echo Player launcher stopped with an error.
    pause
    popd
    exit /b %EXIT_CODE%
)

popd
