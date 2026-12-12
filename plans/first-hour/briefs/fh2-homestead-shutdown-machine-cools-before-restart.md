# Overheated machines must cool beside new rock before restarting

`fh2-homestead-shutdown-machine-cools-before-restart` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

An overheated machine locks at fault until its cell cools below restart threshold or the rover vents adjacent rock. This rewards moving heat into new rock over instant repair costing credits. If cooling passes during a raid, restart still needs rover presence at the machine.

**Files:** `src/systems/siteThermalModel.js`, `src/systems/siteProduction.js`, `src/systems/worldSiteRuntime.js`, `src/ui/asteroid/asteroidScreen.js`, `test/homestead-shutdown-machine-cools-before-restart.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Overheat a furnace until fault then bore one vent cell beside it and restart only after temperature band drops visibly.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
