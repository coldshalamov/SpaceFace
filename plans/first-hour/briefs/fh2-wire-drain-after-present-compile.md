# fh2-wire-drain-after-present-compile: the after-present compile drain is installed in production

- **Player gets:** Fewer first-use hitches: shader/pipeline compiles that would stall a frame drain in the slack after the frame is presented, instead of landing inside it.
- **Design call:** `src/core/presentationRunner.js` (~:1759) reads `state.render.drainAfterPresentCompile` but nothing in `src` installs it (two independent test reviews found this, on 556c85f22a3 and 46575fe1153). The would-be installers exist and have no src callers: `createBackgroundDrainDispatcher` (src/render/compilePresentSlice.js ~:570) and `flushOneAfterPresent` (src/render/pipelineReadiness.js ~:1543). Wire them: the renderer installs the callback on the render state at start-up, switched on, one path; delete any dead alternative it replaces. Time-sliced, never a long task in the slack; one-owner rule (pipelineReadiness is the readiness owner).
- **Build:** 1. Read how presentationRunner calls the callback and what it expects. 2. Install it from the renderer start-up using the existing dispatcher/flush functions. 3. Add a test that boots the real renderer wiring (or the smallest real host) and shows the callback is installed and invoked after a present, and that a pending compile drains over several frames, one slice each. 4. Update test/hitch-render-compile-drain.test.mjs and test/pq-204-advanced-perf.test.mjs so their stubs become real assertions.
- **Files:** src/render/renderer.js, src/render/compilePresentSlice.js, src/render/pipelineReadiness.js, src/core/presentationRunner.js, test/hitch-render-compile-drain.test.mjs, test/pq-204-advanced-perf.test.mjs. **Lane:** render.
- **Done means on:** The callback is installed on the default launch; first-use compiles drain after present.
- **Check:** node --test on the touched tests through own-tree; `node --check` on the renderer files.
- **Risk tier:** Tier 3 (many callers, render boot).
- **Budget:** 70 minutes. **Seat:** terra
- **Depends on:** none
