# fh2-engine-boot-save-input-32-save-chain-fixture-ladder: Every released save version still loads, and a gap in the migration chain refuses the load instead of corrupting it

- **Player gets:** An old save never loads half-migrated; if it cannot load you are told plainly and the file is kept.
- **Feel / skill / environment:** Feel: trust in your save. Skill: none. Environment: none.
- **Design call:**
- Absorbs `audio-save.save-chain-fixtures`: `runMigrations` (`saveSystem.js` near 9534-9545) breaks on a gap and returns true, so a missing step loads unmigrated data. Hard-coded cinderglass throw (near 9535) moves into that feature's migrate.
- Design call: one test asserts the chain is contiguous from the oldest supported version to `CURRENT_VERSION` (`src/data/saveVersion.js`) and the same assertion runs at module load; a gap refuses the load with a plain card event and keeps the slot. A fixture ladder: one committed save per released version in `test/fixtures/saves/` (reuse every committed old save: `git ls-files test/fixtures/saves`), each loaded through the real chain and checked for a fixed set of fields.
- Registry-section version stamps (`audio-save.save-env-v27-sections`) are a separate, later change; this job does not bump the version.
- **Build:**
1. Contiguity assertion and refusal path.
2. Fixture ladder test; add the missing versions from the oldest save in git history by migrating forward once and committing the result.
3. Move the cinderglass throw into its migrate.
- **Files:** src/save/saveSystem.js, src/save/migrations.js, test/fixtures/saves/ (new files), test/save-migration-chain.test.mjs (new), test/save-fixture-ladder.test.mjs (new). **Lane:** sim
- **Deletes:** The load-as-is-on-gap behaviour and the hard-coded cinderglass throw.
- **Done means on:** Every Continue and Load.
- **Check:** `node --test test/save-migration-chain.test.mjs test/save-fixture-ladder.test.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-30-save-shape-lock, fh2-feel-swarm-curve-02, fh2-feel-swarm-curve-09, fh2-engine-boot-save-input-31-save-index-patch-on-write
- **Wave:** 2
