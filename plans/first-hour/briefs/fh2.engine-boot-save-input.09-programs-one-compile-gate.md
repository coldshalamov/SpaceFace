# fh2-engine-boot-save-input-09-programs-one-compile-gate: The opening's shaders finish compiling behind the loading card, and nothing waits for first flight

- **Player gets:** The first seconds of Swarm round 1 and the Adventure opening never stutter on a shader compile, and no compile tail is left for flight.
- **Feel / skill / environment:** Feel: no first-flight hitch. Skill: none. Environment: none.
- **Design call:**
- Call 4: the roughly 100 s of cold first-time work is program link and pipeline warm-up, asset decode and upload, and sector cook; a released game pays it once, behind a loading screen, in parallel. The load steps are `OPENING_ADMISSION_HANDLES` in `loadSession.js` (pipelinePrecompile and exactPipelineWarmup are compile; liveSceneCook is compile plus upload).
- WHAT STAYS: the title warm lanes (`titlePipelineWarm.js`, `registerTitleWarmLanes`) on the landed title dwell runner (4 ms of main-thread work a frame, one unit at a time, `render-frame.title-dwell-runner`). A player who idles on the title keeps the warm-up they have today; it is the one metered way to compile while a menu is up.
- WHAT THIS BUILDS (the dropped Step 6 of `render-frame.startup-ceilings-delete`, moved to F3-READINESS and built here): (a) `preparePostOpeningPipelines` (already run in loading, `renderer.js` near 22070-22125) is registered as a hard admission gate (`registerHardAdmissionGate('post-opening-pipelines', ...)`) so the veil does not lift until the post-opening set is linked; (b) `shouldDeferPipelineAutoFlush` loses its `simTime < holdSeconds` clause and `holdSeconds`; (c) `FIRST_FLIGHT_DEFERRED_HOLD_SECONDS`, the default of `firstFlightDeferredReleaseSimTime` and the `+ 20` near `renderer.js` 40552 become one event: the first flight frame after `flightVeilHoldsSim` goes false calls `resumeDeferredPipelineAdmissions({force:true})` once; (d) `FIRST_FLIGHT_PIPELINE_HOLD_S` (`pipelineAutoFlushPolicy.js` 15) is deleted.
- ON THE VEIL (a press, or Continue, with the lanes unfinished): every remaining unit is issued with `renderer.compileAsync` at once and awaited together, through the post route the live frame uses (`_compilePostRoute(_selectPostRoute())`, `main.js` near 739-742, because bloom and graph targets compile without tone mapping), so keys equal live keys. The issue is spread across frames by the dwell runner's existing 8 ms issue budget; completion is never awaited unit by unit. Materials stay referenced until first flight and `idleProgramLimit` (`renderer.js` near 9471, 24) is raised to cover the opening set.
- Risk the brief accepts (owner R27: "I would rather wait two full minutes"): the veil lasts as long as the post-opening pass takes. Kill rule: if `programs-after-load` (ledger mark) is not 0 to 5 in the first 30 s of round 1 after this lands, the lead revisits the program count (job 12), never re-adds the hold.
- **Build:**
1. Register the hard gate; delete the hold clause, constant and alias; make the first-flight resume one event.
2. On the veil, issue-all-then-await-all for the remaining units; per-step times into the ledger marks.
3. Test with a fake renderer recording call order: all `compileAsync` calls are issued before the first resolves; the veil promise resolves only after the last; no hold constant remains; the title warm lane tests still pass.
- **Files:** src/render/pipelineReadiness.js, src/render/pipelineAutoFlushPolicy.js, src/render/renderer.js, src/core/loadSession.js, test/compile-one-gate.test.mjs (new). **Lane:** render
- **Deletes:** The 20 s first-flight pipeline hold, its three clocks and the per-unit await on the veil.
- **Done means on:** Every launch, both doors, cold and warm.
- **Check:** `node --test test/compile-one-gate.test.mjs test/title-warm-lead.test.mjs`; the existing program-trace test; `npm run -s check:sim`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-boot-stage-ledger, fh2-engine-render-load-step-hooks, fh2-engine-render-archetype-load-step, fh2-engine-boot-save-input-08-program-binary-cache-delete, fh2-engine-render-adventure-opening-load, fh2-engine-render-in-flight-build-queue-delete
- **Wave:** 2
