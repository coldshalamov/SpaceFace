# Give the Warden a debt collector

`fh2-cold-warden` · Risk 3 · 90 minutes · Player value 4/5

Cryo Drift runs on thermal contrast. Use the live hot wreck, cold front and cryo state. Every heat exchange must change a route, never add another meter or alter controls.

## Build

Let an ejected hot manifold carry the boss's next heat discharge. Tow it through the cold seam and return it before venting. Missing the catch returns heat to the ordinary cycle.

**Files:** `src/systems/swarmBossTricks.js`, `src/systems/cryoDriftArena.js`, `src/combat/cryoLock.js`, `test/cold-warden.test.mjs` **Lane:** sim

**Depends on:** fh2-feel-swarm-curve-23b

## Done in play

Return the part and then ignore it. Neither path locks the boss or stacks a second discharge.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
