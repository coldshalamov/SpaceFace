# fh2-engine-render-main-lane-delete: A broken sim worker says so instead of quietly crawling

- **Player gets:** If the simulation cannot start, you get a clear message with a Retry; the game never runs the whole simulation on the page thread at four frames a second.
- **Feel / skill / environment:** Feel: honest failure. Skill: none. Environment: none.
- **Design call:**
- This is PART A of the main-lane delete (resized 12-08: the whole delete is far over 90 minutes; at HEAD 26 scripts, 2 src files and 42 test files name the main lane). Part B repoints scripts (`fh2-engine-boot-save-input-04-main-lane-scripts-repoint`); part C moves the tests onto one test host (`fh2-engine-boot-save-input-05-main-lane-test-host`, `-05b-main-lane-tests-port-a`, `-05c-main-lane-tests-port-b`); part D deletes the runners and the selector (`fh2-engine-boot-save-input-05d-main-lane-runners-delete`). Absorbs `engine.ml1-main-lane-delete`, `F1-ML1` (R7).
- Dossier 07 open decision 3 option B, matching R27 ("I'd rather wait 2 full minutes for it to load"): wait for the worker with honest progress on the load card; raise the error only when the lane closes or fails, not at a fixed 45 s. The silent fallback at `main.js` 306-316 (`ctx.simLane = 'main'`) becomes the existing Retry pane.
- Wait-forever is not acceptable either: the load card carries a Retry and a Quit button from the first second, and after a ceiling of 3 minutes without worker-ready it shows a plain message ("The simulation is taking too long to start") with Restart and Quit. A worker that hangs without closing therefore never leaves an endless card. The page thread never runs the simulation.
- **Build:**
1. Delete the fallback assignment of `ctx.simLane = 'main'` in `main.js` and `titleEntry.js`; `main.js` shows the visible error on worker failure.
2. Replace the fixed worker-ready window with progress and a close-only failure.
3. Add Retry and Quit to the load card from the first second (reuse the Retry pane; Quit uses the existing exit path) and the 3 minute ceiling message with Restart; test with a worker stub that never answers.
4. Rewrite the `sim-lane-default-selection` test with the new rule in its message.
- **Files:** src/main.js, src/ui/titleEntry.js, src/ui/loadingScreen.js, src/ui/runtimeFailurePresenter.js, test/sim-lane-default-selection.test.mjs. **Lane:** sim
- **Deletes:** The silent fallback to the in-process lane (the selector, scripts and runners go in parts B and C).
- **Done means on:** The only route.
- **Check:** `node --test test/sim-lane-default-selection.test.mjs`; `npm run -s check:sim` exact. Plus a stub-worker test that never answers and shows the ceiling message.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-boot-stage-ledger
- **Wave:** 1
