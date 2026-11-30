# POPIN-4 — a round never starts before its ship models exist, however busy the machine is

Seat: Neon (Gemini) or Devin. Files: src/render/renderer.js (small Edit-tool hunks only — the BIND-2 worker edits other
regions), src/render/partsLibrary.js (same rule), src/runtime/foundryVisualReservePlan.js, src/render/startupPacing.js,
src/ui/crucibleLaunch.js, scripts/probe-owner-baseline.mjs (only to record the reserve build outcome), and tests.
Not: src/render/packageCpuDetach.js, bloom.js, vendor/ (MEMORY-2 owns them).

## Why
Owner: "things don't load in time on the screen and appear out of nowhere." In Swarm every hull is drawn from a
prepared "flight stock" (renderer.js `_prepareFlightStockReserve`, partsLibrary.js `takeFoundryFlightBoundary`). When a
ship spawns before its stock row is staged it falls back to a slow direct authored build (`*_DirectAuthoredAdmission_*`)
and is invisible or late for 4–100 s.
Evidence (`npm run check:backend` captures in .devshots/perf/check-backend-2026112*/report.json →
analysis.bodies.lateWho[].lateAt.reserve): on a quiet machine the round-6 stock is 67/74 staged when ships arrive and
3 bodies are late; on a busier machine (other load 0.2–0.4) it is 4/74, 14/74 or 17/74 and 8–18 bodies are late,
several never drawn. In every late case the reserve record says `startedPhase: "wave_intro"` — the stock for the round
was being built in flight, during the intro countdown, not behind the loading veil.
`_buildRunFlightReserve` (renderer.js) is meant to build the opening wave's stock behind the loading shell (both the
first-launch cook and the keep-GPU recook call it); it returns early unless `state.mode === 'loading'` and the Swarm
ruleset is set, and it stops at `openingGateBudgetMs(40000)` or when the mode leaves 'loading'. Between rounds the
deferred path (`_foundryDeferredReserve`, phases cleanup/draft/refit/wave_intro/active) builds the next round's stock.

## Do
1. Record the outcome: make the opening cook's `live.foundryFlightReserve` step (recordOpeningCookStep) and the
   deferred reserve's start/finish phase + staged/target visible in the capture report, so a run shows which path
   built the stock and whether it finished.
2. Find why the reference capture's opening (the round-6 launch seam, `crucibleLaunch.requestCrucibleRun` — the probe
   starts there) ends up building in `wave_intro`: skipped (mode/ruleset/recook), cut by the 40 s budget, or cut by
   the veil lifting first. Check the ordinary door → "Launch round 1" route and Again the same way.
3. Fix the invariant structurally: the opening wave's stock is complete before the veil lifts on every route (the veil
   already holds the sim, `flightVeilHoldsSim`; a longer load on a slow machine is acceptable, a ship appearing late
   is not); between rounds, the next round's stock starts building as soon as the next wave's plan is known and is
   complete before that wave can spawn — if it cannot be, the stock build gets priority over ambient work in the frame
   task budget. Nothing may react to frame time (owner rule: no runtime adaptation); fixed priorities and slices only.
4. Keep time-to-control honest: report launch → control before/after (capture summary `times.playToControl`).

## Check (all required)
- `npm run check:backend` (takes the game lock itself — do NOT wrap it; exit 2 = machine busy → rerun) passes, with
  `bodies late` ≤ 3 and `standIns` ≤ 1 — and stays there in a run with other load ≥ 0.2 (start a CPU-heavy background
  job, e.g. `node -e "for(;;){}"` ×2, for one run and kill it by PID afterwards; report both).
- Open 3 PNGs from each capture's frames/ and look: every ship wears its real hull.
- `npm run check:sim` prints 4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc.
- Focused tests for every file you change.
Receipt: the cause per route, the fix, late/standIns/playToControl before and after, quiet and loaded.

## Restart after the host crash (2026-11-29 ~20:00)
A first attempt was killed by a host crash before it changed any file. Start fresh. Host safety: at most three agents
run at once now; one game at a time through the lock; kill by PID only.
