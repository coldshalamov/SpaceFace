# fh2-perf-body-passes: Physics bodies go through one raw Rapier boundary: rapierBatchIO merged into rapierBodyIO, accessor path deleted

- **Player gets:** The physics slice of the tick falls by about 2 ms, and the crowd of tumbling bodies stops generating wasm wrapper garbage. Replaces sim-40 and sim-41, which swapped accessors worth about 0.3 ms alone.
- **Design call:** Rapier stays the only integrator. rapierBodyIO becomes the one raw boundary (merge rapierBatchIO into it, delete the class-accessor path). In sg02DynamicBodyOwner.js replace the five per-body object visits (syncDynamic roster, the two pre-step loops including _captureExpectedKinematics and _refreshSleepPolicy, readback plus _applyStructuralGive, publish) with body.roster, body.in and body.out passes over physicsBodyTable columns (handle, slot, pred Float32 x13, per-step scratch). Iterate dynamicRecords in insertion order, never row order, because that order decides Rapier solver order and replay exactness. Give candidates by a typed test. One raw write of dirty rows only. The sleep verdict _sleepingRecordSkipsCpu is unchanged. Replay-exact. Keep the 200-body bit-identical test and a one-world-step-per-tick test on the production host.
- **Split (2026-12-09):** this job is the final piece of a split of the original 150-minute job. Earlier pieces: fh2-perf-body-passes-roster (roster pass) and fh2-perf-body-passes-in-out (in and out passes). This piece owns the 2.3 ms gate. The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Route every remaining body read and write through the raw batch.
2. Merge rapierBatchIO into rapierBodyIO and delete the class-accessor path.
3. Run the swarm12 bench: the physics row must reach at most 2.3 ms; tests: bit-identical 200 bodies, one world.step per tick.
- **Files:** src/core/rapierBodyIO.js, src/core/rapierBatchIO.js, src/core/physics.js, src/core/sg02DynamicBodyOwner.js, test/rapier-batch-io.test.mjs, test/physics-body-passes.test.mjs. **Lane:** sim
- **Deletes:** Per-body object loops in sg02DynamicBodyOwner.js and the class-accessor path in rapierBodyIO.js.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-39, fh2-perf-bench-rows, fh2-perf-body-passes-in-out
- **Wave:** 1 (performance stage 2, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock) --out=.devshots/sim-bench/body-passes.json`
- Before number (source): physics.authority + physics.pre - physics.impacts.fanout, 4.26 ms on this machine swarm12 (reference VM physics 4.5 ms mean); run once before.
- Target: At most 2.3 ms on the same rows, lower physics max and allocation per tick; check:sim and behaviour-lock unchanged.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 70 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
