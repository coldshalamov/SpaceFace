# A chunk keeps turning after the hull comes apart

`fh2-strike-rocks` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Give separated gameplay pieces parent linear motion plus the angular contribution at the seam. Split residual impulse by mass without creating net momentum. Ordinary loose ore stays asleep.

**Files:** `src/systems/hullFracture.js`, `src/systems/rockCore.js`, `src/core/physicsAuthority.js`, `test/strike-rocks.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Split a spinning hauler and a resting one. Compare centre-of-mass drift and avoid an idle chain reaction.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
