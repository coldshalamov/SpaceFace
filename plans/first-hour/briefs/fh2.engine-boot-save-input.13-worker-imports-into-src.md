# fh2-engine-boot-save-input-13-worker-imports-into-src: The simulation worker no longer imports the tooling folder

- **Player gets:** Nothing visible; the shipped worker stops depending on `scripts/` and test code, and a probe cannot revive test modules in a player build.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Waste 15 F5 and critic defect 10: `laneSimulationService.js` statically imports eight `scripts/lib` modules (simReadModel, simScenarioDriver, simCommandChannel, simEventBridge, simRealm, simSabEnvelope, npcJobsMirror, ceresNinthMouthMirror) and `testing/playerTruth/impulseObserver.js`.
- Design call: `git mv` each into `src/sim/runtime/` and leave a one-line re-export at the old `scripts/lib` path so the roughly 41 scripts and 110 tests keep working this hour; job 13b rewrites those imports and deletes every re-export (the boundary test's allow-list lists them and only shrinks, with 13b emptying it). The impulse observer becomes `await import()` inside its probe RPC. `src/runtime/simRehearsal.js` moves too (I38).
- Add `test/import-boundary.test.mjs`: nothing under `src/` may import `scripts/` or `src/testing/` (one explicit allow-list file for dev-only entries, only ever shrinking).
- **Build:**
1. Move the modules and add the re-exports; update `src/runtime` imports.
2. Lazy-import the observer.
3. Write the boundary test with its allow-list; run `check:sim` and the sim-boot-rehearsal tests.
- **Files:** src/runtime/laneSimulationService.js, src/runtime/presentationRegistry.js, scripts/lib/simReadModel.mjs, scripts/lib/simScenarioDriver.mjs, scripts/lib/simCommandChannel.mjs, scripts/lib/simEventBridge.mjs, scripts/lib/simRealm.mjs, scripts/lib/simSabEnvelope.mjs, scripts/lib/simRehearsal.mjs, scripts/lib/npcJobsMirror.mjs, scripts/lib/ceresNinthMouthMirror.mjs, src/testing/playerTruth/impulseObserver.js (becomes a lazy import), src/sim/runtime/ (new), test/import-boundary.test.mjs (new). **Lane:** sim
- **Deletes:** The src-to-scripts imports (the moved files live in src).
- **Done means on:** The only route.
- **Check:** `node --test test/import-boundary.test.mjs test/sim-boot-rehearsal.test.mjs test/sim-boot-rehearsal-store.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-render-worker-single-publish, fh2-engine-boot-save-input-07-sim-init-at-title, fh2-engine-sim-05, fh2-engine-sim-14b, fh2-engine-sim-46
- **Wave:** 2
