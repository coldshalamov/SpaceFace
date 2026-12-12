# A second hit can reverse a tumble

`fh2-strike-return` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Accumulate signed changes on the existing angular state. Opposite blows cancel spin. Keep a bounded disruption chain even under continuous fire. Use the new dominant impulse for credit.

**Files:** `src/systems/tumbleStates.js`, `src/combat/impulseKernel.js`, `src/systems/collisionConsequences.js`, `test/strike-return.test.mjs` **Lane:** sim

**Depends on:** fh2-strike-glance

## Done in play

Hit the spinning hull from the opposite side, then pepper it. It turns back, recovers and never gets stuck.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
