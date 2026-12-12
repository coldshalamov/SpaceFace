# Keep direction and impact with reduced motion

`fh2-visceral-comfort` · Risk 2 · 75 minutes · Player value 5/5

Turn a solved impulse into a legible end-over-end roll on a flat gameplay plane. Use the existing transform and presentation owners. Keep the hit footprint, nose convention, weapon sockets and shadow truthful. No camera roll or global shake. Inspect this in motion.

## Build

With reduced motion use one restrained lean, a directional flash and clear recovery jets. Keep translation and hit timing identical. Use the game's setting for every path.

**Files:** `src/render/shipMicroMotion.js`, `src/render/shipPitchPresentation.js`, `src/render/hullHitFlash.js`, `test/visceral-comfort.test.mjs` **Lane:** render

**Depends on:** fh2-visceral-axis

## Done in play

Toggle Motion between throws. Contact, recovery and aim agree while sustained roll is suppressed.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
