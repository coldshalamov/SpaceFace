# fh2-engine-sim-53a: Every ship, rock and pickup is born and removed as a core row

- **Player gets:** Nothing visible; every ship, rock and pickup now exists as a row the core grid can see, so later jobs can drop their private scans.
- **Feel / skill / environment:** Feel: a crowd of sixty does not slow the world. Skill: unchanged. Environment: every arena and sector change.
- **Design call:**
  - Builds on job 52 (Rust exports and the id column). This is the registration half; the reader half is job 53b. This job needs no change to `engine/crowd-core`, so it is not in the serial Rust chain; if the builder finds a Rust change is needed, it stops and the change is added to job 52's file instead.
  - Registration: `coreSystem` spawn and despawn (src/core/coreSystem.js, where `packCombatTable` is called) call `laneCore().addShip / addRock / addPickup` with the entity id and its transform slot (`coreTransformTable` already allocates it) and `removeShip / removeRock / removePickup` on removal, in the same call as the transform free, so a row and its slot are born and die together. The row's `hull`, `team`, `flags`, `mass` columns are written by the owner of that field through the column views: hull and flags by the combat kernel at its existing write sites, team at spawn. The entity object keeps every cold and saved field; saves read through getters, so no save migration.
  - Save/load and sector change: `reset` already empties every table in place; a restore rebuilds rows from the entity list in ascending entity id before the first step (the loop `coreTransformTable` already uses), so the row count always equals the census.
  - Order rule: quote job 52's order contract (rows enter in ascending entity id, stable counting sort, queries return ids merged by id); this job does not restate or change it.
  - Replay-exact: nothing reads the rows yet.
- **Build:**
1. Row registration and removal in the spawn and despawn path; family column writers at the existing owner sites.
2. Restore and sector-change rebuild in ascending id.
3. Test (test/crowd-core-rows.test.mjs, new): after a scripted 200-spawn, 120-despawn and save/restore the row counts per family equal the census of the entity list (the census-equals-row-count test); a removed entity's id is never in the lane list; slot reuse keeps ascending id order in the lane list.
- **Files:** src/core/coreSystem.js, src/core/crowdCore/coreTransformTable.js, src/core/crowdCore/loader.js, test/crowd-core-rows.test.mjs (new). **Lane:** sim
- **Deletes:** nothing yet (job 53b deletes the JS grid build).
- **Done means on:** Always; every spawn registers a row on the ordinary route.
- **Check:** node --test test/crowd-core-rows.test.mjs via own-tree; npm run -s check:sim exact; node scripts/engine/behaviour-lock.mjs check into a private folder.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-52
- **Wave:** 3
