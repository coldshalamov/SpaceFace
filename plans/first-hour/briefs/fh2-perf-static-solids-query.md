# fh2-perf-static-solids-query: Every reader of entityIndex.stations goes through one static-solids query

- **Player gets:** No visible change. The 51 readers of entityIndex.stations stop depending on where the room walls live, so the next piece can move them out of state.entities.
- **Design call:** Read the sim-10 entity-walk counter after sim-29/29b/32 land: build only if walks over stations persist (stop with two lines if they are gone). Add one query in entityQuery.js and move every reader of entityIndex.stations onto it while it still reads the entity path. The reader files are the ones `git grep entityIndex.stations` names; list them in the report. This job is one piece of fh2-perf-static-solids, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-static-solids.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Read the counter; stop with two lines if walks are gone.
2. Add the query over the current entity path.
3. Move the readers onto it.
- **Files:** src/core/entityQuery.js, src/core/coreSystem.js, src/systems/survivalArena.js, test/static-solids-query.test.mjs. **Lane:** sim
- **Deletes:** Direct entityIndex.stations reads outside the query.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-29b, fh2-engine-sim-32, fh2-engine-sim-10, fh2-perf-classify
- **Wave:** 3 (performance stage 6, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): entity-list walks per tick over stations (sim-10 counter), once before.
- Target: Counter: direct entityIndex.stations reads outside the query are 0 (git grep); no mean regression; replay-exact.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

- 12-11 sim manager: current budget.json records entityWalksPerTick = 0 for swarm6, swarm12 and adventure; the brief says stop when walks are gone. Direct station-index consumers still exist, so this counter alone does not establish their migration.
