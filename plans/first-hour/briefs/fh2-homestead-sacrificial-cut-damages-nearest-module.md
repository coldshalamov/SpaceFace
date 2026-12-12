# Cut a buried module free and damage what sits beside it

`fh2-homestead-sacrificial-cut-damages-nearest-module` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Breaking order asks player to release couplings in sequence or make one sacrificial cut that damages nearest module. This trades intact value against speed on hulls with buried engines. If cut module is already vented, refuse damage and point to normal release instead.

**Files:** `src/features/shipbreakingYard/layouts.js`, `src/features/shipbreakingYard/physics.js`, `src/features/shipbreakingYard/runtime.js`, `test/homestead-sacrificial-cut-damages-nearest-module.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

On buried engine hull choose sacrificial cut watch adjacent module condition fall then deliver both at reduced intact value.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
