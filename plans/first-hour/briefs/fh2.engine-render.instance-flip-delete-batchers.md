# fh2-engine-render-instance-flip-delete-batchers: The old rigid and opaque batchers are deleted

- **Player gets:** No visible change; the crowd draws only through the instance layer, with thousands fewer lines to compile.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Part 2 of 3 of the flip delete. After part 1 nothing calls these files: delete `rigidOpaqueBatch.js`, `rigidOpaqueBatchPolicy.js`, `rigidBatchShadowGate.js`, `opaqueMaterialBatch.js`, `compiledWorldDrawCommands.js` and every import of them in `renderer.js`; confirm with `git grep` before each file. Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Delete each file and its imports; `git grep` the exported names.
2. Delete tests that pinned the batchers; rewrite any that pinned a draw count with the instance-layer rule in the message.
3. Run the look gate stills and open both.
- **Files:** src/render/rigidOpaqueBatch.js, src/render/rigidOpaqueBatchPolicy.js, src/render/rigidBatchShadowGate.js, src/render/opaqueMaterialBatch.js, src/render/compiledWorldDrawCommands.js, src/render/renderer.js, test/no-per-entity-crowd-meshes.test.mjs. **Lane:** render
- **Deletes:** The rigid and opaque batchers.
- **Done means on:** Always; the only crowd draw route.
- **Check:** `node --test test/no-per-entity-crowd-meshes.test.mjs test/lean-bodies-archetypes.test.mjs`; the look-gate stills opened by eye.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-flip-delete
- **Wave:** 4
