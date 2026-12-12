# Smuggle the evidence past the last inspection

`fh2-deep-evidence` · Risk 3 · 90 minutes · Player value 4/5

Act IV, The Deep Reach. Let the pilot solve the same wrong weight they met on release, now with a shipyard's worth of momentum. Preserve the Empire Seed, the three marked Ash Cache objectives, the predated file and all five endings. The mission owner alone advances the beat.

## Build

Stage the evidence core behind a moving scan lane. Let the pilot tow it under cover or release it through the opening into the receiving berth. Keep the core id stable when a patrol interrupts.

**Files:** `src/systems/missionStoryOps.js`, `src/systems/missionSpawningOps.js`, `src/systems/cargoCustody.js`, `src/story/campaign47a/deepReachBriefing.js`, `test/deep-evidence.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** fh2-deep-wake

## Done in play

Recover a dropped core, sling it into the berth and find one custody receipt. A random pod never qualifies.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
