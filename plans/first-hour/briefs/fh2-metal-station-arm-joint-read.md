# Station arms show clear working joints

`fh2-metal-station-arm-joint-read` · Risk 2 · 75 minutes · Player value 3/5

Industrial hulls have a job you can read in silhouette. Work in the active authored package for the named hull or family. Reuse the current material atlas, pivots and batches. No added hot-path traversals, variant compiles, collisions or markings over the Hitch nose art. Compare at play zoom.

## Build

Expose station arm joint motion from existing resolveStationArmPose through machine visuals so pivots catch light and pause at authored extremes. This emphasises hinged machinery over smooth floating arms. If arm articulation kind is unknown, hold arm at rest pose rather than interpolating toward a guessed bearing.

**Files:** `src/render/infrastructureMotion.js`, `src/render/machineVisuals.js`, `src/render/dockingCradle.js`, `test/metal-station-arm-joint-read.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In Adventure docking approach, watch a station arm swing a cargo pod aside and confirm its elbow joint pauses visibly before carrying load onward.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
