# fh2-perf-body-passes-roster: Physics body roster is a typed pass over physicsBodyTable columns, in insertion order

- **Player gets:** First third of the physics slice cut: the per-body roster visit in syncDynamic stops creating objects and wrapper garbage.
- **Design call:** Add the physicsBodyTable columns (handle, slot, pred Float32 x13, per-step scratch) and replace the syncDynamic roster object visits with a body.roster pass. Iterate dynamicRecords in insertion order, never row order, because that order decides Rapier solver order and replay exactness. This job is one piece of fh2-perf-body-passes, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-body-passes.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Add the columns to physicsBodyTable.js.
2. Write the roster pass in sg02DynamicBodyOwner.js and route syncDynamic through it; keep the order.
3. Test: the 200-body bit-identical test stays green.
- **Files:** src/core/sg02DynamicBodyOwner.js, src/core/physicsBodyTable.js, test/physics-body-passes.test.mjs. **Lane:** sim
- **Deletes:** The syncDynamic per-body object roster visit.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-39, fh2-perf-bench-rows
- **Wave:** 1 (performance stage 2, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock) --out=.devshots/sim-bench/body-passes-roster.json`
- Before number (source): physics.authority + physics.pre - physics.impacts.fanout (4.26 ms at swarm12), once before.
- Target: Counter: per-body object visits in the roster step are 0 (test); the row does not rise past noise; replay-exact and the 200-body test bit-identical. The 2.3 ms gate belongs to the last piece.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 60 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
