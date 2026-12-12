# Deep blueprint seats lock in the ore they touch

`fh2-homestead-blueprint-seat-choice-locks-ore-contact` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Blueprint seating shows ore contact gas and heat sink scores for each candidate cell before the rover bores. This makes the first deep seat permanent while surface machines remain movable. If a blueprint cell overlaps rover return path, reject that seat and keep prior machines intact.

**Files:** `src/systems/asteroidInteriorPuzzle.js`, `src/systems/siteProduction.js`, `src/systems/asteroidSiteReadModel.js`, `src/ui/asteroid/industryPlanner.js`, `test/homestead-blueprint-seat-choice-locks-ore-contact.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Compare two blueprint seats on same rock bore richer contact seat and confirm yield follows preview without moving it later.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
