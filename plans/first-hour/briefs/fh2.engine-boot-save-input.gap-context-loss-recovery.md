# fh2-gap-context-loss-recovery: If the picture or the sim dies the game says so and recovers instead of hanging

- **Player gets:** A lost graphics context or a dead worker shows a plain plate (Reconnecting the ship, then back in the fight) and restores; Electron opens windowed and remembers fullscreen; a crashed GPU process relaunches the window; the game launches with no network.
- **Feel / skill / environment:** Feel: failure is a pause, not a loss. Skill: none. Environment: none.
- **Design call:** On `webglcontextlost` call preventDefault, show the plate, on restore rebuild GPU resources through the one readiness owner and resume at the same sim tick. A worker heartbeat miss of 3 s restarts the worker from the last autosave and shows the same plate; after 2 failed restarts show the `bootStartupFailure.js` error screen with Copy report and Quit. Electron: `render-process-gone` and `child-process-gone` (GPU) reload the window once; first launch windowed, fullscreen persisted by `windowState.cjs`; no startup call may need network (update check is deferred and failure-silent).
- **Build:** 1. Context-loss handlers and recovery plate in `runtimeFailurePresenter.js`. 2. Worker restart path using the existing heartbeat and autosave. 3. Electron process-gone handlers and windowState default. 4. Test: simulated loss event shows plate then restores; two failed restarts reach the error screen.
- **Files:** `src/ui/runtimeFailurePresenter.js`, `src/ui/bootStartupFailure.js`, `src/core/gameStartRecovery.js`, `electron/main.cjs`, `electron/windowState.cjs`, `test/gap-context-loss-recovery.test.mjs`. **Lane:** screens
- **Deletes:** Silent hang paths: bare worker-dead console errors with no player-facing plate.
- **Done means on:** Applies to every launch; the plate appears only on failure.
- **Check:** `node --test test/gap-context-loss-recovery.test.mjs`; `node scripts/ui-bench.mjs --shot=runtime-failure`
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-03-boot-capability-cannot-start
- **Wave:** 2
