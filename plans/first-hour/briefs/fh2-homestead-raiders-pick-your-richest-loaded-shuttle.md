# Raiders pursue the richest exposed load

`fh2-homestead-raiders-pick-your-richest-loaded-shuttle` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Raiders target the richest loaded export shuttle leaving any claimed site in sector instead of a fixed train route. This lets player bait them by launching light or heavy load. If no shuttle is loaded, raiders leave and no combat spawns on empty travel.

**Files:** `src/features/convoyRaid/controller.js`, `src/features/convoyRaid/runtime.js`, `src/systems/siteLogistics.js`, `src/systems/trafficConvoyOps.js`, `test/homestead-raiders-pick-your-richest-loaded-shuttle.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Load one rich shuttle and one decoy launch rich first and confirm raiders pursue it while decoy reaches station safely.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
