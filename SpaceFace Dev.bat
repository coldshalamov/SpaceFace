@echo off
cd /d "%~dp0"
title SpaceFace Dev
node scripts\launch.mjs --build=dev --shell=desktop
if errorlevel 1 pause
