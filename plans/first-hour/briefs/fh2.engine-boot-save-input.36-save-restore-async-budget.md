# fh2-engine-boot-save-input-36-save-restore-async-budget: Continue restores your world in slices behind the loading card, never as one long freeze

- **Player gets:** Continue from a big Adventure save shows a moving load card and then drops you in; no frozen window.
- **Feel / skill / environment:** Feel: smooth Continue. Skill: none. Environment: none.
- **Design call:**
- Absorbs `audio-save.save-restore-worker-async` (the staged validate-then-swap half is job 36a, which lands first). `game:load` (`saveSystem.js` near 399-414) calls the sync `load()` because only the main-lane host defined `deferLoadedGameRestore`; the facade stubs it false (`laneSystemFacades.js` near 167). The restore race with `requestAnimationFrame` and a 48 ms timer (near 7269-7301) is a hack.
- Design call: the worker helpers get a real `deferLoadedGameRestore` driven by the one job scheduler with a fixed per-frame budget (the frame ledger); the rAF/48 ms race is deleted. Continue starts visual prefetch from the envelope header (`audio-save.save-restore-prefetch`) so render legs overlap the restore. Load card progress reads the restore steps through the boot ledger.
- This job no longer waits on the input ring jobs (no code relation); where it shares `laneSimulationService.js` with them it serializes by file.
- **Build:**
1. Real deferred restore in the worker; budgeted slices over the validated detached object from 36a.
2. Delete the rAF race and the stub.
3. Test: restore of a large fixture never exceeds the slice budget per call.
- **Files:** src/save/saveSystem.js, src/runtime/laneSimulationService.js, src/runtime/laneSystemFacades.js, test/save-worker-async-restore.test.mjs (new). **Lane:** sim
- **Deletes:** The rAF/48 ms restore race and the stubbed facade method.
- **Done means on:** Every Continue and Load.
- **Check:** `node --test test/save-worker-async-restore.test.mjs`; `npm run -s check:sim`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-36a-save-restore-staged-validate-swap, fh2-engine-sim-25
- **Wave:** 2
