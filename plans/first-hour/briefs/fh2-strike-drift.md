# A hard throw coasts past the throwing ship

`fh2-strike-drift` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Keep uncontrolled flight through the earned ballistic interval. Let gravity, rope and impacts still act. Separate the end of steering disruption from cancellation of velocity. No automatic stop at timeout.

**Files:** `src/systems/tumbleStates.js`, `src/combat/tumbleStatus.js`, `src/combat/impulseKernel.js`, `src/core/physicsAuthority.js`, `test/strike-drift.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Throw into empty space and then a wall. Compare drift through recovery and actual rebound. A recovering fighter must eventually steer.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
