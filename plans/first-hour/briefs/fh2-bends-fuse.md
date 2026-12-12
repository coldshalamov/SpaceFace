# Detonate a mixed field on one clean beat

`fh2-bends-fuse` · Risk 3 · 90 minutes · Player value 5/5

Make the five base powers useful alone and surprising in combination. Work through normal command bindings, the shared impulse solver and the existing cooldowns. No combo lookup, bonus damage for a named trick or extra button.

## Build

Route one Shove intent to each owned armed bomb and sticky charge present at the start of the step. Drain in stable order. A child deployed by that blast cannot fire recursively.

**Files:** `src/systems/powerVerbs.js`, `src/systems/bombs.js`, `src/systems/impulseCharges.js`, `test/bends-fuse.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Drop a drifter, stick a heavy and pulse once. The enemy mine stays hostile and each owned device resolves once.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
