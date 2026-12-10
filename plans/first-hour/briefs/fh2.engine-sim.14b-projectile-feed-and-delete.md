# fh2-engine-sim-14b: Bolts draw straight from the table and the old bolt entity path is deleted

- **Player gets:** The bolts on screen look exactly the same; the god build's wall of shots is cheap to publish and draw.
- **Feel / skill / environment:** Feel: dense fire reads crisply and holds frame rate. Skill: you see your own stack working. Environment: ricochets off hall plates draw like any shot.
- **Design call:**
  - The presentation feed `collectWeaponVfxProjectiles` (laneSimulationService.js:965, allocates an object per bolt each worker turn when there is no liveStep; called at :2887 and :3445) is replaced by a column view the worker publishes into the existing pose-table/render-table slot. The engine-render area owns that table (fh2-engine-render-instance-pickups-bolts keeps bolts on the weapons presenter pool; fh2-engine-render-worker-single-publish keeps RTB2 only): this job supplies the column view and deletes the entity walk, and says in its report which presenter reads it.
  - Audio and combat listeners keep `projectile:hit`; the audio `_onHit` and weapon impact presenter edits (src/audio/audioSystem.js, src/render/vfx/weaponImpactVfx.js) moved out of this job into the render-lane job 14c, which runs right after. Delete the entity bolt classes from the projectile lane census (`entityIndex.projectiles` keeps missiles, torpedoes, mines and optic children), the scratch-column copy in physics, and the `flyBatch` entity gather. After this job there is one bolt system.
  - This is ONE branch and ONE PR (jobs 11, 12, 13, 14, 14b, 14c, one commit each); nothing merges before 14c, so jobs 11-13 are unmerged until then, not default-off code; the lead lands the PR with the plumbing merge. Seat devin-lane2 so the VM lane builds the branch.
- **Build:**
1. Column view into the render table; delete collectWeaponVfxProjectiles and its two call sites.
2. Delete the entity bolt path and scratch gather; git grep each deleted symbol and attach empty results.
3. Run the god-load bench (job 09) and put the counter rows (job 10) and the mean tick in the report. The audio and impact readers are job 14c; the PR is not merged until 14c lands on the branch.
- **Files:** src/runtime/laneSimulationService.js, src/core/projectileStore.js (created by job 11), src/core/physics.js, src/core/projectileFlight.js, src/systems/weapons.js. **Lane:** sim
- **Deletes:** The entity bolt path, entity-index membership for bolts, the scratch-column copy and collectWeaponVfxProjectiles.
- **Done means on:** Unmerged until 14c (one PR); then One bolt system, on, on the default route; the PR merges here. Rank cap 5 (fh2-feel-swarm-curve-26) depends on job 14c. No flag, no default-off switch.
- **Check:** node --test test/projectile-readers.test.mjs test/projectile-store.test.mjs; node scripts/bench-sim-fight.mjs --scene=swarm6 --load=god --profile on the T4; the lead re-records the lock after the PR. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-14b), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane2
- **Depends on:** fh2-engine-sim-14
- **Wave:** 2

## Bench slot (2026-12-09)

Performance slot 6b in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --load=god --profile (through game-lock); the number is the projectile rows and allocation per tick.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
