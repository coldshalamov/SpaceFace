# fh2-engine-boot-save-input-06-sim-channel-frame0: The simulation worker starts on the first title frame, not after the game has loaded

- **Player gets:** By the time you press Swarm or Adventure the simulation is already built and rehearsed, so the loading card no longer waits on it.
- **Feel / skill / environment:** Feel: a start that does not stall behind the title. Skill: none. Environment: none.
- **Design call:**
- Advisor call 4: boot is the worst player-felt number (Swarm cold 119 s, worker ready 23-25 s after a ~15 s main load). rebuild.D-boot stage 1b, with critic defects 4 and 5 binding. This is the first boot win, so it carries the fewest dependencies: the stage ledger and part A of the main-lane delete (both wave 1, both edit `main.js`), and the worker address move (06a).
- `src/runtime/simWorkerChannel.js` (new, render-free) owns `startSimWorker()`: it spawns the worker and returns the channel; `createBrowserChannel` moves out of `simLaneMain.js` (near line 4120). The spawn site is `main.js`: it calls `startSimWorker()` as the first statement of the title path, before `mountTitle`, and stores the result as `ctx.simWorkerChannel`; `bootBody` (near line 119) adopts it and never spawns. `titleEntry.js` is not edited here (the title never needed to own the spawn). One spawn site only.
- The worker's first message is renamed `prepare` (the existing `boot` message is the worker's own ready handshake) and the pre-boot queue cap rises from 2 to 3 (`simLaneMain.js` near 4182 throws a pre-boot queue full error on the third). The rehearsal stays exactly as it is, inside the worker, starting at spawn; it is never aborted (R27). Launch pressed at any time waits for whatever remains of the rehearsal's existing 6 s budget and then proceeds: a press at t=0 waits about 6 s, a press at 20 s waits none.
- No flag, no `?bootPlan=0`.
- **Build:**
1. Create `simWorkerChannel.js`; move `createBrowserChannel` into it; repoint `simLaneMain.js` imports.
2. `main.js` starts the worker before `mountTitle` and `bootBody` adopts `ctx.simWorkerChannel`; `createSimLaneRuntime` receives the channel from the handoff (the 80 tests passing `channelFactory` keep working: the factory is still how tests inject).
3. Tests in `test/sim-worker-channel.test.mjs`: prepare plus init plus shutdown does not throw; spawning twice returns the same channel; with a fake clock a Launch at t=0 waits for the remaining rehearsal budget then proceeds, a Launch after the budget waits for nothing.
- **Files:** src/runtime/simWorkerChannel.js (new), src/core/simLaneMain.js, src/main.js, test/sim-worker-channel.test.mjs (new). **Lane:** sim
- **Deletes:** The worker spawn inside `createSimLaneRuntime` and the old pre-boot queue cap.
- **Done means on:** Every launch, both doors.
- **Check:** `node --test test/sim-worker-channel.test.mjs test/boot-chunk-split.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-boot-stage-ledger, fh2-engine-render-main-lane-delete, fh2-engine-boot-save-input-06a-worker-urls-to-core
- **Wave:** 1
