# fh2-perf-binary-vitals-columns: Numeric vitals ride the render-table row and main reads them as columns

- **Player gets:** The vitals half of the reply tail stops being an object graph: no vitals JSON body, no per-entity vitals objects.
- **Design call:** Numeric vitals (hullMax, shieldMax, cap, capMax, fuel, fuelMax, heat, heatMax, radius, mass, ttl, boostMax, team, alive/collides/sleeping flags) become columns in the render-table row (widen RENDER_ROW_STRIDE from 24; hull, shield, throttle, boost are already there), written in the single publish; main-thread applyVitals reads the columns. Coalescing becomes newest row wins. This job is one piece of fh2-perf-binary-vitals, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-binary-vitals.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Add the columns and write them in the single publish.
2. Move main-thread applyVitals to read the columns; delete entityVitalsOf data walk, collectEntityVitals and the numeric part of the JSON tickDone body.
3. Test through the live producer: replay 600 ticks, every column equals the old vitals output.
- **Files:** src/core/renderTable.js, src/runtime/laneSimulationService.js, src/core/simLaneMain.js, src/core/wholeSimBrowserWorker.js, test/lane-reply-binary-vitals.test.mjs. **Lane:** sim
- **Deletes:** entityVitalsOf, collectEntityVitals and the numeric JSON vitals body.
- **Budget:** 85 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-05, fh2-engine-render-sim-garbage, fh2-engine-render-worker-single-publish
- **Wave:** 1 (performance stage 2, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm6 --profile (through game-lock)`
- Before number (source): lane.reply.* rows (vitals row and the sum, 3.08 ms mean) and allocation per tick, once before.
- Target: Vitals row falls past noise and allocation per tick is lower; commit check:sim-budget --lower. The 0.5 ms sum gate belongs to the last piece.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 85 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
