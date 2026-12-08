# fh2-converge-dead-sim-data-modules-delete: Dead sim and data modules leave

- **Player gets:** Nothing changes; roughly 3,000 lines of unimported sim, data and offline-integrator code stop costing agents reading time.
- **Feel / skill / environment:** n/a (backend).
- **Design call:** Converge packet D-S9 / built-but-off #24. Candidates, each deleted only after Grep shows zero importers at HEAD (several already landed in `engine.del-dead-modules`; skip what is gone): `src/systems/signatureAdapters.js` (423) and `src/presentation/cueRecipesSignatures.js` (338; zero importers, so the lane is moot, and this job is its only writer) with their six check scripts, `silhouetteRoles.js`, `tabletopPictureRecipes.js`, `src/data/starterBuilds.js` (retarget `check-m3-starter-builds` at `newGameDefaults` or delete the check), `intentGlyphs.js` and `scripts/check-intent-glyphs.mjs`, the reactive-matter sample scenes (`liveSession.js`, `configurations.js`, the two index files, `inventory.js`), the Mercy offline integrator (`physics.js`, `pilot.js` and their runtime hooks), the Kinetic League exhibit integrator. `ashlineFactorPalette.js` and `setAshlineFactorPalette` go with `fh2-look-bodies-ashline-palette-delete`, not here.
- **Build:** 1. Importer scan per candidate; keep a list in the report. 2. Delete with tests and check scripts. 3. Regenerate generated catalogs and game-graph files if a deleted module is named in them (one catalog-regenerating job at a time).
- **Files:** `src/systems/signatureAdapters.js`, `src/presentation/cueRecipesSignatures.js`, `src/data/starterBuilds.js`, `scripts/check-m3-starter-builds.mjs`, `scripts/check-intent-glyphs.mjs`, and each other candidate once Glob confirms its path (skip any already gone); generated catalogs only through their generators. **Lane:** sim
- **Deletes:** ~3,000 lines.
- **Done means on:** `npm run -s check:sim` and the fast test tier load clean.
- **Dirty-file rule:** `git grep` proves zero importers for each file at HEAD before it is deleted (a file with an importer stays, and the report says so); Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Check:** npm run -s check:sim; node --test on the fast tier files the deletions touched.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-converge-det-math-delete
- **Wave:** 3
