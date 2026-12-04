# SWEEP-SWARM-1 — Swarm, start to Again: five rounds, the boss, death and restart, all working
Seat: deepseek. URGENT. It starts after SWARM-BLANK-FIX-1 finishes. Read its receipt (`.devshots/codex/SWARM-BLANK-FIX-1.RECEIPT.md`) first. If Swarm still opens on an empty world, that is your first fix. Your PORT is 41803. LANE = SWEEP-SWARM-1.

## Your route
1. The title, then Swarm, then its setup or difficulty screen.
2. Round 1: fly, shoot, use the Line and the powers.
3. Clear rounds 1 to 5. The player bots (`src/testing/bots/pilotBot.js`) or the dev hooks may speed this up.
4. The shop or upgrade screen between rounds.
5. The round-5 boss.
6. Die, then Run Over, then Again: round 1 starts clean.
7. Quit to the title.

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
