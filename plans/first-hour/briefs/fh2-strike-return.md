# A second hit can reverse a tumble

`fh2-strike-return` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Keep the signed yaw already covered by test/tumble-anim-1.test.mjs, including equal opposite wing strikes in one tick. The missing case is a later counterhit on a spinning target. Carry the measured angular velocity into the new contact, including a reversal during stabilization. Keep the existing five-second chain ceiling and credit the new dominant impulse once. Never add an extra torque to the point impulse that already reached the physics body.

**Files:** `src/systems/tumbleStates.js`, `src/combat/impulseKernel.js`, `src/systems/collisionConsequences.js`, `test/strike-return.test.mjs` **Lane:** sim

**Depends on:** fh2-strike-glance

## Done in play

Hit the spinning hull from the opposite side, then pepper it. It turns back, recovers and never gets stuck.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
