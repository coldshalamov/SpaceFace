# fh2-engine-render-boot-stage-ledger: The load card names each stage and every boot records how long each took

- **Player gets:** The loading card shows plain stage names ("Loading ships", "Compiling shaders") so the wait is honest; every boot leaves stage times in the session log and as User Timing marks the boot meter reads.
- **Feel / skill / environment:** Feel: honest wait. Skill: none. Environment: none.
- **Design call:**
- Advisor call 4: boot is the worst player-felt number (Swarm cold 102 to 119 s, warm 20 s) and the probe logs only the total. This is the FIRST boot job: every other boot job depends on it and names the stage it cuts. (Updated 12-08: it follows the two 60-minute wave 1 prerequisites that share its files, the hitch ring and the load-step hooks, in the same hour; it is the first job that measures the boot.) The 41 MB of JS and the title imports stay owned by `engine.boot-chunk-split` and `fh2-engine-boot-save-input-16-chunk-collapse-wave-bundles`.
- `loadSession.js` stamps each step's start and end. The steps are the seven `OPENING_ADMISSION_HANDLES` (pipelinePrecompile, exactPipelineWarmup, openingSubmission, liveSceneCook, authoredGpuAdmission, openingGpuResidency, liveScenePresent). Each carries a kind so the table says what the wait is: fetch, decode, compile or compute (pipelinePrecompile, exactPipelineWarmup and the compile half of liveSceneCook are compile; authoredGpuAdmission is decode plus upload; openingGpuResidency is upload; openingSubmission is compute plus upload; liveScenePresent is draw).
- Marks (User Timing, retail too): `sf:boot:worker-evaluated`, `sf:boot:sim-rehearsal` (the rehearsal's own milliseconds, `window.__SF_BOOT_REHEARSAL__` already holds them), `sf:boot:sim-init`, `sf:boot:new-game-boot`, `sf:boot:content-fetched`, `sf:boot:content-decoded`, `sf:boot:programs-compiled` and `programs-after-load` (the program count that is still pending after the veil lifts; it must read 0 to 5 in the first 30 s of round 1). Jobs that own a stage write their own mark; this job defines the names and writes the loading-step ones.
- Strings only at write time; typed array in flight (no allocation per step).
- **Build:**
1. Stamp step start and end and a kind in `loadSession.js`; expose a plain stage label per step.
2. Write the `boot` section with the session log (same triggers as the hitch ring) and the User Timing marks above.
3. Show the stage label on the existing load card text.
4. Test: a fake three-step load writes three spans in order with their kinds; marks exist with the exact names.
- **Files:** src/core/loadSession.js, src/core/hitchRecorder.js, src/ui/loadingScreen.js, test/boot-stage-ledger.test.mjs (new). **Lane:** sim
- **Deletes:** None.
- **Done means on:** Every launch.
- **Check:** `node --test test/boot-stage-ledger.test.mjs`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-hitch-ring-player-build, fh2-engine-render-load-step-hooks
- **Wave:** 1
