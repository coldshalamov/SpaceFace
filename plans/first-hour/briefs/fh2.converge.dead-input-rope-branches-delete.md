# fh2-converge-dead-input-rope-branches-delete: Dead input routes and rope fields leave

- **Player gets:** Nothing changes. The G stick (live auto-target vector) and the rope keep working; the never-written routes beside them go.
- **Feel / skill / environment:** n/a (backend).
- **Design call:** Converge packets D-S7 and D-S10 (sim half). Delete `gameState.js:84 autoTargetPath` (KEEP `autoTargetVector`); `inputCommandSnapshot.js` `ROUTE_KEYS` and the route map (`:94`, `:157`, `:181`, `:217-220`, `:254-264`) plus 5 test seeds; `masslineController.js:151-157` and `:190-191`; the duplicate `LINE_CLASS_BUDGET_MULT` in `masslineController.js:311`; `pilotHas('rigger_second_line')` at `tetherGameplay.js:588` and `behavior.maxLines` (`lineProgression.js:197`); `tensionDirector.js:19` never-set off switch; (the `hudAdapter.js` `unlockedPowers` reader moves to `fh2-converge-station-signs-and-small-ui-exports-delete`, the screens job that owns that file); `DECAY_POSITIVE` (`factions.js:63`, dead branch `:868-871`, baseline entry in `test/fixtures/off-switch-baseline.json`); stale comments (`automation.js:18-21`, `lagrangeCrucible.js:108-113` and `:233-235`, `encounterComposer.js:4`). This job does not edit `test/fixtures/off-switch-baseline.json`; the closeout job drops the `DECAY_POSITIVE` entry. Re-grep every line: files are dirty in the tree, take only your own hunks.
- **Build:** 1. Grep each name for writers and readers. 2. Delete the proven-dead ones. 3. Leave the baseline file to the closeout job.
- **Files:** `src/core/gameState.js`, `src/core/inputCommandSnapshot.js`, `src/core/constraints/masslineController.js`, `src/systems/tetherGameplay.js`, `src/data/lineProgression.js`, `src/systems/tensionDirector.js`, `src/systems/factions.js`, `src/systems/automation.js`, `src/systems/lagrangeCrucible.js`, `src/systems/encounterComposer.js`. **Lane:** sim
- **Deletes:** ~100 lines.
- **Done means on:** Rope and aim behave exactly as before.
- **Check:** npm run -s check:sim (exact); node scripts/engine/behaviour-lock.mjs check; node --test test/no-new-off-switches.test.mjs.
- **Budget:** 45 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 2
