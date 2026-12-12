# Packed fill cannot trap your rover inside the rock

`fh2-homestead-rover-fill-hard-blocks-sealed-return` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Packing fill behind the rover creates a settling callout showing which return cells it will seal within ninety seconds. Fill through the cutaway board is chosen over instant free placement. If the rover is beyond the seal line, block packing and name the reopen bore required.

**Files:** `src/systems/asteroidSiteReadModel.js`, `src/systems/siteStructuralModel.js`, `src/systems/asteroidSites.js`, `src/ui/asteroid/asteroidController.js`, `test/homestead-rover-fill-hard-blocks-sealed-return.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Pack fill across a side pocket while rover stands beyond it and confirm blocked message plus a highlighted reopen bore target.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
