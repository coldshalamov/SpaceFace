# Apron floodlights light ships without hiding night detail

`fh2-metal-apron-floodlight-pool-discipline` · Risk 2 · 75 minutes · Player value 3/5

Industrial hulls have a job you can read in silhouette. Work in the active authored package for the named hull or family. Reuse the current material atlas, pivots and batches. No added hot-path traversals, variant compiles, collisions or markings over the Hitch nose art. Compare at play zoom.

## Build

Retune existing apron floodlight placement and pool priority so docked ships keep modelled shading instead of flat white wash. This favours sculpted hull lighting over maximum brightness. If pool points are exhausted by combat effects, floodlights dim predictably rather than stealing lights mid frame causing pops.

**Files:** `src/render/apronFloodlights.js`, `src/render/dynamicLightPool.js`, `src/render/nocturne/headlightSources.js`, `test/metal-apron-floodlight-pool-discipline.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In Adventure night docking, park under apron floodlights and confirm hull panels keep shadowed edges while berth markings remain clearly readable below.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
