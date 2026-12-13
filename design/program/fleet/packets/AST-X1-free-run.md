# AST-X1-free-run · BUILD: the world keeps its own time; the screen stops dragging it

Budget: 120 minutes
Changes: src/core/clock.js, src/core/presentationRunner.js, src/core/wholeSimBrowserWorker.js, src/sim/runtime/simSabEnvelope.js, src/core/renderTable.js, src/render/snapshotFence.js, and focused tests
Number: Adventure world speed from 71% of real time toward 100% on a slow display frame; worker never waits on the main thread inside a tick

## Who is asking and why

You are GPT-6.3 Astra, the owner's engine partner, working beside a Claude director. The owner's words: "maybe there's systems
that are too tightly synchronized and it causes hitching... a lever that was implemented wrong." It was. Read root AGENTS.md
(shared checkout, machine safety, commit by path, never revert others' files) and design/overhaul/01_THE_GAME.md once.

## What the director established (verify, then build)

- Since 12-12 (d64d31a261b "Pace worker flight from the displayed frame", 3054a202189) the world advances only on display
  demand. src/core/clock.js DisplayClock.advance clamps a callback's elapsed to 50 ms, leads at most 3 ticks, and never repays
  missed time. src/core/wholeSimBrowserWorker.js:1096-1109: "A display-driven worker spends only the ticks requested by this
  display generation" — with `frameDemand` set the worker steps min(3, target - stepCount) and otherwise parks
  (scheduleFrameDemand -> renderTableWriter.waitForDemand). The free-running branch (fixedClock.takeSteps, catch-up cap 4) still
  exists below it. So a slow presented frame slows the world, and a dropped frame is world time thrown away.
- The SAB envelope makes the worker block on the main thread twice: it parks on Atomics.wait for the next directive cell
  (simSabEnvelope.js:490) and sabEnvelopePostReply spins on Atomics.wait while the reply ring is full because main has not consumed
  (simSabEnvelope.js:403-416, up to ENV_REPLY_STALL_MS). A main thread busy drawing stalls the simulation.
- Live worker step p50 16.36 ms vs the same Adventure scene headless p50 10.95 ms (report .devshots/play-route/director-batch-s-aapgz/report.json
  authoritativeWorker vs adv.json). Part of that gap may be waits counted inside the step.
- Pace-assist (612420197f0, 0d9a24593fb) feeds effectiveTimeScale (wholeSimBrowserWorker.js:1454 refreshLocalClockScale) and can
  slow the world in crowds by design.

## Build (design call made by the director)

1. The worker owns time. It runs the fixed 60 Hz step on its own deadline (the existing FixedStepClock/nextFixedStepDeadline path)
   with a bounded catch-up (at most 4 ticks, then shed, counted), whether or not the display asked. Display demand stops gating
   steps; input commands still apply at the tick they target (keep inputCommandSnapshot's target-tick contract and the instant
   telekinesis edge rule). Determinism and every replay golden must hold: which steps run and their order do not change.
2. Presentation reads, it never pulls. The main thread renders the newest completed pose pair and interpolates between the last
   two ticks by wall time (one display clock, presentation only). DisplayClock keeps only that job, or is deleted if the render
   table already carries what interpolation needs.
3. The worker never blocks on main inside a tick. Poses are latest-wins through the existing pose table / render table (a slow
   main skips stale poses). Gameplay facts and events (tickDone facts, kill claims) stay reliable and FIFO: they queue in a bounded
   journal and are drained when main next reads; never drop or overwrite a fact. If the journal ever fills, that is an error
   path counted and reported, not a wait inside the step.
4. Explain the live-vs-headless gap in your receipt with one measured number per cause (time spent waiting inside the step versus
   simulating), from existing timing instruments; no new probe system.
5. Delete what this replaces: the display-demand stepping branch, the waitForDemand parking, and any directive round trip used only
   to request ticks. Keep pace-assist as the only deliberate slow-down; one clock.

## Rules

- Checks: focused node --test through `node scripts/test-kit/own-tree.mjs --own=<your files> -- ...`; sim through
  `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- npm run -s check:sim:quick` and
  `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/x1` (same wrapping). No game boots: the director boots once.
- src/core/clock.js carries an earlier agent's uncommitted edits: `bash scripts/fleet/own-commit.sh begin src/core/clock.js`
  before editing, and commit those files with own-commit. Everything else: commit by exact path with tag [fh2:x-free-run] and the
  line `Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>`.
- Do not touch src/render/renderer.js, src/render/pipelineReadiness.js or src/render/residencyManager.js (another job owns them).

**Files:** src/core/clock.js, src/core/presentationRunner.js, src/core/wholeSimBrowserWorker.js, src/sim/runtime/simSabEnvelope.js, src/core/renderTable.js, src/render/snapshotFence.js
