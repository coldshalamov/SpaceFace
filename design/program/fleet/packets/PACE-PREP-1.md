# PACE-PREP-1 — make the adrenaline slow-down safe to switch on

Seat: DeepSeek V4.1 Flash (cursor). Precise fixes with tests. Commit each alone (stage only your own
hunks, never `git add -A`). RECEIPT.md with RAW output. Do not boot the game. Do NOT flip
ADAPTIVE_PACE_DEFAULT (src/core/gameState.js) — the director flips it after a frame check.

The pace assist (ADAPTIVE-PACE-1, 585dcb713b; review fix 38d4ba9442) eases the world to >= 0.88 speed in
heavy fights the player is engaged in. An Opus review found three things to fix first:

1. Rope tap/hold dead press. The Line's grammar (R17): tap = latch / throw, hold = reel. Today the RELEASE
   is timed on the wall clock while the HOLD threshold is timed on sim time, so a press can be neither a
   tap nor a hold: at 0.88 speed real presses of ~0.16-0.19 s; at 0.15 speed (bullet time, level-up
   slow-down) ~0.16-1.07 s; at full speed a one-tick sliver. Fix (smallest): in src/systems/input.js
   compute `holdElapsedS` from the same down-event timestamp `pressS` already uses (one clock for both
   edges), and record the classification/elapsed into the input command so replays reproduce it. Tests:
   at timeScale 1.0, 0.88 and 0.15, every press length is classified as exactly one of tap or hold, with
   the boundary at the same REAL duration.
2. Hysteresis on the engaged-hostile count (src/systems/combatPace.js): enter at >= 3 hostiles, exit only
   when < 2 have been near for >= 1.5 s (or similar), so the pace cannot pump in and out at the threshold.
   Test: a count oscillating 2/3/2/3 every 0.5 s produces one ramp, not several.
3. Both pace probes (grep scripts/ for adaptive pace / combatPace / "Adaptive combat pace") still set the
   deleted setting, so scripts/bench-sim-fight* reports `enabled: true` while the feature is off. Make
   them read/force ADAPTIVE_PACE_DEFAULT (or the accessibility preference) honestly.
Run test/time-effects.test.mjs, the combat-pace tests (grep test/ for combatPace), the rope/massline input
tests (grep test/ for massline-input-grammar, input-lifecycle), and `npm run check:sim`.
