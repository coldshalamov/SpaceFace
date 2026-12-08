# fh2-engine-boot-save-input-37-save-unload-home: Closing the window or quitting mid-Adventure never costs more than a moment of progress

- **Player gets:** If you close the window or quit while flying, your latest calm moment is saved and Continue puts you back there.
- **Feel / skill / environment:** Feel: quit without fear. Skill: none. Environment: none.
- **Design call:**
- `F1-SAVE-L2` and owner "never lose progress". State lives in the sim worker. Stated design, no verification step: `closeRuntime` (`main.js` near 486, on `beforeunload`) cannot rely on the worker's `bye` reply, because a page that is unloading never processes it.
- Storage: the autosave key lives in `localStorage` (the sync store, `saveSystem.js` near 699-715) and the shared loopback player store; the unload write goes ONLY to `localStorage`, synchronously, through the same writer's sync branch (`setItem` is the one write that completes during `pagehide`; IndexedDB and fetch do not). The loopback store catches up at next launch from the key.
- In calm moments (the existing calm gate `_autosaveCalm`, `saveSystem.js` near 3961, so never mid-fight) the worker pushes a freshly encoded snapshot every 30 s as a transferred ArrayBuffer (zero-copy; it is already encoded bytes, never an object, so main pays no structured-clone). Main keeps only the newest, unparsed, and writes it on `pagehide`, `beforeunload`, and in Electron on `before-quit` (`electron/main.cjs` near 162: it asks the renderer to flush through the existing preload bridge and quits on the reply or after 400 ms).
- No new save slot: it writes the same autosave key through the same writer, so the index (job 31) and Continue see it. The residual loss window (up to 30 s of calm flight) is not announced in the UI.
- **Build:**
1. Calm snapshot push from the worker as a transferred buffer; latest-only holder on main.
2. Synchronous `localStorage` flush on the three unload edges; the Electron flush request and reply.
3. Test: a simulated pagehide writes the newest pushed snapshot once; none pushed writes nothing; the gate keeps a push from happening mid-fight.
- **Files:** src/save/saveSystem.js, src/runtime/laneSimulationService.js, src/main.js, electron/main.cjs, electron/preload.cjs, test/save-unload-home.test.mjs (new). **Lane:** sim
- **Deletes:** The dependence on a post-unload worker reply for the exit save.
- **Done means on:** Every quit.
- **Check:** `node --test test/save-unload-home.test.mjs`; `npm run -s check:sim`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-31-save-index-patch-on-write, fh2-engine-boot-save-input-36-save-restore-async-budget
- **Wave:** 3
