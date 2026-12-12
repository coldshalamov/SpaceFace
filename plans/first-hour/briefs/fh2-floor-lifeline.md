# A hurt pilot can risk a repair run

`fh2-floor-lifeline` · Risk 3 · 90 minutes · Player value 5/5

The floor sells a position as much as an item. Use the existing Scrap purse and physical interaction. Keep a clear arrival lane, a shootable exit and every purchase optional. No new shop menu.

## Build

Give the first repair stock a fixed berth on the exposed outside line and a second approach behind loose cover. Keep the price public and finite stock per round. Never spawn a pity heal.

**Files:** `src/systems/swarmSupply.js`, `src/systems/swarmFloor.js`, `src/data/swarmFloor.js`, `test/floor-lifeline.test.mjs` **Lane:** sim

**Depends on:** fh2-feel-swarm-curve-09

## Done in play

Cross at full and broken hull, buy the final unit and circle back. The rack stays empty for that round.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
