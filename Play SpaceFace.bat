@echo off
cd /d "%~dp0"
title Play SpaceFace
node scripts\launch.mjs --build=player --shell=desktop
if errorlevel 1 pause
