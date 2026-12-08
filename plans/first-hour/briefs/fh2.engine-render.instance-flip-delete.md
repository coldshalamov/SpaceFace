# fh2-engine-render-instance-flip-delete: The crowd-body switch and its branch are gone (part 1 of 3)

- **Player gets:** The renderer has one way to draw crowds; nothing can fall back to the slow path.
- **Feel / skill / environment:** Feel: none visible; steadier fights. Skill: none. Environment: none.
- **Design call:**
- Done means ON: delete `BODIES_LEAN_DEFAULT` (`leanBodies.js` 43), `leanBodiesEnabled`, the `fallbackKeys` route and the recording-proxy inference (replaced by the cooked table and the id column; keep a dev-only twin-build equality check per key). State from TARGET: bodies that stay per-entity by design are the closed list of `fh2-engine-render-resident-actor-templates`.
- Delete the batchers the layer absorbs: `rigidOpaqueBatch.js` (2,100), `rigidOpaqueBatchPolicy.js`, `rigidBatchShadowGate.js`, `opaqueMaterialBatch.js`, `compiledWorldDrawCommands.js` (rigid layout folded in), and the load-time hull merge `visualFactory.js` 456-640. `render-frame.del-rigid-batch` has a brief; run it here if it has not landed.
- Split in three because deleting about 5,000 lines in 90 minutes is not credible: part 1 (this) removes the `BODIES_LEAN_DEFAULT` flag, its env override and the non-instance crowd branch in renderer.js and adds the no-per-entity-meshes test; part 2 `fh2-engine-render-instance-flip-delete-batchers` deletes the rigid and opaque batchers; part 3 `fh2-engine-render-instance-flip-delete-hull-merge` merges the visualFactory hull code. Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Remove the flag and every `leanBodiesEnabled()` branch in `renderer.js`.
2. Delete the batchers and their tests.
3. Add `test/no-per-entity-crowd-meshes.test.mjs`: the layer's families have no per-entity mesh in a scene walk.
- **Files:** src/render/instanceLayer/leanBodies.js, src/render/instanceLayer/bodyArchetypes.js, src/render/renderer.js, test/no-per-entity-crowd-meshes.test.mjs (new). **Lane:** render
- **Deletes:** BODIES_LEAN_DEFAULT and the legacy per-entity crowd path; the batchers above.
- **Done means on:** There is no off.
- **Check:** `node --test test/instance-layer.test.mjs test/no-per-entity-crowd-meshes.test.mjs test/no-new-off-switches.test.mjs`; `node scripts/engine/instance-layer-bench.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-debris-wrecks, fh2-engine-render-instance-picking
- **Wave:** 4
