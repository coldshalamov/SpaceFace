# fh2-perf-body-passes-in-out: Physics pre-step work is one in pass and readback, give and publish are one out pass

- **Player gets:** The two pre-step loops and the readback, structural-give and publish visits stop touching each body as an object, taking most of the physics slice saving.
- **Design call:** Move _captureExpectedKinematics and _refreshSleepPolicy into a body.in pass over the columns and the readback, _applyStructuralGive and publish into a body.out pass. Give candidates by a typed test. One raw write of dirty rows only, through the existing rapierBatchIO. The sleep verdict _sleepingRecordSkipsCpu is unchanged. This job is one piece of fh2-perf-body-passes, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-body-passes.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Move the two pre-step loops to the in pass.
2. Move readback, _applyStructuralGive and publish to the out pass with a typed give test.
3. Write dirty rows once through rapierBatchIO.
4. Tests: bit-identical 200 bodies; one world.step per tick on the production host.
- **Files:** src/core/sg02DynamicBodyOwner.js, src/core/physicsBodyTable.js, src/core/rapierBatchIO.js, test/rapier-batch-io.test.mjs, test/physics-body-passes.test.mjs. **Lane:** sim
- **Deletes:** The per-body object loops for pre-step, readback, give and publish.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-perf-body-passes-roster
- **Wave:** 1 (performance stage 2, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock) --out=.devshots/sim-bench/body-passes-in-out.json`
- Before number (source): physics.authority + physics.pre - physics.impacts.fanout (the roster-piece reading), once before.
- Target: The row falls past noise (best of 3) and allocation per tick is lower; replay-exact. The 2.3 ms gate belongs to the last piece.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 90 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
