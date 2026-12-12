# Make the wreck a warm place to reload

`fh2-cold-rack` · Risk 3 · 90 minutes · Player value 4/5

Cryo Drift runs on thermal contrast. Use the live hot wreck, cold front and cryo state. Every heat exchange must change a route, never add another meter or alter controls.

## Build

Put two loose slabs between the warm wreck and the front. A resting slab shelters a reload lane. Moving it exposes the lane and supplies a cold projectile.

**Files:** `src/data/cryoLevel.js`, `src/systems/cryoDriftArena.js`, `src/systems/survivalArena.js`, `test/cold-rack.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Shelter, tow away the slab and cross again. Only the exposed route catches the front.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
