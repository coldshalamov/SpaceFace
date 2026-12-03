@echo off
REM SpaceFace-Desktop.bat now runs the lean player build in the desktop window
REM (same as "Play SpaceFace.bat"). The Electron dev build with every dev tool
REM moved to "SpaceFace Dev.bat". Nothing else changed: same port, same saves.
setlocal
pushd "%~dp0"
title SpaceFace (Desktop, player)
echo.
echo ============================================
echo   SpaceFace - Desktop (player build)
echo ============================================
echo.
echo This runs the game in a real desktop window using the lean player
echo bundle (no browser tab, no dev tools). For the dev build with every
echo tool use "SpaceFace Dev.bat".
echo.

REM Check if node is available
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

REM Install package metadata if missing or stale. The Node launcher separately provisions
REM Electron's deferred runtime binary and reports the installer's real diagnostics and exit code.
set "NEED_INSTALL=0"
if not exist "node_modules\electron\package.json" set "NEED_INSTALL=1"
if exist "node_modules\electron\package.json" node -e "const project=require('./package.json');const installed=require('./node_modules/electron/package.json');process.exit(installed.version===project.devDependencies.electron?0:1)" >nul 2>nul
if errorlevel 1 set "NEED_INSTALL=1"
if "%NEED_INSTALL%"=="1" (
    echo Installing required packages - this may take a minute the first time...
    call npm install
    if errorlevel 1 (
        echo.
        echo ERROR: npm install failed.
        echo Please check the error above, then run this file again.
        echo.
        pause
        popd
        exit /b 1
    )
    echo.
)

echo Launching SpaceFace player (desktop)...
echo This launcher will not close an existing game or test process.
echo.

rem 2026-12-01: serve the proven working source through the player shell.
rem The stale bundle can stall on the opening-scene handover.
node scripts\launch-player.mjs --runtime=electron --web-root=.
set LAUNCH_EXIT=%errorlevel%
if %LAUNCH_EXIT% neq 0 (
    echo.
    echo ERROR: SpaceFace player failed to launch.
    echo.
    pause
    popd
    exit /b 1
)

echo.
echo Launcher handoff complete. SpaceFace will keep running if this window closes.
popd
