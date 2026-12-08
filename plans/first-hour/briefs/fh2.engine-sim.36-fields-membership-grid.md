# fh2-engine-sim-36: Force fields ask a grid who is inside instead of testing every body

- **Player gets:** Gravity wells, pylons and the hall's force fields cost less as the room fills.
- **Feel / skill / environment:** Feel: fields stay punchy in a crowd. Skill: using fields as weapons (throw an enemy into a well) scales with big builds. Environment: the hall's fields and totems.
- **Design call:**
  - plans/first-hour/briefs/rebuild.C-system-schedule.md critic fix 1: fields (0.945 ms: forces .367, members .312) cannot be answered by a type or tag census; membership is spatial (fieldStepAccelerator.js:1145-1200 calls `helpers.queryRadius` and runs per-field distance tests). The structure TARGET names for this is the per-step grid: `src/core/csrGrid.js` (counting-sort grid over typed columns, arrived with PR 1365 for AI, 160 WU cells). Rebuild it once per step from the pose columns, serve `queryRadius` for fields, mines and the projectile broadphase from it, and move the first readers off `spatialHash.js` (the other readers move under F2-GRID later; the converge queue owns that).
  - Critic fix 2: do NOT cache the tether preview, stunt scans, or fields `_publish` on change keys (they move every tick). Pose-history writers read the I54 pose ring at emission; this job only changes how candidates are found.
  - Plays the same: candidate sets identical, iteration ascending by body id.
- **Build:**
1. Add the grid build to the step prelude (once per step) behind the existing query API; fields use it.
2. Test: queryRadius results equal the old helper on 1,000 random queries; fields forces unchanged on the 47-A fixture.
- **Files:** src/core/csrGrid.js (from fh2-engine-sim-16b), src/core/spatialQuery.js, src/core/fields/fieldStepAccelerator.js, src/systems/fields.js, test/fields-grid-membership.test.mjs (new). **Lane:** sim
- **Deletes:** The hash-bucket queryRadius for fields.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/fields-grid-membership.test.mjs; lock into a private dir; the lead re-records. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-36), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-16b, fh2-engine-sim-28b, fh2-engine-sim-22b
- **Wave:** 3
