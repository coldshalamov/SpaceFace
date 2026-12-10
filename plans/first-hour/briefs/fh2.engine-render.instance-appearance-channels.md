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
