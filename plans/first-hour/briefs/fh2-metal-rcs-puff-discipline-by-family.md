# Steering puffs match each ship family character

`fh2-metal-rcs-puff-discipline-by-family` · Risk 2 · 75 minutes · Player value 3/5

Industrial hulls have a job you can read in silhouette. Work in the active authored package for the named hull or family. Reuse the current material atlas, pivots and batches. No added hot-path traversals, variant compiles, collisions or markings over the Hitch nose art. Compare at play zoom.

## Build

Retune RCS impulse envelopes per existing family recipe so light ships puff short and sharp while barges puff longer and softer. This expresses mass through steering breath instead of identical jets. If a recipe omits RCS timing, sampleImpulseEnvelope defaults apply without runtime recipe rebuilds during flight.

**Files:** `src/render/thruster/systems/rcsImpulse.js`, `src/render/rcsJets.js`, `src/render/thruster/recipes/familyRecipes.js`, `test/metal-rcs-puff-discipline-by-family.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In Adventure training drift, tap lateral steering in a light fighter then a barge and confirm puff length visibly reflects each ship mass.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
