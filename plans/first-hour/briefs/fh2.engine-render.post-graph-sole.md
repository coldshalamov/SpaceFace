# fh2-engine-render-post-graph-sole: The render graph is the ONE post pipeline; the bloom/native/composite routes are deleted

- **Player gets:** One picture path in every fight, Helios and the asteroid work screen: the same look as today, with no second post route to drift (built-but-off row 12).
- **Design call:** 3d78d86a401 gave the graph its own slow-time mask. Now: make the graph the only post route in renderer.js and bloom.js (the wrapper selector and preset-dependent routes go), move the asteroid work screen and any remaining wrapper consumers onto the graph, delete the bloom/native/composite route code and their settings branches, and fix or rewrite the tests that pinned the old routes (including the bloom-packed-hdr RGBFormat assertion if it pins the dead route). Equal GPU speed (13.91 vs 13.93 ms) is the reason to delete the bloom route. Do not run the GPU bench (capture backpressure errors).
- **Files:** src/render/bloom.js, src/render/post/spaceRenderGraph.js, src/render/renderer.js, src/ui/asteroid/asteroidRenderer3d.js, src/render/AGENTS.md, test/space-render-graph-gpu.test.mjs, test/bloom-packed-hdr.test.mjs, test/slow-time-mask.test.mjs. **Lane:** render
- **Deletes:** bloom route, native route, composite wrapper selector.
- **Budget:** 90 minutes. **Seat:** terra
- **Depends on:** fh2-engine-render-post-graph-default
- **Wave:** 2 (performance stage 7)

## Risk tier and checks

Tier 2. Focused graph/bloom/slow-time tests through own-tree; one world-still (Foundry) opened and looked at after.

## Done when

- git grep finds no second post route; the graph is built on the default launch; asteroid work screen and slow-time still draw.
