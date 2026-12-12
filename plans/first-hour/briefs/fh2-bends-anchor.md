# Pin a pivot in the middle of a fast sling

`fh2-bends-anchor` · Risk 3 · 90 minutes · Player value 5/5

Make the five base powers useful alone and surprising in combination. Work through normal command bindings, the shared impulse solver and the existing cooldowns. No combo lookup, bonus damage for a named trick or extra button.

## Build

Allow a released Pin to take the ordinary Rope selection immediately on anchoring. A taut rope still belongs to its original body until the pilot cuts. Preserve current momentum when taking the new pivot.

**Files:** `src/systems/massSeed.js`, `src/systems/tetherGameplay.js`, `src/systems/masslineControlLaw.js`, `test/bends-anchor.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Cut from a heavy, pin open space and rope it without a stop or automatic relatch.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
