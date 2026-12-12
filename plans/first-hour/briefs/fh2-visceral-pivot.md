# A spinning ship carries its gun and cable with it

`fh2-visceral-pivot` · Risk 2 · 75 minutes · Player value 5/5

Turn a solved impulse into a legible end-over-end roll on a flat gameplay plane. Use the existing transform and presentation owners. Keep the hit footprint, nose convention, weapon sockets and shadow truthful. No camera roll or global shake. Inspect this in motion.

## Build

Apply the same local orientation to exhaust, muzzle and rope sockets in the presented transform. Anchor the aim marker at the physical centre. No child tree scans.

**Files:** `src/render/thruster/bodySockets.js`, `src/render/masslinePresentation.js`, `src/render/shipMicroMotion.js`, `src/render/lineHardware.js`, `test/visceral-pivot.test.mjs` **Lane:** render

**Depends on:** fh2-visceral-axis

## Done in play

Roll through half a turn under tension. No detached flame or cable crosses empty space.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
