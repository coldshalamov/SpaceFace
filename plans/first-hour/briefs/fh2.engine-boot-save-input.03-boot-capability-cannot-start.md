# fh2-engine-boot-save-input-03-boot-capability-cannot-start: A machine that cannot run the game says so in plain words, once, instead of limping

- **Player gets:** If shared memory or WebGL2 is missing you get one clear "this machine cannot start the game" panel with the reason and a Quit button, never a 4 frames-a-second crawl.
- **Feel / skill / environment:** Feel: honest failure. Skill: none. Environment: none.
- **Design call:**
- Owner R27 and dossier 07 open decision 3 (option B). With the in-process lane gone (`fh2-engine-render-main-lane-delete`), the only way to start is a worker with SharedArrayBuffer; Electron and the dev server always send COOP/COEP, so this fires on a broken browser only.
- One record built before anything else boots: `crossOriginIsolated`, `SharedArrayBuffer`, wasm SIMD, WebGL2, AudioWorklet, measured vsync interval. A missing hard requirement (isolation, SharedArrayBuffer, WebGL2) shows the cannot-start state through the existing `runtimeFailurePresenter` Retry pane (Retry hidden, Quit shown) and starts nothing; soft items (SIMD, worklet) only set a recorded flag.
- No second path, no flag. Built from `engine.boot-capability`.
- The presenter table in `src/ui/runtimeFailurePresenter.js` is the one table for plain failure panels; later jobs add one row each: `second-tab` (job 41), `worker-stopped` (job 17) and the no-SharedArrayBuffer cannot-start row (job 20b).
- **Build:**
1. `src/core/bootCapability.js` (new, pure): `readBootCapability(env)` returns the record plus `blocking: string[]`.
2. `main.js` bootBody reads it first; a non-empty `blocking` raises the failure state with a text key (no English in code).
3. Test: each missing requirement gives its own reason; a full environment gives none; soft items never block.
- **Files:** src/core/bootCapability.js (new), src/main.js, src/ui/runtimeFailurePresenter.js, test/boot-capability.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing (the silent page-thread fallback is deleted by the main-lane job this follows).
- **Done means on:** Every launch reads it; only a broken environment sees the panel.
- **Check:** `node --test test/boot-capability.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-main-lane-delete
- **Wave:** 2
