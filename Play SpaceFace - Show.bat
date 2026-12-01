@echo off
setlocal
pushd "%~dp0"
title Play SpaceFace (show build 873a4e4)
rem The frozen, verified show build (freeze 2026-12-01 16:28: clean export of 873a4e4f71, deploy-web verify + player smoke passed).
node scripts\launch-player.mjs --web-root=build\show-873a4e4
popd
