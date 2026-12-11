# fh2-engine-render-micro-motion-offsets: Bank, tumble, recoil and engine heat are written as offsets any body can wear

- **Player gets:** Tumbling enemies end over end, recoil on gun fire and banking in turns still happen when the ship is an instance.
- **Feel / skill / environment:** Feel: ships move like machines. Skill: a hard hit visibly knocks a hull; the owner's bowling-ball tumble reads. Environment: none.
- **Design call:**
- Absorbs `render-frame.ship-micro-motion-channels` and `mine-engine-audits.pres-motion-channels-pose-offsets`. `shipMicroMotion.js` (`updateCraftMicroMotion`, `updateDeathSpiral`), `asteroidMotionPresentation.js`, `pickupMotionPresentation.js`, `ordnanceMotionPresentation.js`, `projectileMotionPresentation.js` stop writing Object3Ds. They fill a plain pose-offset record: hull offset, bank, pitch, yaw, mount yaw per mount, bell heat per nozzle, scale. The feed composes it into the member matrix and part locals; the player rig adapter applies the same record to its Object3D.
- Sim stays the sole writer of bank and pitch (`render-frame.ship-bank-pitch-single-writer`).
- **Build:**
1. Define `PoseOffsetRecord` in a new `src/render/instanceLayer/poseOffsets.js`.
2. Convert the five motion modules to fill it.
3. Player rig adapter applies the record.
4. Tests: the record composes to the same matrix as the old Object3D chain to 1e-6.
- **Files:** src/render/instanceLayer/poseOffsets.js (new), src/render/shipMicroMotion.js, src/render/asteroidMotionPresentation.js, src/render/pickupMotionPresentation.js, src/render/ordnanceMotionPresentation.js, src/render/projectileMotionPresentation.js, test/ship-micro-motion.test.mjs. **Lane:** render
- **Deletes:** Direct Object3D writes in the five modules.
- **Done means on:** Used by the player rig immediately; crowd ships in the next job.
- **Check:** `node --test test/ship-micro-motion.test.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-table-feed, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 2

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.

## Changed approach (R4, 12-11, binding)

The ship instance feed this brief assumed is gone. Rocks, pickups and debris draw through the one instance layer (`src/render/instanceLayer/instanceLayer.js` + `feedFromPoseTable.js`); ships draw per entity through `renderer.js`. One path per family.

This job is the rocks, pickups and ordnance half: `asteroidMotionPresentation.js`, `pickupMotionPresentation.js`, `ordnanceMotionPresentation.js`, `projectileMotionPresentation.js` stop writing Object3Ds and fill the plain `PoseOffsetRecord` (new `src/render/instanceLayer/poseOffsets.js`); the instance layer composes the record into the member matrix. Test: the record composes to the same matrix as the old Object3D chain to 1e-6, and a tumbling rock in the live layer shows it.
`shipMicroMotion.js` and the player rig are NOT in this job; they are `fh2-engine-render-micro-motion-offsets-ships`. Do not build a second pose path.
Check: `node --test test/pose-offsets.test.mjs test/instance-layer.test.mjs`.

## Live-path correction (12-11)

The renderer calls the four motion trackers on per-entity meshes, then synchronizes the rock pool from `instanceLayer.js`; it does not import `feedFromPoseTable.js` or construct the generic `InstanceLayer`. Credit chips also use `creditChipBatch.js`. Rework this job against those live submissions: preserve each family's actual ordinary-route draw and compose the same motion once in its owning submission, moving callers and removing superseded pose writes in the same change. Do not implement against the unused generic feed or introduce another draw path.

2026-12-11: Live renderer-to-pool verification is blocked at HEAD: renderer imports shipMayStepDown, absent from HEAD wholeShipLodPolicy; a separate in-flight edit supplies it.


## Slice order (12-11)

The asteroid motion and pool composition are fh2-engine-render-micro-motion-offsets-rocks. This remaining job covers pickup, ordnance and projectile motion after that slice, against their actual per-entity and credit-chip submissions; it must not recreate the rock path.


Projectile pose composition is fh2-engine-render-micro-motion-offsets-projectiles. This remaining job covers pickup and ordnance after that slice; the credit-chip batch remains the pickup's existing owner.


Ordnance pose composition is fh2-engine-render-micro-motion-offsets-ordnance. This remaining job covers pickup and its existing credit-chip batch after that slice.

