# fh2-engine-sim-56a: The render-table names in the sim lane say render table, not combat table

- **Player gets:** Nothing visible; the words in the worker stop lying about what is a render table and what was the combat copy.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
  - The 15 `combatTable*` names in src/core/simLaneMain.js (lines near 1159-1192) are the render-table reader and a different thing from the per-tick combat copy that job 56b deletes. Rename them to `renderTable*`; change nothing else. This is a bulk edit, so it goes to deepseek.
  - Check: `git grep -n -i "combatTable" -- src/core/simLaneMain.js` returns nothing after the rename; `node --check`; tests that name the old identifiers are updated by the same rename.
- **Build:**
1. Rename every `combatTable*` identifier in simLaneMain.js to `renderTable*`, including its exports and comments.
2. Update any test or script that references the old names (`git grep -n "combatTable" -- test scripts`, only the simLaneMain ones).
- **Files:** src/core/simLaneMain.js and any test that names its render-table identifiers. **Lane:** sim
- **Deletes:** the misleading combatTable names in simLaneMain.js.
- **Done means on:** Always; a rename.
- **Check:** node --check src/core/simLaneMain.js; the lane-worker tests via own-tree; npm run -s check:sim exact.
- **Budget:** 30 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-sim-55a
- **Wave:** 3
