# Wasp trim glow stays readable without blooming white

`fh2-metal-wasp-trim-emission-calibration` · Risk 2 · 75 minutes · Player value 3/5

Industrial hulls have a job you can read in silhouette. Work in the active authored package for the named hull or family. Reuse the current material atlas, pivots and batches. No added hot-path traversals, variant compiles, collisions or markings over the Hitch nose art. Compare at play zoom.

## Build

Calibrate Wasp trim emission through existing calibrateWaspTrimEmission and materialLibrary roles at build time, capping intensity so trim stays coloured. This preserves hue identity over raw brightness. If asset calibration data is absent, fall back to authored material unchanged instead of raising emissive globally.

**Files:** `src/render/waspTrimEmission.js`, `src/render/ships/shipKit.js`, `src/render/materialLibrary.js`, `test/metal-wasp-trim-emission-calibration.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In dark Adventure sector, fly beside a Wasp trim ship and confirm its edges glow in colour without washing out hull markings.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
