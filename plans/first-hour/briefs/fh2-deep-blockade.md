# Park a dead frigate or swing it through the patrol

`fh2-deep-blockade` · Risk 3 · 90 minutes · Player value 4/5

Act IV, The Deep Reach. Let the pilot solve the same wrong weight they met on release, now with a shipyard's worth of momentum. Preserve the Empire Seed, the three marked Ash Cache objectives, the predated file and all five endings. The mission owner alone advances the beat.

## Build

Give the patrol wedge a deliberate opening around the marked frigate's broadside. A careful pilot parks it at Ash Cache. A brawler rides around the hulk and throws the wedge out of line. Keep the existing sling receipt valid.

**Files:** `src/story/campaign47a/deepReachBriefing.js`, `src/systems/missionStoryOps.js`, `src/systems/missionObjectiveOps.js`, `src/systems/missionSpawningOps.js`, `test/deep-blockade.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** fh2-deep-wake

## Done in play

Park, sling and swing in separate fixtures. Only the marked frigate settles the contract.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
