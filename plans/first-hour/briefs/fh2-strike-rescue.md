# Catch a victim without resetting its motion

`fh2-strike-rescue` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Preserve the carried angular state when switching from free tumble to tether or field control. Release through the normal impulse path. Never restore stale velocity on cancellation.

**Files:** `src/systems/telekinesis.js`, `src/systems/tumbleStates.js`, `src/systems/tetherGameplay.js`, `test/strike-rescue.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Catch a spinning enemy, tow it and cut. Compare the exit vector to the actual motion at the cut.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
