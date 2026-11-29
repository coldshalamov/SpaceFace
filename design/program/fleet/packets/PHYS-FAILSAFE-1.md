# PHYS-FAILSAFE-1 — one failed physics body must never end the run

Seat: Devin SWE-2.1 (implementation). Commit when green (stage exact paths / only your own hunks,
never `git add -A`; merge never rebase). RECEIPT.md with RAW output of every check. Do not boot the game.

## The defect (Opus review, 2026-11-28)
Every live tick syncs with `requireDynamicMints: true` (src/core/physics.js ~99). If creating ANY live
dynamic body's native (Rapier) body throws, the sync returns false (src/core/sg02DynamicBodyOwner.js
~1469) and the ENTIRE world step is skipped (physics.js ~1080). On the default worker route
src/runtime/liveFlightStep.js ~100 then throws and ~82 makes the fault permanent;
src/runtime/laneSimulationService.js ~3317-3322 blocks saves and kills the sim lane; the main lane does
the same at src/core/simulationRunner.js ~508. The 4-attempt retry ladder at sg02DynamicBodyOwner.js
~3632 never gets a second chance because the first refusal is already fatal. For the player this is a
frozen world for the rest of the session — the worst possible demo failure.

## Build
A failed required body is quarantined, not fatal: mark that body failed, step the world without it,
let the existing retry ladder re-attempt it on later ticks, and if it still fails after the ladder,
remove the entity cleanly (despawn with a diagnostic row in the freeze/runtime log) — the world keeps
stepping and saves keep working. Keep the fail-closed behaviour ONLY for faults that corrupt shared
state (say which in a code comment). Make the lane's permanent-fault latch distinguish "one body
failed" from "the runtime is broken".

## Verify
- Extend test/runtime-native-commit.test.mjs (it already injects a createCollider throw): assert the
  world keeps stepping, other bodies keep moving, saves are not blocked, the retry ladder re-attempts,
  and after the ladder the entity is removed with a diagnostic.
- Run the tests that import the files you change and `npm run check:sim` (must not move: the failure
  path is not on the recorded flight).
