# Let a new hull inherit a working build

`fh2-floor-commute` · Risk 3 · 90 minutes · Player value 5/5

The floor sells a position as much as an item. Use the existing Scrap purse and physical interaction. Keep a clear arrival lane, a shootable exit and every purchase optional. No new shop menu.

## Build

On Bench hull change preserve pilot ranks and remap compatible mounts in stable slot order. Preview displaced gear before spending. Leave incompatible gear available at this Bench only.

**Files:** `src/systems/swarmHangar.js`, `src/data/swarmDraft.js`, `src/systems/runSession.js`, `test/floor-commute.test.mjs` **Lane:** sim

**Depends on:** fh2-feel-swarm-curve-09

## Done in play

Change down to a small hull and back. No double charge for remounting owned gear and no lost pilot points.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
