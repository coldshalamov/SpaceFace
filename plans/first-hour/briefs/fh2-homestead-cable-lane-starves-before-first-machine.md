# Long cable runs show which machine will starve first

`fh2-homestead-cable-lane-starves-before-first-machine` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

A cable lane preview shows delivered power per machine and flags the farthest machine that will stall first under full load. This is preview before boredown over a surprise shutdown. If lane capacity is zero, block installation and preserve cable and fill already placed.

**Files:** `src/systems/siteLogistics.js`, `src/systems/siteProduction.js`, `src/systems/asteroidSites.js`, `src/ui/asteroid/industryPlanner.js`, `test/homestead-cable-lane-starves-before-first-machine.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Extend one long cable from generator to three machines and confirm preview names the stalled farthest machine before committing.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
