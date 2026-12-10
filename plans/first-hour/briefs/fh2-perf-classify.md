# fh2-perf-classify: Activity classes update on spawn, retire and type change instead of being rebuilt every tick

- **Player gets:** About 0.5 ms off every Swarm tick and 1.4 ms in Adventure, and an 8 ms spike source in heavy builds disappears.
- **Design call:** ensureActivityClassified (activityRuntime.js:2596, called from tacticalAI.js:838) rebuilds tier lists when membership changes. Update one entity class and the tier lists on spawn, retirement and type change, keeping ascending-id order in each list. The feed is the combat-roster events sim-29b follows. The per-tick call becomes a version compare. May reorder tier lists and move a replay: judged plays the same.
- **Build:**
1. Add per-entity classify on the three events.
2. Replace the per-tick rebuild with a version compare.
3. Test through the live spawn and retire path.
- **Files:** src/world/activityRuntime.js, src/systems/tacticalAI.js, src/core/coreSystem.js, test/activity-classify-incremental.test.mjs. **Lane:** sim
- **Deletes:** The per-tick rebuild path.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-29b
- **Wave:** 2 (performance stage 2, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): tacticalAI.classify row (0.52 ms local, 1.46 ms reference Adventure) and its max, once.
- Target: Row at most 0.1 ms, max under 1 ms.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
