# fh2-engine-render-instance-flip-delete-hull-merge: visualFactory hull code merged into the one archetype builder

- **Player gets:** No visible change; one place builds a hull look.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: the keep list holds: authored tints and lit identity trims survive.
- **Design call:**
- Part 3 of 3. Move the per-entity hull building in `visualFactory.js` onto the archetype builder in `bodyArchetypes.js`; delete the duplicated hull code. As the last `renderer.js` writer of the chain, also remove the renderer imports of `persistentSubmitLanes.js`, `trailTexture.js`, `masslineReleaseArc.js` and `foundryVisualReservePlan.js` so `render-dead-delete` can delete those files. Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Merge the hull build paths; keep tint and trim as instance channels.
2. Remove the four renderer.js imports named above.
3. Run the look gate and open the PNGs; if the trim changed, fix before committing.
- **Files:** src/render/visualFactory.js, src/render/instanceLayer/bodyArchetypes.js, src/render/renderer.js, test/lean-bodies-archetypes.test.mjs. **Lane:** render
- **Deletes:** The duplicated hull code in visualFactory.js.
- **Done means on:** Always.
- **Check:** `node --test test/lean-bodies-archetypes.test.mjs`; look-gate stills opened by eye.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-flip-delete-batchers
- **Wave:** 4
