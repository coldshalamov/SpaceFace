# fh2-perf-binary-vitals: Cold fields, spawn info and acks ride the event ring; the shadow-diff scan and JSON body are deleted

- **Player gets:** The reply tail (3.1 ms of the 17.8 ms step, 4.1 ms in Adventure) falls to about 0.5 ms, a large share of the 1.63 MB per tick of garbage goes away, and a JSON.parse leaves the frame thread. Replaces sim-46 and reply-coalesce, which only cached the object graph.
- **Design call:** Call 2 made real. Numeric vitals (hullMax, shieldMax, cap, capMax, fuel, fuelMax, heat, heatMax, radius, mass, ttl, boostMax, team, alive/collides/sleeping flags) become columns in the render-table row (widen RENDER_ROW_STRIDE from 24; hull, shield, throttle, boost are already there). Cold non-numeric fields (machine visuals, ecology, nemesis, cm effect, scan labels, aiFsm) are pushed by their owner to the event ring on change; spawn info and acks go to the ring. Delete entityVitalsOf data walk, collectEntityVitals, vitalShadow, scheduledVitals, aux diffs on non-detail steps and the JSON tickDone body for those fields. tickDone becomes a small fixed header. Coalescing becomes newest row wins. Keep sim-46 step 4 (aux only on detail steps) and the lane.reply.* row bench. Old path deleted in the same job.
- **Split (2026-12-09):** this job is the final piece of a split of the original 150-minute job. Earlier piece: fh2-perf-binary-vitals-columns (numeric vitals columns). This piece owns the 0.5 ms sum gate. The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Route cold fields (machine visuals, ecology, nemesis, cm effect, scan labels, aiFsm), aux and domain updates, spawn info and acks through the event ring from their owners, on change.
2. Delete vitalShadow, scheduledVitals, aux diffs on non-detail steps and the remaining JSON tickDone body fields; tickDone becomes a small fixed header.
3. Run the swarm6 bench: lane.reply.* sum at most 0.5 ms.
- **Files:** src/core/simEventRing.js, src/runtime/laneSimulationService.js, src/core/wholeSimBrowserWorker.js, src/sim/runtime/simSabEnvelope.js, src/core/simLaneMain.js, test/lane-reply-binary-vitals.test.mjs. **Lane:** sim
- **Deletes:** entityVitalsOf, collectEntityVitals, vitalShadow, scheduledVitals, JSON vitals body.
- **Budget:** 85 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-05, fh2-engine-render-sim-garbage, fh2-engine-render-worker-single-publish, fh2-perf-binary-vitals-columns
- **Wave:** 1 (performance stage 2, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm6 --profile (through game-lock)`
- Before number (source): Sum of lane.reply.* rows (vitals, aux, domains, events, spawnInfo) and allocation per tick, once.
- Target: Reply rows sum at most 0.5 ms (from 3.08 mean); allocation per tick lower; commit check:sim-budget --lower.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 85 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
