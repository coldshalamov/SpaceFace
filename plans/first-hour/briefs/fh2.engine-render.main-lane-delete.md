# fh2-engine-render-main-lane-delete: A broken sim worker says so instead of quietly crawling

- **Player gets:** If the simulation cannot start, you get a clear message with a Retry; the game never runs the whole simulation on the page thread at four frames a second.
- **Feel / skill / environment:** Feel: honest failure. Skill: none. Environment: none.
- **Design call:**
- Absorbs `engine.ml1-main-lane-delete`, `F1-ML1` (R7). Dossier 07 open decision 3 option B, matching R27 ("I'd rather wait 2 full minutes for it to load"): wait for the worker with honest progress on the load card; raise the error only when the lane closes or fails, not at a fixed 45 s. The silent fallback at `main.js` 306-316 (`ctx.simLane = 'main'`) becomes the existing Retry pane.
- Delete `simLaneMain.js` 354-410 (`?simLane=main`, `sf.simLane`, `SPACEFACE_SIM_LANE`), the `presentationRunner.js` 226 and `simulationRunner.js` main-lane branches, the loop and the gamepad and touch branches. Re-point the tests onto the test host (`engine.ml1-repoint-tests`).
- Wait-forever is not acceptable either: the load card carries a Retry and a Quit button from the first second, and after a ceiling of 3 minutes without worker-ready it shows a plain message ("The simulation is taking too long to start") with Restart and Quit. A worker that hangs without closing therefore never leaves an endless card. The page thread never runs the simulation.
- **Build:**
1. Delete the main-lane creation and branches; `main.js` shows the visible error on worker failure.
2. Replace the fixed worker-ready window with progress and a close-only failure.
3. Rewrite `sim-lane-default-selection` tests.
4. Add Retry and Quit to the load card from the first second (reuse the existing Retry pane; Quit uses the existing exit path) and the 3 minute ceiling message with Restart; test with a worker stub that never answers.
- **Files:** src/main.js, src/core/simLaneMain.js, src/core/presentationRunner.js, src/core/simulationRunner.js, src/ui/loadingScreen.js, test/sim-lane-default-selection.test.mjs. **Lane:** sim
- **Deletes:** The in-process main lane and its silent fallback.
- **Done means on:** The only route.
- **Check:** `node --test test/sim-lane-default-selection.test.mjs`; `npm run -s check:sim` exact. Plus a stub-worker test that never answers and shows the ceiling message.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
