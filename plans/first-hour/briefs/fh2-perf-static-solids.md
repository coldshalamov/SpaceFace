# fh2-perf-static-solids: Room solids are one static collider batch and bounds table outside state.entities

- **Player gets:** Up to 1-1.5 ms of the 4.8 ms everything-else slice and fewer render-table rows; the tick stops walking 301 inert room walls.
- **Design call:** In Swarm 301 of 407 mean entities are inert room solids typed station (survivalArena.js ~2575, 2644). First read the sim-10 entity-walk counter after sim-29/29b/32 land: build only if walks over stations persist. Create the solids once per room as one registered static collider batch and one bounds table outside state.entities; give the 51 readers of entityIndex.stations one query; delete the entity-path creation in the same job.
- **Split (2026-12-09):** this job is the final piece of a split of the original 120-minute job. Earlier piece: fh2-perf-static-solids-query (the query and reader move). The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Create the solids once per room as one registered static collider batch and one bounds table outside state.entities.
2. Point the query at it and delete the entity-path creation of room solids.
- **Files:** src/systems/survivalArena.js, src/core/sg02DynamicBodyOwner.js, src/core/renderTable.js, src/core/entityQuery.js, test/static-solids-query.test.mjs. **Lane:** sim
- **Deletes:** Entity shells for room solids.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-29b, fh2-engine-sim-32, fh2-engine-sim-10, fh2-perf-classify
- **Wave:** 3 (performance stage 6, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): entsMean 407 and entity-list walks per tick, once.
- Target: entsMean about 110; the other-systems rows sum falls at least 1 ms or the job reverts.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
