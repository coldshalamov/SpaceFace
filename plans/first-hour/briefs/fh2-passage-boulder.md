# Recover a dropped heavy without a sector reset

`fh2-passage-boulder` · Risk 3 · 90 minutes · Player value 5/5

Make the ordinary five-beat opening survivable as a chain. Use the current onboarding and mission events. A hint may disappear, a mission may not. Keep control live, preserve optional flight and never grant credit for a step the pilot did not do.

## Build

Keep the pinned boulder's id through unlatch. Update the destination from its current position. Reissue only after proven destruction or irreversible departure, retiring the previous objective.

**Files:** `src/systems/firstHaulProtection.js`, `src/systems/missionObjectiveOps.js`, `src/systems/missionSpawningOps.js`, `src/missions/starterWorkday.js`, `test/passage-boulder.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Release too early and chase it. Then destroy it. Each path leaves exactly one valid delivery.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
