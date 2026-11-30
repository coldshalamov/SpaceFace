# LOAD-TIME-1 — build the ship stock alongside the arena cook, not after it

Seat: Devin SWE-2.1 Max (devin3). Files: src/render/renderer.js (small Edit-tool hunks only), src/render/partsLibrary.js
(same rule), src/render/startupPacing.js, and tests. Not: packageCpuDetach.js, bloom.js, vendor/ (memory lane).

## Why
POPIN-4 (0d04a12ec9) made every Swarm round start with its ship models already built: no pop-in, even on a loaded
machine. The price: launch → control rose from 37.7 s (`.devshots/perf/check-backend-20261129-203441`) to 57–65 s
(`check-backend-20261129-212802`, `-222334`, `popin4-loaded-final`). The opening cook ledger (report.json →
analysis.bodies.reserve.cookLedgers / openingSteps) shows the arena cook steps (live.openingComposition ~7–10 s,
live.upgradeQueueIdle ~9–10 s, …) run first and `live.foundryFlightReserve` (~9–10 s, 63 rows, 34 ships) starts only
at t≈18–20 s into the cook. The two are independent work on the same upgrade/compile lanes; run them together.
Doc 23's guard for this work: time to control may not grow more than 10 %. Owner goal (doc 24 F2.2): loading ≤ 10 s
to control eventually.

## Do
1. Measure first: list each opening cook step with start/end on the round-6 seam and the ordinary door route
   (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6
   --max-min=3 --out=<dir>`; the reserve/cook ledger lines are in its summary).
2. Start `_buildRunFlightReserve`'s stock preparation as soon as the run's wave plan is known (it does not depend on
   the arena cook's results), so it overlaps the arena cook behind the same veil; the veil still lifts only when BOTH
   are complete (POPIN-4's invariant stays: 0 late ships, 0 stand-ins). Keep fixed priorities (owner rule: nothing
   reacts to frame time). Check where the two compete for the same lane and order them so the opening picture's
   own bodies are never starved.
3. Remove any wait that only exists because the steps used to be sequential.

## Check (all required)
- `npm run check:backend` (takes the game lock itself — do NOT wrap it) passes, with `bodies late` ≤ 2, `standIns` ≤ 1.
- `times.playToControl.liveS` on the round-6 seam back to ≤ 41 s (≤ +10 % of 37.7) on a quiet machine; report the
  door route and Again too (POPIN-4 measured Again 7.8–8.7 s: must not get worse).
- `npm run check:sim` prints 4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc.
- Focused tests incl. test/popin-4-flight-stock-invariants.test.mjs and test/opening-cook-ledger.test.mjs.
Receipt: the step timeline before/after, playToControl / againToControl before/after, gate summary.

## First attempt (2026-11-30 ~00:40, neon2): ran out of AI credits after ~40 min
Baseline it measured: round-6 seam `.devshots/perf/load-time-1-before-r6` playToControl 54.24 s, againToControl
8.24 s, 0 late, 0 stand-ins (door-route baseline did not finish). Its unfinished edits to openingGpuAdmission.js and
openingSubmissionPlan.js are saved as `.devshots/fleet/crash-2026-11-29/LOAD-TIME-1.partial.patch` (untested; read,
don't trust).

## Also required (added 2026-11-30 02:20)
`node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` must pass all 18 checks (it does on
4cec48b59b) — New Game and Continue go through the same opening code you are changing, and the Swarm gate never runs
them. Ship counts in check:backend vary 29–53 per run; compare like with like and report ships.
