# fh2-engine-sim-53b: The JS grid and the radius queries read the core's grid, so there is one grid

- **Player gets:** Crowded fights stop paying a second and third private spatial index; fields, mines and projectile candidates all ask the one grid.
- **Feel / skill / environment:** Feel: a crowd of sixty does not slow the world. Skill: unchanged. Environment: every arena.
- **Design call:**
  - `src/core/csrGrid.js` does not exist at HEAD: it arrives with job a1 (the AI core landing), which job 52 depends on, so by the time this runs it exists. Marked `(from a1)` in Files. If it is missing the job does not start.
  - `csrGrid.js` keeps its API (`createCsrGrid`, queries, deterministic row order) but its build loop is deleted: it holds typed views over the core's `cell_start` and `cell_items` (`cc_ptr` table 10) and forwards `queryRadius` to `cc_query_radius`. Its callers (the AI core, fields from job 36) are untouched.
  - `src/core/spatialQuery.js` forwards its radius and segment queries to the same exports. `src/core/spatialHash.js` loses its first three readers; it is deleted only if `node scripts/engine/inventory.mjs` shows zero importers (the F2-GRID chain in the converge queue owns the rest). Order rule: quote job 52's order contract (rows enter in ascending entity id, stable counting sort, queries return ids merged by id); this job does not restate or change it.
  - Replay: candidate sets identical, iteration ascending by entity id; replays stay exact.
- **Build:**
1. `csrGrid.js` becomes the reader; its JS counting-sort build is deleted.
2. Forward `spatialQuery.js`; trim `spatialHash.js`.
3. Test (test/crowd-core-grid-reader.test.mjs, new): 1,000 random radius queries equal the old `spatialQuery` results, in ascending id order, with rows added, removed and slot-reused; a removed entity is never returned.
- **Files:** src/core/csrGrid.js (from a1), src/core/spatialQuery.js, src/core/spatialHash.js, test/crowd-core-grid-reader.test.mjs (new), test/fields-grid-membership.test.mjs. **Lane:** sim
- **Deletes:** the JS counting-sort build in `csrGrid.js` and the per-system radius scans that job 36 left on `spatialHash.js`.
- **Done means on:** Always; one grid on the ordinary route.
- **Check:** node --test test/crowd-core-grid-reader.test.mjs test/fields-grid-membership.test.mjs via own-tree; npm run -s check:sim exact; node scripts/engine/behaviour-lock.mjs check into a private folder.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-53a, fh2-engine-sim-a1-land-pr1365
- **Wave:** 3
