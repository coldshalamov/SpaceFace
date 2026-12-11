# fh2-engine-render-micro-motion-offsets-rocks: asteroid motion uses a pose record

- **Player gets:** Rocks keep their tumble, impact shudder, materialization and fracture motion on the ordinary instanced and source-leaf draws, without the tracker directly posing the leaf.
- **Build:** Extract the rock tracker's pose result into the shared pose-offset record. Compose it once in the live asteroid pool submission; source-leaf fallback and fracture veins must use that same pose. Preserve the live renderer's event and lifetime ownership. No second pool or per-frame allocation. Move the live caller, and remove the superseded pose writes from the tracker.
- **Files:** src/render/instanceLayer/poseOffsets.js, src/render/instanceLayer/instanceLayer.js, src/render/asteroidMotionPresentation.js, src/render/renderer.js, test/asteroid-motion-presentation.test.mjs, test/pose-offsets.test.mjs, test/instance-layer.test.mjs.
- **Done means on:** An ordinary rendered rock, including pool admission fallback, uses the same motion record. A worked rock retains its fracture veins.
- **Check:** Focused asteroid and instance tests through the real feed, a matrix-equivalence test, and a world-still opened by eye. Tier 3. Budget 90 minutes.
- **Depends on:** fh2-engine-render-instance-table-feed-a1, fh2-perf-frame-bench, fh2-perf-main-lane-bench.
