# fh2-engine-render-instance-table-feed-a1: The rock pool is folded into the instance layer and deleted

- **Player gets:** One system draws instanced rocks (culled, compacted); the second rock renderer is gone.
- **Design call (lead, 12-11):** Part 2 of the lead-approved (a0)/(a1) plan. After a0, rocks are fed to asteroidInstancePool from the render table. Now move the pool's draw, cull and compaction into `instanceLayer.js`, move every caller in `renderer.js` over, and delete `asteroidInstancePool.js`. There is never a double render: one system draws instanced rocks at every commit.
- **Files:** src/render/asteroidInstancePool.js (deleted), src/render/instanceLayer/instanceLayer.js, src/render/instanceLayer/tableFeed.js, src/render/renderer.js, test/instance-layer.test.mjs (plus tests that import the pool: move them).
- **Done when:** the pool file is gone, no importer is left, rocks still draw instanced in Foundry and Helios (one world-still, opened), culling behaviour kept.
- **Depends on:** fh2-engine-render-instance-table-feed (a0). **Budget:** 90 minutes. **Tier:** 3.
