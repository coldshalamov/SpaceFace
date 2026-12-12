# Kill near the counter, spend before the pack turns

`fh2-floor-change` · Risk 3 · 90 minutes · Player value 5/5

The floor sells a position as much as an item. Use the existing Scrap purse and physical interaction. Keep a clear arrival lane, a shootable exit and every purchase optional. No new shop menu.

## Build

When a Scrap pickup and Tap press resolve together, settle collected drops before quoting. Reserve the selected offer for that intent only. Never pull an uncollected shard through a wall.

**Files:** `src/systems/swarmDrops.js`, `src/systems/swarmFloor.js`, `src/systems/swarmBank.js`, `test/floor-change.test.mjs` **Lane:** sim

**Depends on:** fh2-feel-swarm-curve-09

## Done in play

Arrive one shard short. Cross it on the purchase tick and miss it on a second pass. Only the first sale clears.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
