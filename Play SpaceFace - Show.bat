@echo off
setlocal
pushd "%~dp0"
title Play SpaceFace (tonight)
rem 2026-12-01: the frozen bundle build\show-873a4e4 stalls at 97% ("Taking the
rem controls") on an authored-asset admission, so the player never reaches the
rem world. The working source tree passes the full player-route check in the
rem same Electron shell (10/10: menu, Swarm round 1, ship, world, controls).
rem Serve the working source directly instead of the stale bundle.
node scripts\launch-player.mjs --web-root=.
popd
