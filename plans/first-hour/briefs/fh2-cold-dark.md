# A flight of ghosts leaves a warm footprint

`fh2-cold-dark` · Risk 3 · 90 minutes · Player value 4/5

Cryo Drift runs on thermal contrast. Use the live hot wreck, cold front and cryo state. Every heat exchange must change a route, never add another meter or alter controls.

## Build

Turn Lights Out into a crossing of the warm wreck. Route cloaked scouts over the front so their genuine thermal transitions betray a bearing without breaking cloak early.

**Files:** `src/systems/swarmCourseTwists.js`, `src/systems/cryoDriftArena.js`, `src/systems/cryoWeatherRead.js`, `test/cold-dark.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Track a cold crossing and one outside the front. Unexposed scouts stay hidden.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
