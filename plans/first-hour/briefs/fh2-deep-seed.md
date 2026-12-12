# Pick where your Empire Seed can actually work

`fh2-deep-seed` · Risk 3 · 90 minutes · Player value 4/5

Act IV, The Deep Reach. Let the pilot solve the same wrong weight they met on release, now with a shipyard's worth of momentum. Preserve the Empire Seed, the three marked Ash Cache objectives, the predated file and all five endings. The mission owner alone advances the beat.

## Build

Place the first viable footprint beside usable stock with a clear launch lane. Show the approach before commit and allow moving the preview. Existing installations remain valid.

**Files:** `src/systems/outpostOperations.js`, `src/systems/siteSurvey.js`, `src/systems/missionStoryOps.js`, `src/ui/asteroid/industryPlanner.js`, `test/deep-seed.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Choose a crowded site, cancel, move the preview and deploy. Exactly one seed is consumed.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
