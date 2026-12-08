# fh2-engine-render-archetype-id-column: The worker names each body's look in the render table at spawn

- **Player gets:** No visible change; every body is drawn as the right look from the first frame it exists, even before the page thread has seen its record.
- **Feel / skill / environment:** Feel: no wrong-look flash. Skill: none. Environment: none.
- **Design call:**
- Critic of rebuild.E, fix 12: the archetype key is declared by hand with no proof it is complete. The worker writes the archetype id into the column the table reserves (`RENDER_ROW` RESERVED, column 23) at spawn and on every visual change. The feed then needs neither the main-thread entity copy nor the journal to know what to draw.
- Publication-only: what the worker writes after a step, never what the step computes. `check:sim` and the lock replays must not move.
- The id is an integer index into the cooked table of `fh2-engine-render-archetype-table-cook`, resolved by `archetypeIndexOf(entity)`, a pure function in a new data module shared by worker and renderer (no three.js, no DOM).
- **Build:**
1. Add `src/data/archetypeKeys.js` (new): `archetypeIndexOf(def, role, variant)` and the reverse name table from the cooked JSON.
2. In `renderTable.js` document column 23 as ARCHETYPE and add reader/writer helpers.
3. In the worker publish step (`wholeSimBrowserWorker.js` `writeRenderTable`) write it per row; bump on `ship:appearanceChanged`.
4. Test: every spawn definition in the manifest maps to a nonzero index; a visual change changes it.
- **Files:** src/core/renderTable.js, src/core/wholeSimBrowserWorker.js, src/data/archetypeKeys.js (new), test/render-table-archetype.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing; the main-thread key inference is deleted in the flip job.
- **Done means on:** Written on every step in every route.
- **Check:** `node --test test/render-table-archetype.test.mjs`; `npm run -s check:sim` exact; `node scripts/engine/behaviour-lock.mjs check` 17 of 17.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-archetype-table-cook
- **Wave:** 1
