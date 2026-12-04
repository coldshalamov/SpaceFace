@echo off
cd /d "%~dp0"
title Play SpaceFace in Browser
node scripts\launch.mjs --build=player --shell=browser
if errorlevel 1 pause
