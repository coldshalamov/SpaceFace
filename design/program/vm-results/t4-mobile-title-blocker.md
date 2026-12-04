# T4 native mobile title-route blocker

Date: 2026-12-04
Source SHA: `949fe20a95ae736812484973143ae65737e736be` (built served release)
Route: production `build/web` server, explicit `?tryAnyway=1`, one game lock, one landscape attempt
Browser mode: native Windows Chromium `C:\devin\chrome\chrome-win64\chrome.exe`, headless Playwright/CDP touch emulation, mobile Android Pixel 8 UA, 844x390 CSS viewport, device scale factor 2, touch enabled
Raw evidence copied here: `design/program/vm-results/evidence/mobile-title-949fe/`; originals remain under `.devshots/mobile-live/t4-mobile-title-949fe` and `.devshots/vm-lanes/t4-mobile-title-949fe.log`

## Verdict

The title now appears correctly in landscape and its first three verbs are visible/thumb-sized. The genuine blocker is after tapping New Game: the probe waited 30 s for `.sf-ng-footer` and no New Game screen appeared. No touch-deck, powers, pause, rotation, or Continue measurement was reached.

Do not infer flight mode from the final HUD-like image. The DOM says `gameMode=menu`, `topScreen=null`, and `mobileFlight=0`.

## Exact browser GPU/backend

A standalone WebGL probe in the same browser/emulation mode (not a game boot) reports:

- renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- vendor: `Google Inc. (NVIDIA)`
- version: `WebGL 2.0 (OpenGL ES 3.0 Chromium)`

The production game route itself exposed no `window.SF` and no first accepted renderer receipt, so there is no per-game accepted-renderer receipt in this evidence packet.

## Failure fields from report.json

- stage: `new-game`
- gameMode: `menu`
- debugMode: `null` (production bundle)
- topScreen: `null`
- viewport: `[844,390]`
- mainMenu: not visible, `ariaHidden=true`, `inert=true`, zero bounds
- New Game state: one matching button exists but is not visible, `inert=true`, zero bounds, not actionable; point hit is `CANVAS#gl-canvas`
- HUD: visible geometry 844x390 but `ariaHidden=true`, `inert=true`
- mobileFlight: `0`
- touch deck: hidden, zero bounds
- portrait gate: hidden/inactive
- boot overlay: opacity `0`
- refusal: `null`
- startup: `null` in production

Failure image: `design/program/vm-results/evidence/mobile-title-949fe/99-failure.png`; title image: `design/program/vm-results/evidence/mobile-title-949fe/01-title.png`.

## Route owner boundary

The owner boundary is the title New Game action → screen-manager handoff, not the mobile touch deck or flight input. The tap occurs in `scripts/probe-mobile-flight.mjs` at stage `new-game`; the expected screen/footer is owned by `src/ui/screens/newGame.js`; the action/handoff that should push it is owned by `src/ui/screens/mainMenu.js` and `src/ui/screenManager.js`. At capture time the main menu has been inerted, yet the screen manager reports no top screen and `gameMode` is still `menu`.

This packet does not prove whether the handoff was swallowed, immediately closed, or never completed; production has no debug handle and the archived probe captured no browser console/dialog events.
