# The berth key cannot also buy the first item

`fh2-hands-dock` · Risk 3 · 90 minutes · Player value 5/5

Controls must survive an ordinary dogfight and the trip back through a menu. Use existing bound actions and their context owner on keyboard, mouse, controller and touch. Consume each intent once in the fixed simulation step. Exercise the actual device adapter.

## Build

Close the flight action context on accepted dock and carry its consumed press across the UI transition. Arm purchases on the next edge only.

**Files:** `src/systems/dockingCorridor.js`, `src/core/inputCapture.js`, `src/systems/input.js`, `src/ui/station/stationApp.js`, `test/hands-dock.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Hold interact through docking, navigate and release. No transaction until a new confirm.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
