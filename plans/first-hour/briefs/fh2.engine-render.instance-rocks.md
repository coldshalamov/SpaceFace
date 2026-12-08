# fh2-engine-render-instance-rocks: Rocks and field dressing draw as instances

- **Player gets:** Hundreds of rocks fill an arena and still fly at full frame rate, each with its own face and ore.
- **Feel / skill / environment:** Feel: the room is full of mass. Skill: choose the right rock from a crowd. Environment: rocks are the weapon, so many of them must be cheap.
- **Design call:**
- Absorbs `render-frame.bodies-rocks`, `rc.rocks-surface` (the one triplanar program), `ovh.instance-rocks-pickups-wrecks` (rocks part) and `asteroidInstancePool.js`. The 5 displacement variants share one icosphere LOD0, vertex displacement, the 36-triangle far hull from `render-frame.cook-lods`, and ore kind in instanceColor.
- Per-rock radius is the instance scale. The pool's per-rock view and shadow culling moves into the feed.
- Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Register one archetype per variant from the cooked table; map `asteroid` rows to it in `tableFeed`.
2. Delete `asteroidInstancePool.js` after the feed draws every rock; field dressing registers as static members at sector load.
3. Delete per-entity rock Object3D creation in `visualFactory.js`.
- **Files:** src/render/asteroidInstancePool.js, src/render/instanceLayer/bodyArchetypes.js, src/render/instanceLayer/tableFeed.js, src/render/visualFactory.js, src/render/rockSurfaceLibrary.js, src/render/renderer.js, test/asteroid-instance-structure.test.mjs. **Lane:** render
- **Deletes:** asteroidInstancePool.js, the per-entity rock mesh path.
- **Done means on:** Every arena and sector draws rocks this way.
- **Check:** `node --test test/instance-layer.test.mjs`; `node scripts/engine/world-stills.mjs` Foundry round-12 still, open the PNG.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-table-feed, fh2-engine-render-instance-appearance-channels
- **Wave:** 2
