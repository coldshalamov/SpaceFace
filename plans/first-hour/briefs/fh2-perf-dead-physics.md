# fh2-perf-dead-physics: The dead collision-only Rapier backend and unreachable custom branches are deleted

- **Player gets:** Nothing visible; one physics world is guaranteed and the body-passes rewrite does not carry a dead branch.
- **Design call:** physicsBackend defaults to rapier-dynamic (defaultSettings.js:62); the legacy branch at physics.js:2774-2808 runs only when the setting is rapier. Delete that path, rapierCollisionWorld.js and the custom circle-solver branch the 47-A goldens do not need. Keep a scenario value mapping only if a fixture still uses it, with the fixture rewritten.
- **Build:**
1. Delete the branches and file.
2. Rewrite any fixture using the old value.
3. Test pins exactly one Rapier world.step per tick.
- **Files:** src/core/physics.js, src/core/rapierCollisionWorld.js, src/core/defaultSettings.js, src/contracts/simScenarioSchema.js, test/physics-single-world-step.test.mjs. **Lane:** sim
- **Deletes:** rapierCollisionWorld.js and its branch in physics.js.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-perf-body-passes
- **Wave:** 2 (performance stage 2, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check; node --test test/physics-single-world-step.test.mjs`
- Before number (source): physics.js line count at HEAD.
- Target: Replay-exact; line count falls; one world step proven.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 70 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
