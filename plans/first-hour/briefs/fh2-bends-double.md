# A Coupler lets two enemies do the hauling

`fh2-bends-double` · Risk 3 · 90 minutes · Player value 5/5

Make the five base powers useful alone and surprising in combination. Work through normal command bindings, the shared impulse solver and the existing cooldowns. No combo lookup, bonus damage for a named trick or extra button.

## Build

Transfer the two active endpoints into the existing web on a completed coupling. Free the player's primary rope. Keep both velocities. Resolve one endpoint dying during transfer as a clean cut.

**Files:** `src/systems/lineHeads.js`, `src/combat/lineHeadBehaviors.js`, `src/combat/tetherWebs.js`, `src/systems/tetherGameplay.js`, `test/bends-double.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Join two pursuers and take a third on Rope. A disappearing endpoint cannot leave a phantom joint.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
