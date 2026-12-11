# fh2-engine-render-instance-table-feed-b: Instance layer culls and compacts the pose-only members

- **Player gets:** Rocks and debris owned by the instance layer cost nothing when off screen, so crowded sectors prepare faster.
- **Design call:** On top of slice (a) (pose-only feed, ownership flag), add per-frame visibility culling and compaction of the instance buffers for the owned families, in instanceLayer.js; keep the 300-member bench under 1 ms.
- **Files:** src/render/instanceLayer/instanceLayer.js, src/render/instanceLayer/tableFeed.js, test/instance-layer.test.mjs, scripts/engine/instance-layer-bench.mjs. **Lane:** render
- **Budget:** 60 minutes. **Seat:** terra. **Depends on:** fh2-engine-render-instance-table-feed

## Risk tier and checks

Tier 3. Focused tests via own-tree; no boot. Done when: test/instance-layer.test.mjs green and bench row under 1 ms at 300 members.
