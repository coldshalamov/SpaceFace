# SWEEP-SCREENS-1 — every menu and screen: title, settings, controls, pause, summaries; at three sizes; keyboard and controller
Seat: deepseek. URGENT. Same reason as SWEEP-ADVENTURE-1. Your PORT is 41802. LANE = SWEEP-SCREENS-1. Do not play Adventure or Swarm deeply; other lanes cover those. Open their pause menus only.

## Your route
1. Every button on the title screen.
2. Settings: every tab, and every control changed and then restored.
3. Controls and keybinds.
4. The pause menu in flight in both modes: every button.
5. The Run Over and summary screens.
6. Title, settings, pause and the HUD at 1280×720, 1920×1080 and 2560×1440: nothing clipped, overlapping or off-screen. Use the UI bench: `node scripts/ui-bench.mjs --shot=<id>` and `--walk`, as `docs/UI_VISUAL_ITERATION.md` describes.
7. Keyboard-only and controller-only navigation (mock the Gamepad API): title → settings → back.

## How to run the game (this is functional testing, not speed measurement)
- Run the dev build from source on YOUR port: `node server.js <PORT>`. Drive it with headless Chromium using the repo's existing automation; read `scripts/probe-first-haul.mjs` to see how it launches and drives the game, and reuse its helpers. Run one game instance at a time. You may skip the game lock for these functional checks. Never put a window in front of the owner.
- At the end, prove the player build too: `node scripts/fleet/game-lock.mjs run -- node scripts/launch.mjs --build=player --shell=browser --port=<PORT+100>`, driven the same way.
- Fix the source. Never touch `build/show-873a4e4`.

## For every screen and step
- **Record:** page errors, console errors, and failed or 404 requests.
- **Screenshot:** `.devshots/sweep/<LANE>/NN-<screen>.png`.
- **Judging a 3D frame without vision:** it passes only if it is not mostly empty (check its pixel variance and its colour histogram against the show-time frames in `.devshots/codex/golden/2026-12-01/`), and the game moves on: time ticks, and the ship moves when you send input.
- **A screen passes when:**
  - it opens;
  - its controls respond to keyboard and mouse;
  - it closes back to where it came from;
  - none of the checks above shows an error.

## Fixing
- **For every failure:**
  - find the cause and fix it with the smallest change;
  - re-run `npm run check:sim`. Never re-record its golden unless the fix is meant to change the simulation, and if it is, say so;
  - commit within a minute, by exact paths: `git add -- <paths>`, then `git commit -m "<LANE>: <what the player gets>" -- <paths>`;
  - `git push origin HEAD:master`;
  - re-test that step.
- **Shared files:** other lanes fix at the same time. Before staging a file, check `git diff -- <file>`. If it holds hunks that are not yours, wait 2 minutes and check again; never commit someone else's half-done edit.
- **Never:** `git add -A`, stash, reset, rebase, clean, a tree-wide checkout, or killing any process except your own, by exact PID.
- **Receipt** `.devshots/codex/<LANE>.RECEIPT.md`, in plain words, every screen in route order: works / was broken, now fixed (commit) / still broken (the exact error).
- Never write the word "demo" anywhere.
