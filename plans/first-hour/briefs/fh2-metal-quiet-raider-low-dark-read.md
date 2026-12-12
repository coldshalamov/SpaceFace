# Quiet Raider reads lower and darker at distance

`fh2-metal-quiet-raider-low-dark-read` · Risk 2 · 75 minutes · Player value 3/5

Industrial hulls have a job you can read in silhouette. Work in the active authored package for the named hull or family. Reuse the current material atlas, pivots and batches. No added hot-path traversals, variant compiles, collisions or markings over the Hitch nose art. Compare at play zoom.

## Build

Lower Quiet Raider authored trim seats and darken its existing pbrHullMaterial accent via shipKit at build time, preserving authored hull geometry. This favours a squat silhouette over brighter raider markings. If fleet look inspection finds missing accent material, keep geometry unchanged and log nothing per frame.

**Files:** `src/render/ships/quietRaider.js`, `src/render/ships/shipKit.js`, `src/render/fleetLook.js`, `test/metal-quiet-raider-low-dark-read.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In Swarm first wave, view Quiet Raider from behind at combat range and confirm its low dark profile separates from brighter escorts.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
