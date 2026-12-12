# Cut a lane through the front with freight

`fh2-cold-rush` · Risk 3 · 90 minutes · Player value 4/5

Cryo Drift runs on thermal contrast. Use the live hot wreck, cold front and cryo state. Every heat exchange must change a route, never add another meter or alter controls.

## Build

Rush Hour sends alternating warm and chilled loads. Intercept one to protect the crossing behind it for that pass. Never exempt the pilot outside its real shadow.

**Files:** `src/systems/swarmCourseTwists.js`, `src/systems/cryoDriftArena.js`, `test/cold-rush.test.mjs` **Lane:** sim

**Depends on:** fh2-backhalf-sixteen

## Done in play

Follow the moving cargo and slip out sideways. Two lanes stay navigable without Foundry geometry.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
