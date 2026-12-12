# Bore under a machine too far and it drops into rubble

`fh2-homestead-overboring-fracture-drops-machine` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Overboring under a machine starts fracture marks in the cutaway and previews falling rubble cells before collapse. This lets player brace cell with fill or stop boring and keep machine seated. If fracture completes, machine drops one cell and production pauses until rover clears rubble physically.

**Files:** `src/systems/siteStructuralModel.js`, `src/systems/asteroidSites.js`, `src/systems/asteroidSiteReadModel.js`, `src/ui/asteroid/asteroidRenderer2d.js`, `test/homestead-overboring-fracture-drops-machine.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Bore under furnace until fracture marks appear brace cell with fill confirm furnace stays seated and production never pauses.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
