# NEON-XCHECK-V2 (architecture cross-check of the v2 rules; you are the lead's peer)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game: browser and Electron, a deterministic 60 Hz sim in a Web Worker, three.js WebGL2 on a vendored r184, DOM/CSS UI. Only two minds make the important architecture calls: the lead (Claude) and you (Gemini Neon).

Your first cross-check (`.devshots/codex/deep-review/design/neon-xcheck.md`) changed ten rules. The lead has written **v2**: `.devshots/codex/deep-review/design/INVARIANTS.md`. Section 9 lists every change and whose objection it answers; v1 is kept beside it as `INVARIANTS.v1.md`.

## Your job

Check the v2 delta only. Do not re-review rules v2 left as you proposed them. Answer these five questions, each with **AGREE**, **CHANGE** (give the exact replacement text) or **WRONG** (say what breaks, with file:line).

1. **I2, the clock.** The lead took your display-slaved model and added three things:
   - **One tick of lookahead.** `targetTick = floor(gameNow) + 1`, with D = max(1, 60 / refresh rate) fixed at boot.
   - **Integer microtick accumulation**, so `floor` never jitters on a tick boundary.
   - **A slow-worker guard.** Main stops advancing `gameNow` while `targetTick − publishedTick > K`, where K = ceil(frame interval in ticks) + 1. This exists because Swarm 20 steps at 23.2 ms today, and without the guard the backlog would replay as a fast-forward.

   Then:
   - Walk the 144 Hz, 60 Hz, 30 Hz and slow-worker cases frame by frame.
   - Is the bracketing pair published when presentation needs it?
   - Does the guard ever stall a healthy worker?
   - Is the lookahead tick deterministic, given that it consumes the latest input frame?
   - Is this what you meant in your section 1?
2. **The five rejections or adjustments of your points** (end of section 9):
   - hitstop scope, replaced by R10;
   - the hosting gate;
   - 4 ms gamepad polling;
   - the fixed 150 MB phone ceiling;
   - the 2D light grid, deferred behind a 16-slot uniform pool plus a splat map.

   Is any rejection wrong for the owner's bar? For the light pool specifically: is 16 importance-packed slots plus an HDR event-light splat map on decks enough for a 40-ship Swarm fight on an Intel 155U at the Balanced preset?
3. **The new rules I40–I45:** world coordinates, places (R26), law and grace, direction and pacing, economy and meta, first hour. Is each the right single owner and the right check? Is a needed one missing?
4. **Section 6, the port order.**
   - Walk it as a builder would. Does every job's "after" list make the game work at each landing?
   - Are two jobs that run at once ever editing the same file?
   - Is the first-hour (FH) / extension (EXT) split right?
5. **Anything in v2 that contradicts an owner ruling** in `design/overhaul/00_RULINGS.md`, or `01_THE_GAME.md` (including §6's "no rings").

## Rules

READ-ONLY: change no tracked file. Never `grep -r` from the repo root (use `git grep`). Never `git log -S`. No game boots, browsers or captures.

## Output

Write `.devshots/codex/deep-review/design/neon-xcheck-v2.md`: the five answers, then a ranked list of anything you would still block on. Keep it under 15 KB. Then write a short RECEIPT.md.

Changes: none (review only).
Number: a verdict on each of the five questions.
Budget: 45 minutes.
