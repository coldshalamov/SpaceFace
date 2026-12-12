# Roll around the wing the shot actually caught

`fh2-visceral-axis` · Risk 2 · 75 minutes · Player value 5/5

Turn a solved impulse into a legible end-over-end roll on a flat gameplay plane. Use the existing transform and presentation owners. Keep the hit footprint, nose convention, weapon sockets and shadow truthful. No camera roll or global shake. Inspect this in motion.

## Build

Map the signed impulse axis into local pitch and roll using the existing presented orientation. Use a continuous phase from the authored entry sample. Do not spin a flat sprite in yaw or integrate a second sim.

**Files:** `src/render/shipMicroMotion.js`, `src/render/shipPitchPresentation.js`, `src/render/instanceLayer/poseOffsets.js`, `src/combat/tumbleStatus.js`, `test/visceral-axis.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Hit left then right at equal speed. In the roll the underside becomes visible and both spins have opposite handedness.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
