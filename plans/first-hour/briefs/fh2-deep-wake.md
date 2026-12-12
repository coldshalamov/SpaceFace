# The filament points into the last gravity shear

`fh2-deep-wake` · Risk 3 · 90 minutes · Player value 4/5

Act IV, The Deep Reach. Let the pilot solve the same wrong weight they met on release, now with a shipyard's worth of momentum. Preserve the Empire Seed, the three marked Ash Cache objectives, the predated file and all five endings. The mission owner alone advances the beat.

## Build

Have the marked machine displace loose stock across the existing approach on a telegraphed pulse. Let the pilot steal the mass with Pull or use it as moving cover. Stop the pulse on resolution.

**Files:** `src/systems/precursorMachines.js`, `src/systems/fields.js`, `src/systems/missionStoryOps.js`, `src/systems/alienEcology.js`, `test/deep-wake.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Approach, retreat and re-enter. The shear moves real pieces on one clock without stacking fields.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
