# fh2-engine-boot-save-input-13b-worker-import-repoint-delete-reexports: Every script and test imports the simulation modules from their real home, and the stand-in files are deleted

- **Player gets:** Nothing visible; no second path to the same module remains.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Follow-up to 13 (critic: one-line re-exports at scripts/lib are a second path with no deletion date). 13 moves the modules and leaves re-exports so the build stays green; this job rewrites the importers and deletes the re-exports. It is a bulk rewrite: one script that rewrites import specifiers from `scripts/lib/<name>.mjs` to `src/sim/runtime/<name>.js` and is run once, then discarded.
- Modules covered (all moved by 13): simReadModel, simScenarioDriver, simCommandChannel, simEventBridge, simRealm, simSabEnvelope, simRehearsal, npcJobsMirror and ceresNinthMouthMirror. After this job `test/import-boundary.test.mjs` has no allow-list entry for any of them.
- **Build:**
1. Write the rewrite as a throwaway node script in the scratch folder; run it over scripts/ and test/; `git grep` the old paths until none remain.
2. Delete the re-export files at the old scripts/lib paths.
3. Run the boundary test and a sample of ten of the rewritten tests.
- **Files:** scripts/lib/simReadModel.mjs, scripts/lib/simScenarioDriver.mjs, scripts/lib/simCommandChannel.mjs, scripts/lib/simEventBridge.mjs, scripts/lib/simRealm.mjs, scripts/lib/simSabEnvelope.mjs, scripts/lib/simRehearsal.mjs, scripts/lib/npcJobsMirror.mjs, scripts/lib/ceresNinthMouthMirror.mjs, every script and test the grep for those names lists (about 41 scripts and 110 tests), test/import-boundary.test.mjs. **Lane:** sim
- **Deletes:** The nine re-export stand-ins at scripts/lib.
- **Done means on:** Tooling only; the player build is untouched.
- **Check:** `node --test test/import-boundary.test.mjs test/sim-boot-rehearsal.test.mjs`; `git grep -l "scripts/lib/sim" -- src test` prints nothing; `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-boot-save-input-13-worker-imports-into-src
- **Wave:** 4
