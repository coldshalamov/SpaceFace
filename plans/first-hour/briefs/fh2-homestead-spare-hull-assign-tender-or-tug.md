# Assign a spare ship to haul exports or pull yard parts

`fh2-homestead-spare-hull-assign-tender-or-tug` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Owning two ships lets player assign idle hull as site shuttle tender or yard tug with upkeep shown before committing. This trades steady export income against faster module extraction at yard. If assigned hull is damaged, assignment pauses unpaid and hull returns when repaired by player physically.

**Files:** `src/shipjack/fleetOperations.js`, `src/shipjack/ownedOperations.js`, `src/shipjack/yardOperations.js`, `src/systems/siteLogistics.js`, `test/homestead-spare-hull-assign-tender-or-tug.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Assign spare hull as yard tug extract module faster confirm upkeep charged once then damage hull and assignment pauses unpaid.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
