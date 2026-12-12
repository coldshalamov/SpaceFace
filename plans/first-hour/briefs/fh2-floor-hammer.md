# Use the Forge stroke as cover

`fh2-floor-hammer` · Risk 3 · 90 minutes · Player value 5/5

The floor sells a position as much as an item. Use the existing Scrap purse and physical interaction. Keep a clear arrival lane, a shootable exit and every purchase optional. No new shop menu.

## Build

Seat the Forge behind an existing working plate. Buying arms its next legal downstroke with the normal warning. No invulnerability on purchase, no instant crush on entry.

**Files:** `src/systems/swarmFloor.js`, `src/systems/environmentalMachinery.js`, `src/data/swarmFloor.js`, `test/floor-hammer.test.mjs` **Lane:** sim

**Depends on:** fh2-feel-swarm-curve-09

## Done in play

Fly past, buy, then bait a pursuer through the jaw. Check the machine owns the contact and the buyer can also get caught.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
