# A spinning ship carries its gun and cable with it

`fh2-visceral-pivot` · Risk 2 · 75 minutes · Player value 5/5

Turn a solved impulse into a legible end-over-end roll on a flat gameplay plane. Use the existing transform and presentation owners. Keep the hit footprint, nose convention, weapon sockets and shadow truthful. No camera roll or global shake. Inspect this in motion.

## Build

Apply the same local orientation to exhaust, muzzle and rope sockets in the presented transform. Anchor the aim marker at the physical centre. No child tree scans.

The [pose resolver](../../../src/render/shipPitchPresentation.js) shares the flip with the [visible fighter](../../../src/render/representativeCombatActors.js). Set the hull's bank and pitch before [mounts and local movement](../../../src/render/shipMicroMotion.js) use them. The [Rope](../../../src/render/vfx/handlers/shared.js) and [jets](../../../src/render/vfx/presentedSockets.js) already read the mount. Preserve the worker's two angle samples and leave the collision centre on the flight plane.

**Depends on:** fh2-visceral-axis

## Done in play

Roll through half a turn under tension. No detached flame or cable crosses empty space.

The [moving test](../../../test/pilot-pitch-picture.test.mjs) sends a Wasp through a fresh combat row and a Three hull every frame. Check the tip with reduced motion, the drive-disabled drift, recovery to flight, and the winch end against the actual mount through a half flip. The [Rope timing test](../../../test/picture-rope.test.mjs) checks the two samples and the cut. In the shared game session watch a throw from the front of the pack through the next opening.
