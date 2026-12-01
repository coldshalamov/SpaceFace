# HUD-HITCH-1 — the HUD's resize observer stops causing long frames

Seat: DeepSeek. Mostly lock-free. Commit as you go, by exact paths.

## Evidence
SWARM-15-LOOK-1 run 1 (report finding 5): `hudAvoidRects` ResizeObserverCallback caused 7 long frames in Swarm combat
(worst 91.8 ms). Hitch file: `.devshots/director/marathon/swarm-15-look/run1-rounds1-5/hitch-2026-12-01T10-06-40-733Z.json`.
Code: `src/ui/hudAvoidRects.js` and its callers.

## Do
1. Read the hitch file and the code. Name the forced layout (a read of layout after a write, or a measure of many
   elements inside the observer callback).
2. Fix it the way a shipped game's UI does: observer callbacks only mark rects dirty; ONE rAF reads every dirty rect
   (batched reads), the next writes; cache rects between changes; observe only elements whose size can actually change.
   The avoid rects must stay exactly as correct as now (toasts and callouts still avoid the HUD panels).
3. A focused test (jsdom or a fake observer) proving: N size changes in a frame cause one batched read pass, not N.
4. **One short lock turn**: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs
   --capture=swarm --rounds=2 --max-min=4 --out=.devshots/director/marathon/hud-hitch-1/swarm`. Required: no long frame
   attributed to the resize observer; open two frames and confirm the toasts still avoid the HUD.

## Checks
`npm run check:src-syntax`, your test, `node scripts/ui-bench.mjs` shots of the flight HUD if your change touches layout.
Receipt: `.devshots/director/marathon/HUD-HITCH-1.RECEIPT.md`.

## Rules
Shared checkout; never stash/reset/amend/rebase. Edit only the files this needs. The lead runs playable and pushes.
Never write the word "demo".
