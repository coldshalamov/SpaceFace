# The Compost Run offers two ways past the nest

`fh2-bond-compost` · Risk 3 · 90 minutes · Player value 4/5

Act II, The Cinder Board. The organism colonises dead material. A recovered filament seated in a salvaged part responds to load. Alien hardware translates that response into control. Use existing pilot grants and ecology knowledge. The player keeps the helm and every base power.

## Build

Route the convoy around a vibrating shell. Let a quiet tow slip it by or a noisy decoy draw the existing fauna off the line. Resolve delivery against the actual tow, independent of kills.

**Files:** `src/missions/compostRoute.js`, `src/systems/missionStoryOps.js`, `src/systems/alienEcology.js`, `src/story/campaign47a/embodiedMissions.js`, `test/bond-compost.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Deliver quietly and with a decoy. Both leave the existing mark sequence in order.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
