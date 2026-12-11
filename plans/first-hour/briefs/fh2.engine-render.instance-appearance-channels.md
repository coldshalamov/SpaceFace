# fh2-engine-render-instance-appearance-channels: Hit flash, tint, dissolve and status effects live on the instance, not on a cloned model

- **Player gets:** A struck ship flashes, a dying one dissolves, a frozen rock shows frost, all on instanced bodies.
- **Feel / skill / environment:** Feel: impact shows on the thing that was hit. Skill: you can read what your throw did. Environment: none.
- **Design call:**
- Rebuild.E critic 6: stage 2 cannot delete `hullHitFlash.js` outright. The flash feed (`vfx.js` 539, 4626, 11456) and `syncHullHitFlash` (`renderer.js` about 31390) still serve the player rig, bosses and resident actors. Keep `hullHitFlash` for the closed list of models; add the per-instance flash level to `instanceAppearance.js` driven by the event ring's IMPACT and DAMAGE records.
- Status effects read the archetype's part geometry and member matrix through `presented(id)`: `vfx/statusMatterVfx.js` (253, 353-360: it hides the effect when there is no model, so freeze, fire and shatter on rocks vanish otherwise), `vfx/combatContactVfx.js` (84), `vfx/kit/powerPlow.js` (122, 136, 191), `ui/threatHalo.js` (1802), `cameraWitness.js` (32, 194, 221).
- Screens file `src/ui/threatHalo.js` moves to `fh2-engine-render-instance-ui-adapters` (screens lane).
- Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. `instanceAppearance.js`: decaying per-member flash level, tint (instanceColor), dissolve on DYING, alpha on CLOAKED, glow from HULL.
2. Add `memberGeometry(id)` to the layer (parts and matrix) and move the six readers to it.
3. Tests for flash decay and status visibility on an instanced rock.
- **Files:** src/render/instanceLayer/instanceAppearance.js, src/render/instanceLayer/tableFeed.js, src/render/hullHitFlash.js, src/render/vfx/statusMatterVfx.js, src/render/vfx/combatContactVfx.js, src/render/vfx/kit/powerPlow.js, src/render/cameraWitness.js, test/instance-appearance.test.mjs (new). **Lane:** render
- **Deletes:** hullHitFlash.js clones for instanced bodies.
- **Done means on:** Any instanced body has all channels.
- **Check:** `node --test test/instance-appearance.test.mjs`; `node scripts/engine/world-stills.mjs` frozen-rock still.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-table-feed, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 2

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it. This job is in the early render chain (stage 5a): it runs on the render lane from day 1, beside the sim stage, and the rocks job is the go or no-go for the whole instance chain.

## Changed approach (R4, 12-11, binding)

The ship instance feed this brief assumed is gone. Live paths: rocks and debris draw through the one instance layer (`src/render/instanceLayer/instanceLayer.js`, fed by `feedFromPoseTable.js`; `asteroidInstancePool.js`, `tableFeed.js` and `leanBodies.js` are deleted). Ships draw per entity through `renderer.js` and `hullHitFlash.js`. There is exactly one path per family.

This job is the rocks-and-debris half. `instanceAppearance.js` already carries the channels (tint, glow, flash, dissolve, alpha) and `setMember(..., appearance)` writes them.
1. Feed them for instanced rocks and debris: flash level decays per member and is raised by IMPACT/DAMAGE records; tint and glow from the table; dissolve on DYING.
2. Status effects (freeze, fire, shatter) on a rock must show: `vfx/statusMatterVfx.js`, `combatContactVfx.js`, `kit/powerPlow.js` and `cameraWitness.js` read part geometry and the member matrix from the layer (add `memberGeometry(id)` there) instead of hiding when there is no model.
3. Test on an instanced rock through the live feed: flash decays, a frozen rock still gets its frost.
Do not touch `hullHitFlash.js` or ship drawing here; ships are `fh2-engine-render-instance-appearance-channels-ships`. No second feed, no second appearance store.
Check: `node --test test/instance-appearance.test.mjs test/instance-layer.test.mjs`; one world-stills frozen-rock still, opened.

## Live-path correction (12-11)

The renderer creates and synchronizes `createAsteroidInstancePool` / `syncAsteroidInstancePool` from `instanceLayer.js`. It does not import `feedFromPoseTable.js` or construct its generic `InstanceLayer`. Implement the rock appearance feed on the live pool submission and its existing per-entity records; do not wire a second pool merely to satisfy the earlier feed assumption. Preserve the live material and effect ownership, and cover the renderer-to-pool route in the test. Shader work needs the designated Sonnet builder.

2026-12-11: Renderer-to-pool verification is blocked at HEAD: renderer imports shipMayStepDown, absent from HEAD wholeShipLodPolicy; a separate in-flight edit supplies it.


2026-12-11: Renderer import seam is fixed; the live rock pool has only instanceMatrix/instanceColor and needs its appearance shader attributes wired by a Sonnet builder before the feed can land.

