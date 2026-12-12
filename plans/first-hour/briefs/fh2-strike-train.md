# The first victim can knock the second into the third

`fh2-strike-train` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Carry causal credit onto the struck hull only when the solved transfer launches it. Keep the original expiry and diminishing energy. A resting pile cannot rearm itself.

**Files:** `src/combat/impulseKernel.js`, `src/systems/collisionConsequences.js`, `src/combat/killCausality.js`, `test/strike-train.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Launch a Wasp through two ships. Credit the actual terminal hit once and let a stationary pack stay quiet.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
