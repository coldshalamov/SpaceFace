# GATE-PIN-1 — the reference capture measures the same fight every time (doc 23 R2)

Seat: Devin SWE-2.1 Max (devin3). Files: scripts/probe-owner-baseline.mjs, scripts/check-backend.mjs,
design/overhaul/backend-budgets.json, test/check-backend.test.mjs, and (only if needed) a small debug hook the probe
already uses. Not: game source under src/ beyond a debug-only hook guarded the way existing probe hooks are.

## Why
`npm run check:backend` scores one round-6 Swarm capture against budgets. The fight is not the same fight twice: ships
seen per run ranged 29–53 on 2026-11-29/30 (the pilot bot's kills vary), and every cost line scales with it (callback
p50 11.4 ms at 29 ships vs 19.1 at 51; worker p99 26 → 38). So the gate passes or fails on luck, and no one can tell
whether a change helped. Doc 23 R2: "Pin the reference scene … ship count … in the summary; ladder repeated twice must
agree within 10 %."

## Do
1. Find the sources of run-to-run variance in the capture (bot input timing vs sim time, the seam's seed, wall-clock
   driven pilot decisions, stop time on wall clock vs sim time, arena choice, wave composition, kill rate).
2. Pin them: same seed and arena; the pilot's decisions keyed to sim time (or a recorded input tape replayed by sim
   tick); a fixed sim-time window for scoring (e.g. sim seconds 10–130 of round 6), so the number of hostiles alive
   over the window is the same run to run (target: ships seen within ±10 % across three runs).
3. Have check:backend report ships-in-window beside every line and refuse to score a capture whose ship count is
   outside the pinned band (exit 2, like "machine busy").
4. Run the pinned capture three times on a quiet machine (nothing else running; the summary's otherLoadFraction
   < 0.1), show the spread per line, and re-set the budgets from those runs (looser of the three + a tolerance that a
   re-run passes). Commit the budgets with the capture dirs named inside.

## Check
- Three pinned runs agree: ships within ±10 %, cbP50 within ±10 %, fps within ±5 %.
- `node --test test/check-backend.test.mjs` passes (add cases for the ship-band refusal).
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` still 18/18 (you should not touch the
  game, but prove it).
