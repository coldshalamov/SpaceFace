# Switching from gunner to thrower never changes your aim behind your back

`fh2-hands-switch` · Risk 3 · 90 minutes · Player value 5/5

Controls must survive an ordinary dogfight and the trip back through a menu. Use existing bound actions and their context owner on keyboard, mouse, controller and touch. Consume each intent once in the fixed simulation step. Exercise the actual device adapter.

## Build

Choose aim authority from deliberate pointer travel, a live stick outside its dead zone or an active aiming finger. Ignore synthetic pointer echoes and small stick drift.

**Files:** `src/systems/input.js`, `src/systems/gamepad.js`, `src/systems/touch.js`, `src/core/inputCapture.js`, `test/hands-switch.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Hold aim over a rock, nudge another device and commit. Only deliberate motion moves the target.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
