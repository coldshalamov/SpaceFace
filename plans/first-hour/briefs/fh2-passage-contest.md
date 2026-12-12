# Losing the first tug still leads to Helios

`fh2-passage-contest` · Risk 3 · 90 minutes · Player value 5/5

Make the ordinary five-beat opening survivable as a chain. Use the current onboarding and mission events. A hint may disappear, a mission may not. Keep control live, preserve optional flight and never grant credit for a step the pilot did not do.

## Build

Resolve the sample's actual custody at contest end. A loss issues a recovery lead with a destination and leaves the dock route open. Never report delivery when the raider escaped.

**Files:** `src/systems/onboarding.js`, `src/systems/missionStoryOps.js`, `src/systems/missionObjectiveOps.js`, `src/data/scenarios/47aLiveScene.js`, `test/passage-contest.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Lose the sample, leave and come back. Retrieve it through the live mission without starting another tutorial.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
