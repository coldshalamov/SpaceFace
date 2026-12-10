# fh2-engine-sim-55b: The remaining target lookups and their tests move onto the core query module

- **Player gets:** Nothing new on screen; AI fire, mining, weapons and fields find targets through the same core query.
- **Feel / skill / environment:** Feel: unchanged. Skill: unchanged. Environment: unchanged.
- **Design call:**
  - Mechanical edit: change the import and the call, nothing else. Use the importer list from job 55a's commit message (output of `git grep -n "combatTable" -- src` at that time) and rerun it at start. Expected: src/systems/aiFireIntent.js (reads `state.combatTable` near :506), src/systems/aiPorts.js, src/systems/mining.js (near :3371), src/systems/weapons.js (near :2809), src/systems/fields.js and src/core/fields/fieldStepAccelerator.js (near :978 and :1112).
  - Rewrite the priming in the ten tests: `packCombatTable(state)` becomes `primeCoreRows(state)` from test/helpers/primeCoreRows.js.
  - These files are busy (weapons.js and fields.js are shared with jobs 11-14, 34, 36, 47): commit only your hunks and let `git diff -- <path>` prove it. `packCombatTable` in coreSystem.js stays until job 56b.
- **Build:**
1. Move the six importers.
2. Rewrite the ten test primings.
3. `git grep -n combatTable -- src` shows only coreSystem.js, entityQuery.js, simLaneMain.js (until 56a), src/ui/gameGraphModules.js and combatTable.js.
- **Files:** src/systems/aiFireIntent.js, src/systems/aiPorts.js, src/systems/mining.js, src/systems/weapons.js, src/systems/fields.js, src/core/fields/fieldStepAccelerator.js, test/beam-armor-flat.test.mjs, test/incinerator-twin-beam.test.mjs, test/polish-beam-station-damage.test.mjs, test/pro-status-d5.test.mjs, test/pro-status-d6.test.mjs, test/telekinesis-system.test.mjs, test/w2c-beam-neutral-admission.test.mjs, test/leftover-table-scans.test.mjs, test/pq-204-advanced-perf.test.mjs, test/combat-table-query-scratch.test.mjs. **Lane:** sim
- **Deletes:** every import of combatTable.js outside coreSystem.js and the file's own tests.
- **Done means on:** Always; the only target lookup.
- **Check:** node --test on the ten rewritten tests via own-tree; npm run -s check:sim exact; node --check on touched files.
- **Budget:** 45 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-sim-55a
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6d in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the scan or lookup row this job removes.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
