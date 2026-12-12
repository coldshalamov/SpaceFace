# Reacquire the first loose rock without restarting

`fh2-passage-rope` · Risk 3 · 90 minutes · Player value 5/5

Make the ordinary five-beat opening survivable as a chain. Use the current onboarding and mission events. A hint may disappear, a mission may not. Keep control live, preserve optional flight and never grant credit for a step the pilot did not do.

## Build

If the nominated practice mass breaks or leaves reach before latch, retarget a reachable unclaimed mass along the route. Keep protected 47-A custody separate.

**Files:** `src/systems/onboarding.js`, `src/onboarding/rescueOpening.js`, `src/systems/missionSpawningOps.js`, `test/passage-rope.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Shoot the first rock, latch a second and progress once without duplicating the story sample.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
