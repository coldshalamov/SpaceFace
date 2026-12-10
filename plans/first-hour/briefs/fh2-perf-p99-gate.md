# fh2-perf-p99-gate: The step budget gates p99 and max step per scene, with a wave-arrival and mass-death segment

- **Player gets:** Nothing directly. The owner goal is p99 step, not mean; this makes it the gate.
- **Design call:** budget.json gets per-scene p99 and max step ceilings (swarm6, swarm12, adventure, god-load) at the recorded numbers, tightened per landed job. The bench adds a wave-arrival and mass-death segment so the burst jobs are exercised. Counters stay the hard gate (ms is noisy); p99 and max are advisory with a lead read per landed batch. Final goal rows: p99 at most 8 ms and max at most 33 ms at swarm12. Hard ceilings: swarm12 allocation at most 150 KB per tick and at most 6 GC pauses a minute, with the bench run under the shell semi-space flags (electron/main.cjs:514-526).
- **Build:**
1. Add p99 and max rows and the burst segment.
2. Record current ceilings.
3. Document the semi-space flags beside the row.
- **Files:** scripts/engine/budget-check.mjs, design/program/engine/budget.json, scripts/lib/bench-rows/p99.mjs, test/budget-check.test.mjs. **Lane:** sim
- **Deletes:** Nothing.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-10, fh2-perf-bench-rows
- **Wave:** 1 (performance stage 1, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); npm run -s check:sim-budget`
- Before number (source): swarm6 p99 46.24 ms, max 128.1 ms on the quiet reference VM (handoff).
- Target: Gate exists and passes at recorded ceilings; later jobs tighten it.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
