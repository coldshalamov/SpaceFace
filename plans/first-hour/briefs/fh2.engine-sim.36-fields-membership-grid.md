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

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Depends on csrGrid (arrives with a1) only, not the AI deletion chain. Fields use csrGrid; no second grid.
- **Depends on (current):** fh2-engine-sim-a1-land-pr1365-grid

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): fields row (1.14 ms), best of 3.
- Target: At most 0.4 ms.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Changed approach

Reverted 12-10 (3b840e3ae3e): codex built the grid (b87a5f1f681) but the one swarm12 profile read fields 2.70 ms/step against the 1.14 reference (target 0.4), membership row 1.26 ms, and 47-A plus swarm-r12-tape hashes moved. Fields membership still pays per-body distance tests over the grid's gather; do the per-cell batch (whole cell resolved once, bodies pre-sorted by id) inside fieldStepAccelerator so the row drops, and only land when the profile row is below 1.14.
