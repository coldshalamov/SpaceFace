# fh2-converge-copied-helpers-one-export: One live-run check and one dock radius

- **Player gets:** Nothing changes. Ten local copies of two small rules become two exports, so a fix lands once.
- **Feel / skill / environment:** n/a (backend); "one good system, never two".
- **Design call:** Converge packet D-S6. The two helpers are `liveSurvivalRun` and `dockRadiusOf`. Mechanical sed-style job: replace each local copy by the import. Export `liveSurvivalRun` from `src/core/runState.js` and delete the remaining local copies (`src/core/runState.js` already exports it); export `dockRadiusOf` from `src/core/dockRange.js` and delete the remaining copies. At HEAD ten plant files still define one or both: `pl105Standoff`, `pl107EmptySlot`, `pl128TheSurge`, `pl130TheStamp`, `pl178SlingshotHour`, `pl180ChalkThief`, `pl181HotCargo`, `pl182FlagTruce`, `pl183TheWeather`, `pl199TheJug` (all `src/systems/plants/<name>.js`); re-grep and drop any already landed; delete `RUN_XP_SOURCES` (~11) and its assertion (`test/ovh-01a-pilot-tree.test.mjs:18`, `:848-850`). Each copy must be textually the same rule; if one differs, keep its behaviour as a named parameter and report it.
- **Build:** 1. Grep `function liveSurvivalRun|dockRadiusOf` and list copies. 2. Replace each with the import. 3. Delete `RUN_XP_SOURCES` and its test lines.
- **Files:** `src/core/runState.js` (dirty in tree: edit only the export), `src/core/dockRange.js`, the ten `src/systems/plants/*.js` files named above, `test/ovh-01a-pilot-tree.test.mjs`. **Lane:** sim
- **Deletes:** The remaining copied helpers.
- **Done means on:** Plants and run systems behave the same.
- **Dirty-file rule:** `git grep` proves zero importers for each file at HEAD before it is deleted (a file with an importer stays, and the report says so); Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Check:** npm run -s check:sim (exact); node --test test/ovh-01a-pilot-tree.test.mjs.
- **Budget:** 45 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 2
