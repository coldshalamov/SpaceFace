# Plumes stay seated when hulls pitch under thrust

`fh2-metal-pitch-plume-seat-alignment` · Risk 2 · 75 minutes · Player value 3/5

Industrial hulls have a job you can read in silhouette. Work in the active authored package for the named hull or family. Reuse the current material atlas, pivots and batches. No added hot-path traversals, variant compiles, collisions or markings over the Hitch nose art. Compare at play zoom.

## Build

Seat plume sockets from existing bodySockets during shipKit finalisation so pitch presentation rotates hull and exhaust together. This eliminates detached plume drift during hard pitch changes. If a hull variant lacks body sockets, keep authored drive pose from captureDrivePose rather than scanning children each presentation update.

**Files:** `src/render/shipPitchPresentation.js`, `src/render/thruster/bodySockets.js`, `src/render/ships/shipKit.js`, `test/metal-pitch-plume-seat-alignment.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In Adventure combat pitch test, dive and climb sharply under thrust and confirm plume roots remain attached at engine bells throughout motion.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
