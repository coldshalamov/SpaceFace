# ENG-ONE-STEP-1 — one fixed step: one body in the stepper, one entry in the lane service

Seat: DeepSeek (OpenCode). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: two second systems around the 60 Hz step make every later sim change twice as hard and let the headless path drift from the shipped one.
(1) `src/core/authoritativeSimStep.js` carries the whole system loop twice: the unmeasured body (`:88-105`, taken when `!measure && !countSystems`) and the
measured body (`:108-150`) are the same sequence (core.preStep, input.update, publishBoundary, drainStep, the queue loop, drainStepDeferred, lifetimeSweep) with
timing wrappers. (2) `src/runtime/laneSimulationService.js:3305-3326` (`advanceSimulationTurn`) has three step entries: `host.liveStep.advance` (only built when the init carries
`combatDrawTransport`, `:2812-2827`, and it just wraps `runtime.step`), a bare `host.runtime.step` plus `commitFlightActions` when there is no live step, and
`sim.step` for the non-production profile. Two of them are paths the shipped worker never takes, so tests and fixtures exercise a different step than the player runs.
Design call: ONE entry. In production the lane service always builds the live step (its `publish` is a no-op returning true when there is no `onFlightCommit`), so
`advanceSimulationTurn` has exactly one production call, `host.liveStep.advance`; the `commitFlightActions` call lives in the live step's `onCommit` (already does, `:2822`).
The stepper's two bodies collapse to one loop where the per-system timing is one `measure ? now() : 0` pair around each call (the cost is two predictable branches
per system, noise next to a 100-system step). The non-production `sim.step` stays only if a test fixture profile truly needs it; otherwise delete it and say which
tests moved.

Number: `authoritativeSimStep.js` loop bodies 2 -> 1; step entries in `advanceSimulationTurn` 3 -> 1; `npm run -s check:sim` digest unchanged; Adventure sim step p50 from
`node scripts/bench-sim-fight.mjs --scene=adventure --profile` before -> after (no regression beyond noise; a loss over 3% means keep the unmeasured fast loop as an
inlined early path of the SAME function, not a copy).

Budget: 120 minutes.

## Build
1. `authoritativeSimStep.js`: one loop. Keep `perf`/`profiler`/`tier1` behaviour identical for the measured case (`recordTiming` names unchanged: `core.preStep`, the input name, `core.publishInputCommand`, `core.tickDrains`, each system name, `core.lifetimeSweep`).
2. `laneSimulationService.js`: build `host.liveStep` for every production init (drop the `typeof onFlightCommit === 'function' && msg.combatDrawTransport` gate; keep the spawn listener and `physicsSystem`/`inputSystem` wiring behind their own optional checks). Delete the `else host.runtime.step` arm. Fix the `weaponVfxProjectiles: host.liveStep ? undefined : collect…` sites (`:2888`, `:3449`) so they keep today's behaviour per transport, not per step entry: name the condition they truly mean (combat-draw transport present) and use it.
3. Decide `sim.step` (non-production) by `git grep -n "profile: 'legacy47a'\|profile === 'production'" -- src test`; wire it through the same live step if the legacy profile can use it, otherwise leave exactly one clearly named branch with a one-line reason.
4. Rewrite tests that pinned the old shapes with the new rule in their message; delete tests that only pinned the double body. Never loosen a determinism assertion.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests for touched files; find with git grep -ln "liveFlightStep\|authoritativeSimStep\|createAuthoritativeRuntime" -- test>` (at most 8 per call, several calls).
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- npm run -s check:sim` exit 0, digest equal to HEAD with only your edits.
- `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/one-step` unchanged. No game boots.

## Do not touch
`src/core/wholeSimBrowserWorker.js`, `src/core/clock.js`, `src/core/timeEffects.js`, `src/core/simCoreFlags.js`, `src/core/physics.js`, `src/systems/input.js`, `src/systems/telekinesis.js`, `src/render/**`, `src/ui/**`. Files you may edit: `src/core/authoritativeSimStep.js`, `src/runtime/laneSimulationService.js`, `src/runtime/liveFlightStep.js`, `src/runtime/createAuthoritativeRuntime.js`, and tests.

## Worker note
DeepSeek runs on an account with high concurrency. If the packet splits into independent pieces with disjoint files, the worker may use parallel subagents for the pieces, then integrate, test and commit. Never run tree-wide git reset/restore/stash/clean or git merge; stage exact paths and commit by path.
