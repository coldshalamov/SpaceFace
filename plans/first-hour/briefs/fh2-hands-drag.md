# The load stays in your hand when the finger leaves the glass

`fh2-hands-drag` · Risk 3 · 90 minutes · Player value 5/5

Controls must survive an ordinary dogfight and the trip back through a menu. Use existing bound actions and their context owner on keyboard, mouse, controller and touch. Consume each intent once in the fixed simulation step. Exercise the actual device adapter.

## Build

Bind the gesture to its initiating pointer through movement. An actual release commits once. A cancellation drops the preview safely and clears slow time without an unintended launch.

**Files:** `src/systems/touch.js`, `src/systems/inputEdgeBuffer.js`, `src/systems/telekinesis.js`, `test/hands-drag.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Steer with one finger, box with another, lift steering first and cancel the cast. Repeat with a proper throw.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
