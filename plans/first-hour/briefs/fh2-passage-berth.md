# The first dock accepts an ordinary imperfect approach

`fh2-passage-berth` · Risk 3 · 90 minutes · Player value 5/5

Make the ordinary five-beat opening survivable as a chain. Use the current onboarding and mission events. A hint may disappear, a mission may not. Keep control live, preserve optional flight and never grant credit for a step the pilot did not do.

## Build

Use the same berth position and relative closing speed for prompt and acceptance. A rejected approach gives one actionable correction and preserves target lock.

**Files:** `src/systems/dockingCorridor.js`, `src/systems/dockCollar.js`, `src/systems/onboarding.js`, `test/passage-berth.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Approach too fast, brake and try again without cycling lock. No false Dock prompt or repeated rejection at valid speed.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
