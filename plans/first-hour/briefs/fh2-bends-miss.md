# An interrupted cast leaves the room in motion

`fh2-bends-miss` · Risk 3 · 90 minutes · Player value 5/5

Make the five base powers useful alone and surprising in combination. Work through normal command bindings, the shared impulse solver and the existing cooldowns. No combo lookup, bonus damage for a named trick or extra button.

## Build

On loss of a boxed body remove only that grip. Preserve surviving positions and inherited velocity. Release time dilation if the last grip dies. No restoring a cached pre-cast world.

**Files:** `src/systems/telekinesis.js`, `src/systems/tumbleStates.js`, `src/systems/fields.js`, `test/bends-miss.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Lose the centre ship to a bullet midway through a drag. Throw the two survivors and verify ordinary time resumes.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
