# A swap leaves the old gun where you can get it back

`fh2-floor-returns` · Risk 3 · 90 minutes · Player value 5/5

The floor sells a position as much as an item. Use the existing Scrap purse and physical interaction. Keep a clear arrival lane, a shootable exit and every purchase optional. No new shop menu.

## Build

At a floor weapon swap put the displaced run gun on that rack until the round clears. Swap back in place with no salvage payout. A refused fit leaves both ends intact.

**Files:** `src/systems/swarmFloor.js`, `src/systems/swarmDrops.js`, `src/systems/swarmHangar.js`, `test/floor-returns.test.mjs` **Lane:** sim

**Depends on:** fh2-feel-swarm-curve-09

## Done in play

Swap, reclaim and clear. Check module identities, charges and Scrap for duplication.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
