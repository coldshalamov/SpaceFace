# Closing the chart restores the exact flight intent

`fh2-hands-chart` · Risk 3 · 90 minutes · Player value 5/5

Controls must survive an ordinary dogfight and the trip back through a menu. Use existing bound actions and their context owner on keyboard, mouse, controller and touch. Consume each intent once in the fixed simulation step. Exercise the actual device adapter.

## Build

Keep zoom, waypoint selection and back within the chart context. Sample current axes on return and suppress menu button edges until neutral. Preserve the last valid combat lock.

**Files:** `src/ui/chart/chartInput.js`, `src/core/inputCapture.js`, `src/systems/input.js`, `src/systems/gamepad.js`, `test/hands-chart.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Pan with a stick, place a route and close while moving. No shot, target cycle or stuck thrust.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
