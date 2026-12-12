# fh2-engine-render-micro-motion-offsets-ships: Ship bank, tumble, recoil and engine heat as pose offsets

- **Player gets:** Tumbling enemies end over end, recoil on gun fire and banking in turns, unchanged, from one offset record.
- **Design call:** `shipMicroMotion.js` (`updateCraftMicroMotion`, `updateDeathSpiral`) stops writing Object3Ds directly and fills the `PoseOffsetRecord` from `instanceLayer/poseOffsets.js` (made by the rocks half); the per-entity ship path in `renderer.js` applies the record to the ship's Object3D chain. Sim stays sole writer of bank and pitch. No ship instance feed.
- **Depends on:** fh2-engine-render-micro-motion-offsets.
- **Check:** `node --test test/ship-micro-motion.test.mjs`: record composes to the old chain to 1e-6.
- **Budget:** 80 minutes. Tier 3.

**Files:** `src/render/shipMicroMotion.js`, `src/render/instanceLayer/poseOffsets.js`, `src/render/renderer.js`, `test/ship-micro-motion.test.mjs` **Lane:** render
