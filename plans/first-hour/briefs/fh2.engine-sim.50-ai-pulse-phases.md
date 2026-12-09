# fh2-engine-sim-50: Enemy thinking is spread across the six-tick cycle instead of landing as one pulse

- **Player gets:** A packed room of enemies reacts continuously instead of every sixth tick all at once; the fight has no beat of stall and enemy reaction times stay the same on average.
- **Feel / skill / environment:** Feel: steady frames with a crowd of forty. Skill: enemy tells are learnable because a row thinks on its own fixed slot, not on a global heartbeat. Environment: every Swarm round and the Adventure patrols.
- **Design call:**
  - Evidence: `tacticalAI` max 147.2 ms against a 15.2 mean at production swarm6 (d-bench-hitch-0.json); the nested max rows are `tacticalAI.think` 129.6, `tacticalAI.apply` 128.9, `tacticalAI.stack.sensorBatch` 118.1, `tacticalAI.stack.decisionsAndManeuvers` 121.9, `tacticalAI.classify` 91.8, `tacticalAI.squads` 85.2 and `tacticalAI.pack` 84.0, against means of 2-6 ms: every sub-row spikes together, which is a pulse, not one slow function. Source of the pulse, at HEAD (src/ai/stack.js:251-300): the commander (`commanderDue`), the director and Enemy Mind all gate on `tick - last >= pacedPeriodTicks` (period 6), so they fire on the same tick; sensors (`sensorBatch`) run for every member on that tick; and `assignAutoSquadRecipes` / `stepSquadFrames` / `stepFodderCohorts` (tacticalAI.js:910-912) walk all squads each tick.
  - Jobs 23 (per-row think slots on the table clock) and 28 and 28b (delete the stack; `src/ai/core/brain.js` is the one AI) own which rows think when. This job owns the cycle-wide owners that job 23 does not slice. It must be built on the post-28b files: if `src/ai/stack.js` is already deleted, apply every rule to its `brain.js` equivalents; never plan against the old stack.
  - Design: a slot table over the six-tick cycle, all keyed on `tick % period`, no wall time:
    1. **Phased owners.** Commander on slot 0, director on slot 2, Enemy Mind on slot 4. Each runs once per cycle, exactly as often as today, on a different tick.
    2. **Sensors follow the think slot.** A row perceives only on its own think slot (the slot job 23 assigns at admission), so `sensorBatch` touches about rows/6 per tick. A row that must react off-slot (damage interrupt, a threat inside 40 units) perceives that tick, as job 23's interrupt does.
    3. **Squad frames by squad slot.** Each squad's recipe assignment and frame step runs on `squad.slot = squadIndex % 6`, not every tick for all squads.
    4. **Think carry cap.** `AI_THINKS_PER_TICK = 12`: if more than 12 rows are due in a tick (a wave admitted into one slot), the first 12 by row order think, and the rest carry to the next tick ahead of that tick's own due rows. Slot assignment at admission is round-robin from a running counter so a 12-hull wave lands in 2 per slot.
  - Counted in rows, never milliseconds. Replay-moving (reaction phase moves); judged "plays the same" under job 15's gate: deterministic run-to-run, no crash, event and population digests close. Record into `--dir=.devshots/lock/fh2-engine-sim-50`.
  - Gate: at `--scene=swarm12` and at `--crowd=40` (job 22b), max `tacticalAI` and `tacticalAI.stack.sensorBatch` (or `tacticalAI.sensors` after the rename), HEAD against after.
  - `src/systems/tacticalAI.js` carries another agent's uncommitted hunks: commit only your own.
- **Build:**
1. Phase table (commander 0, director 2, Mind 4) and the squad slot.
2. Sensor gating on the row's think slot with the off-slot interrupt.
3. Think carry cap and round-robin slot assignment at admission; exported `AI_THINKS_PER_TICK`, diag counters `thinkedThisTick` and `perceivedThisTick`, and this job adds its own two rows to the `maxPerTick` section of budget.json that job 51 created.
4. Test (test/ai-pulse-phases.test.mjs, new): over a 12-tick run no tick runs more than one of commander, director and Mind; each runs exactly twice; 40 rows perceive at most 8 per tick and each exactly once per cycle; 24 rows admitted on one tick think at most 12 per tick and all think within 2 ticks; an interrupted row perceives the same tick; one line fails if `AI_THINKS_PER_TICK` or a counter is removed.
- **Files:** src/ai/core/brain.js, src/ai/director.js, src/ai/enemyMind/observation.js, src/ai/squadFrame.js, src/systems/tacticalAI.js, design/program/engine/budget.json, test/ai-pulse-phases.test.mjs (new). **Lane:** sim
- **Deletes:** the shared six-tick heartbeat gate and the all-squads-every-tick walk.
- **Done means on:** Always; the only AI cadence.
- **Check:** node --test test/ai-pulse-phases.test.mjs plus the ai-core tests through own-tree with your files; node scripts/engine/behaviour-lock.mjs check into the private folder; the one number as above.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-23, fh2-engine-sim-28b, fh2-engine-sim-22b, fh2-engine-sim-51
- **Wave:** 3
