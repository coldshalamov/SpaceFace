# A respec keeps the hardware you paid for

`fh2-inherit-respec` · Risk 3 · 90 minutes · Player value 5/5

Borrow in the Pit, own in Adventure. Resolve one catalogue id to actual stock, a working route and the active pilot's capped fitted rank. Keep the three milestone blueprints, Yard Chit and Saucer credential separate from learning about gear. No free stats, duplicate wallets or compulsory Swarm for ordinary progression.

## Build

Reset spent tree points through the current respec path. Preserve fitted ranks and pre-migration equivalents without crediting their old point costs twice. Explain the retained hardware in the return value.

**Files:** `src/systems/runSession.js`, `src/data/pilotAdventure.js`, `src/data/pilotTree.js`, `src/save/migrations.js`, `test/inherit-respec.test.mjs`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Load a legacy Long Reel pilot, respec twice and check reach, fee and remaining points.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
