# Throw cover in front of a charging beam

`fh2-bends-screen` · Risk 3 · 90 minutes · Player value 5/5

Make the five base powers useful alone and surprising in combination. Work through normal command bindings, the shared impulse solver and the existing cooldowns. No combo lookup, bonus damage for a named trick or extra button.

## Build

Use current blocking geometry for a caught slab crossing an industrial beam. The slab absorbs the contact where the beam stops. Restore the beam past it on release or destruction.

**Files:** `src/systems/telekinesis.js`, `src/systems/combat.js`, `src/combat/lineOfSight.js`, `src/combat/industrialBeam.js`, `test/bends-screen.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Catch a slab, cross the beam and sling it at the emitter. No invisible cover on the next tick.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
