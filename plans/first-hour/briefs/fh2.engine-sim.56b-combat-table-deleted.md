# fh2-engine-sim-56b: The per-tick combat copy table is deleted

- **Player gets:** Nothing visible; one fewer copy of every ship, bolt and wreck is rewritten each tick, and one fewer thing can drift out of step with the real roster.
- **Feel / skill / environment:** Feel: unchanged. Skill: unchanged. Environment: unchanged.
- **Design call:**
  - Owner rule: prefer one system to two. `src/core/combatTable.js` (210 lines) still has importers: jobs 55a and 55b move the query readers; `packCombatTable` in coreSystem.js (the step prelude `core.preStep` row) and `src/ui/gameGraphModules.js:188` (the module list entry `"../core/combatTable.js"`, a screens-lane file: remove that one line) remain.
  - Delete: `packCombatTable` and its call in `coreSystem.preStep`, `state.combatTable` and any `ensureCombatTable`, `COMBAT_TABLE_LANES` and the lane-version bookkeeping in entityQuery.js that existed only for it, `COMBAT_TABLE_SCHEMA`, the file, the `scripts/engine/inventory.mjs` entries, and the gameGraphModules.js line. Any save field that persisted the table (grep `combatTable` in src/save and src/core) is dropped with a migration entry that ignores the old key (saves must keep loading).
  - Tests that pinned the table's shape (test/combat-table-route.test.mjs, test/combat-table-query-scratch.test.mjs, test/leftover-table-scans.test.mjs where it pins the table) are deleted or rewritten to pin `coreQuery`; the reason goes in the commit message. A new test line in test/leftover-table-scans.test.mjs: `git grep combatTable -- src` returns only the migration line.
  - Replay-exact: the table was a read cache.
- **Build:**
1. Remove the pack call, the table state and the module-list line; delete the file and the lane-version helpers it alone used.
2. Add the save-key ignore.
3. `git grep combatTable` returns only the migration line (pinned by a test); `node scripts/engine/inventory.mjs` shows zero importers.
- **Files:** src/core/combatTable.js, src/core/coreSystem.js, src/core/entityQuery.js, src/ui/gameGraphModules.js, src/save/saveSystem.js (migration line only, if a save field exists), scripts/engine/inventory.mjs, test/combat-table-route.test.mjs, test/combat-table-query-scratch.test.mjs, test/leftover-table-scans.test.mjs. **Lane:** sim
- **Deletes:** src/core/combatTable.js and everything listed above.
- **Done means on:** Always; the table no longer exists.
- **Check:** node --test on the touched tests via own-tree; npm run -s check:sim exact; node --check on every touched file; bench `--scene=swarm12 --profile` row `core.preStep` HEAD against after (advisory).
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-55b, fh2-engine-sim-56a
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6d in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the scan or lookup row this job removes.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
