# A hard glancing collision becomes a bank shot

`fh2-strike-skip` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Preserve tangential motion through the solved contact. Use the normal component for crush and bounce spending. Suppress only repeated manifold points from the same contact.

**Files:** `src/combat/impulseKernel.js`, `src/systems/collisionConsequences.js`, `src/systems/masslineImpacts.js`, `test/strike-skip.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Skim a rail into a second target. Count two distinct impacts and no wall buzz.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
