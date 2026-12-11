# fh2-engine-sim-55a: One target-lookup module over the core grid, first two callers moved

- **Player gets:** Nothing new on screen; beams and blast effects find the same targets through the one core grid, with no per-tick copy of every ship.
- **Feel / skill / environment:** Feel: unchanged hits, a lighter tick. Skill: unchanged. Environment: unchanged.
- **Design call:**
  - TARGET.md section 1: "`combatTable.js` (copy-in SoA) is deleted once the transform table exists: its columns are the table." After jobs 52, 53a and 53b ships, rocks, pickups and bullets are core rows with family columns and a radius query. This job writes the one query module and moves the two readers whose logic is the module itself; job 55b moves the rest; job 56b deletes the file.
  - `src/core/coreQuery.js` (new, about 60 lines, no state): `queryEntities(state, x, z, radius, out, flagMask)` replaces `queryCombatTableEntities` (same signature, same flagMask bits, now `CORE_FLAGS` with the same four names SHIP, PROJECTILE, PLAYER, WRECK so a call site changes an import and nothing else), `queryRadiusIds(...)` replaces `queryCombatTableRadius`, `rowDistance(state, id, x, z)` replaces `combatTableRowDistance`. Results are resolved through `state.entities.get`, exactly as today. Order rule: quote job 52's order contract (rows enter in ascending entity id, stable counting sort, queries return ids merged by id); this job does not restate or change it.
  - New test-kit helper `test/helpers/primeCoreRows.js` (in Files): `primeCoreRows(state)` registers core rows for a fixture's entities; it replaces `packCombatTable(state)` in test priming.
  - At job start run `git grep -n "combatTable" -- src` and paste the importer list in the commit message; that list, not this brief's memory of it, is the work for 55a and 55b together.
  - Replays: result sets and order identical (same flags, same distance test, ascending id); exact.
- **Build:**
1. Write coreQuery.js and primeCoreRows.js; port the flags.
2. Move src/combat/physicalEffects.js and src/systems/combat.js to it.
3. Test (test/core-query.test.mjs, new): a 300-entity fixture gives identical sets, order and flag filtering against `queryCombatTableEntities` run at HEAD, for 1,000 random queries.
- **Files:** src/core/coreQuery.js (new), test/helpers/primeCoreRows.js (new), src/combat/physicalEffects.js, src/systems/combat.js, test/core-query.test.mjs (new). **Lane:** sim
- **Deletes:** the combatTable imports in physicalEffects.js and combat.js.
- **Done means on:** Always; the only target lookup for these callers.
- **Check:** node --test test/core-query.test.mjs via own-tree; npm run -s check:sim exact; node scripts/engine/behaviour-lock.mjs check (private folder).
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-53b, fh2-engine-sim-47
- **Wave:** 3

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** One target-lookup module over csrGrid, not a Rust grid; also absorbs the old 53b.
- **Depends on (current):** fh2-engine-sim-a1-land-pr1365-grid

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): Target-scan rows in --profile, once.
- Target: Per-system scans removed; rows lower.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 60 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Changed approach

12-10 Manager P (terra, 10 min, candidate removed): the shared grid is src/core/spatialQuery.js (not family-column rows); its radius query tests current poses and returns ascending ids, while packCombatTable snapshots positions and returns lane order, so a drop-in swap changed hit order on a two-entity probe. DESIGN CALL (port rule: plays the same, not bit-for-bit): ascending id order is the new rule, the lane-order dependence is deleted, tests that pin lane order are rewritten with that rule in their message, current-pose membership replaces the snapshot, and the moved replays are noted for the lead to re-record. Move ONE caller family first (beams and physicalEffects), keep the combat table for its other consumers, and open the follow-up job for those consumers by id in fh2-jobs.json. The game-graph wave-1 size check failed only under own-tree text reads; regenerate with scripts/gen-game-graph-waves.mjs.
