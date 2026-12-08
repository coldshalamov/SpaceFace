# fh2-engine-render-frame-budget-one-ledger: Uploads, compiles and admissions share one per-frame time budget

- **Player gets:** A busy moment never gets a long frame because three systems each decided to do their slice at once.
- **Feel / skill / environment:** Feel: constant frame times. Skill: none. Environment: none.
- **Design call:**
- Absorbs `engine.frame-budget` and `ovh.encounter-prep-governor`: `FrameBudget` and `afterPresent`, one deadline ledger and one starvation policy. Hitch classes in the dossier: compile, upload, GC, sim catch-up, worker stall. This job owns the first two. `core/frameTaskScheduler.js` and `render/admissionSliceBudget.js` merge into the ledger: tasks declare a deadline class (BLOCKING, SOON, IDLE) and a cost estimate; the ledger runs them after present while time remains; BLOCKING work runs only behind the veil.
- Not a governor: no quality changes at runtime. It sequences work.
- Single-writer note: this job is the only writer of `src/core/frameTaskScheduler.js` (a render consumer); the sim lane writer must not edit that file.
- **Build:**
1. Implement the ledger in `src/core/frameTaskScheduler.js`.
2. Move the texture upload and geometry admission slices onto it; delete `admissionSliceBudget.js`.
3. Test with a synthetic task set: total per-frame time bounded, starved tasks eventually run.
- **Files:** src/core/frameTaskScheduler.js, src/render/admissionSliceBudget.js, src/render/liveGeometryAdmission.js, src/render/textureReadiness.js, src/render/renderer.js, test/frame-task-scheduler.test.mjs. **Lane:** render
- **Deletes:** admissionSliceBudget.js and per-module slice timers.
- **Done means on:** Always.
- **Check:** `node --test test/frame-task-scheduler.test.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-residency-fold
- **Wave:** 3
