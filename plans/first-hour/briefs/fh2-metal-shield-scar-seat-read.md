# Shield hits scar where bolts actually strike

`fh2-metal-shield-scar-seat-read` · Risk 2 · 75 minutes · Player value 3/5

Industrial hulls have a job you can read in silhouette. Work in the active authored package for the named hull or family. Reuse the current material atlas, pivots and batches. No added hot-path traversals, variant compiles, collisions or markings over the Hitch nose art. Compare at play zoom.

## Build

Seat shield contact marks from existing scarSeats onto shieldBubblePresentation shell points chosen at impact event ingestion. This makes defended hulls show directional pressure instead of generic glow pulses. If shell point is outside authored radius, clamp mark to nearest shell point without allocating new impact geometry.

**Files:** `src/render/weapons/shieldBubblePresentation.js`, `src/render/weapons/scarSeats.js`, `src/render/ships/shipKit.js`, `test/metal-shield-scar-seat-read.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In Adventure patrol fight, hold shield against one sided fire and confirm bright contact scars cluster on struck side before shield collapses.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
