# An unplugged pad never owns the helm forever

`fh2-hands-swap` · Risk 3 · 90 minutes · Player value 5/5

Controls must survive an ordinary dogfight and the trip back through a menu. Use existing bound actions and their context owner on keyboard, mouse, controller and touch. Consume each intent once in the fixed simulation step. Exercise the actual device adapter.

## Build

Release just the disconnected device's held bits and choose the last live source. A replacement gamepad must cross neutral before inheriting a destructive command.

**Files:** `src/systems/gamepad.js`, `src/core/inputCapture.js`, `src/systems/inputEdgeBuffer.js`, `test/hands-swap.test.mjs` **Lane:** sim

**Depends on:** fh2-engine-boot-save-input-25-input-device-robustness

## Done in play

Disconnect mid-reel, steer by keyboard and reconnect with a trigger held. No duplicate release or automatic fire.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
