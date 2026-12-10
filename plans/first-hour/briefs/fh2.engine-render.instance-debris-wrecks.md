# fh2-engine-render-instance-debris-wrecks: Wrecks, debris and aftermath draw as instances, authored parts included

- **Player gets:** The wreck field after a fight stays dense and sharp and costs nothing to keep.
- **Feel / skill / environment:** Feel: the room remembers the fight. Skill: wrecks are ammunition, easy to pick. Environment: the room fills with mass you made.
- **Design call:**
- Absorbs `render-frame.bodies-debris-wrecks`. Also (critic 8) `partsLibrary.js` runs its own pool for authored GLB parts (`allocateInstance` about 18253, `createInstanceChunk` 18408, meshes named `GLTFKit_InstancePool_*`). Move authored parts onto the layer, then delete the pool and only then `instanceChunkSubmitPolicy.js` and `materialBatchKey.js` (they hold shadow-radius policy and batch keys, not dead imports).
- Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Register debris, wreck and aftermath archetypes from the cooked table.
2. Move the authored part pool callers to the layer; carry the shadow-caster radius policy over to `instanceLayer.js`.
3. Delete the pool, then the two modules.
- **Files:** src/render/partsLibrary.js, src/render/instanceChunkSubmitPolicy.js, src/render/materialBatchKey.js, src/render/instanceLayer/instanceLayer.js, src/render/instanceLayer/tableFeed.js, src/render/renderer.js. **Lane:** render
- **Deletes:** The GLTFKit instance pool, instanceChunkSubmitPolicy, materialBatchKey.
- **Done means on:** Every wreck and debris body.
- **Check:** `node --test test/instance-layer.test.mjs`; `npm run -s check:assets:live` re-pointed or deleted in the same change.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-pickups-bolts, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 3

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
