# A stuck charge makes a ship a timed cue ball

`fh2-carry-charge` · Risk 3 · 90 minutes · Player value 5/5

Rope, mind and gun should speak the same physical language. Apply a trait because a body was actually launched. Use the existing active pilot boundary, damage packets and carry expiry. Keep ordinary bumps quiet. Never transfer Swarm currency or run rank into Adventure.

## Build

Use delivered launch-class impulse on the attached host to stamp carry when the player's charge detonates. Neighbour splash keeps normal damage. A destroyed host cannot stamp its replacement.

**Files:** `src/systems/impulseCharges.js`, `src/systems/collisionConsequences.js`, `src/combat/impulseKernel.js`, `test/carry-charge.test.mjs` **Lane:** sim

**Depends on:** fh2-carry-fitted

## Done in play

Stick a pursuer, pass it and Shove. Watch the launch ignite a downstream target while incidental splash stays ordinary.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
