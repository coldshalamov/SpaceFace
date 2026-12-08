# fh2-engine-boot-save-input-30-save-shape-lock: A change to saved data without a migration fails a test the same minute it is made

- **Player gets:** Old saves keep loading while the game changes quickly around them.
- **Feel / skill / environment:** Feel: your progress is safe. Skill: none. Environment: none.
- **Design call:**
- AGENTS rule: saves must keep loading; a change to saved shape needs a migration. Tonight many agents edit data that is saved (Pilot Tree, Swarm ranks, perks). No test catches an unmigrated shape change before a player does.
- Design call: `scripts/generate-save-schema.mjs` already writes `SAVE_SCHEMA.md` (`npm run check:save-schema`). Add a machine-readable `design/program/engine/save-shape.json`: for each registry section, the sorted key-path set of a freshly created state's serialization (types only, no values). `test/save-shape-lock.test.mjs` serializes a fresh game, compares to the file, and fails with "section X gained/lost keys: add a migration in src/save/migrations.js and bump the section version, then regenerate with `npm run generate:save-schema`". Regeneration is allowed only in a change that also touches `migrations.js` (the test reads git-free: it checks that `CURRENT_VERSION` or a section version differs from the one recorded in the file, else refuses a regenerated file).
- Test-only; changes no game behaviour.
- **Build:**
1. Extend the schema generator to write the shape file; commit today's shape.
2. Write the lock test and the version-recorded rule.
3. Run `npm run check:save-schema` and the new test.
- **Files:** scripts/generate-save-schema.mjs, design/program/engine/save-shape.json (new), test/save-shape-lock.test.mjs (new), SAVE_SCHEMA.md. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Runs in every test pass.
- **Check:** `node --test test/save-shape-lock.test.mjs`; `npm run -s check:save-schema`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
