# fh2-engine-boot-save-input-17-worker-heartbeat-restart: If the simulation dies or hangs mid-game you get a clear message and a Restart from your last save

- **Player gets:** A crashed or hung simulation stops the picture with a plain panel saying the simulation stopped; Restart brings you back to your last autosave.
- **Feel / skill / environment:** Feel: a failure that never costs your run. Skill: none. Environment: none.
- **Design call:**
- `engine.worker-death-state` and dossier 07 weak list: a dead lane at launch is handled (job 03 and main-lane-delete part A); a dead lane in play is not. Owner: never lose progress. This is the only mid-flight failure message, so it lands right after 03.
- No new message: the worker already writes the published tick into the shared header (`sabEnv.header`) after each tick, and `simLaneMain.js` already tracks freeze episodes (`openFreeze`, `freezeEpisodes`; the `laneHeartbeat` message is a diagnostic and stays). A freeze episode with no tick progress for 3 s while the clock is running (not paused, not hidden) or a worker `error` event freezes the picture and raises the panel through `runtimeFailurePresenter` (kind `worker-stopped`, a row added to job 03's table) with Restart and Quit.
- Restart path: `main.js` closes the dead channel, spawns a fresh one through `startSimWorker()` (job 06), then runs the existing Continue path from the newest autosave (the same call the Continue button makes; it needs no other save job, because the autosave already exists from the ordinary dock, interval and opening triggers). The autosave is read-only here.
- `src/core/blackBox.js` (new) records sim version, seed, tick and the last 10 s of the hitch ring to the session log on failure.
- **Build:**
1. Promote the freeze-episode detector to raise the panel after 3 s without tick progress; add the worker `error` listener.
2. Add the presenter row, the Restart handler in `main.js` and the blackBox record.
3. Test with a stub worker whose heartbeat stops: the panel appears once with the stopped message; Restart spawns a new channel and calls Continue with the autosave slot (assert the call); a paused or hidden clock never raises it.
- **Files:** src/core/simLaneMain.js, src/core/blackBox.js (new), src/main.js, src/ui/runtimeFailurePresenter.js, test/worker-death.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Every session.
- **Check:** `node --test test/worker-death.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-03-boot-capability-cannot-start, fh2-engine-boot-save-input-06-sim-channel-frame0, fh2-engine-render-hitch-ring-player-build, fh2-engine-render-transport-misc-delete
- **Wave:** 2
