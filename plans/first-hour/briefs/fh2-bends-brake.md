# Shove can save a load about to hit the berth

`fh2-bends-brake` · Risk 3 · 90 minutes · Player value 5/5

Make the five base powers useful alone and surprising in combination. Work through normal command bindings, the shared impulse solver and the existing cooldowns. No combo lookup, bonus damage for a named trick or extra button.

## Build

Resolve outward force at the load centre with real mass and tow tension. Count actual collision damage for fragile cargo. A near miss after a successful brake remains clean.

**Files:** `src/systems/fields.js`, `src/systems/tetherGameplay.js`, `src/systems/fragileCargo.js`, `src/core/physicsAuthority.js`, `test/bends-brake.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Get ahead of a runaway pod and pulse toward it. Brake in time and too late. Compare the cargo receipt.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
