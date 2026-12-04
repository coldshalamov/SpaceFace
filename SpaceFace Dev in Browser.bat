@echo off
cd /d "%~dp0"
title SpaceFace Dev in Browser
node scripts\launch.mjs --build=dev --shell=browser
if errorlevel 1 pause
