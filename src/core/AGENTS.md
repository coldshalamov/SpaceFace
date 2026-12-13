# src/core/ agent notes

Core owns state creation, the event bus, fixed-step loop, system registry, lifetime/physics authority,
and shared low-level contracts.

- `gameState.js` defines default state and backend flags; save normalization must agree with it.
- Edit initialization in `src/runtime/authoritativeSystemManifest.js` and fixed-step order,
  modes and clocks in `src/sim/schedule.js`. Check changes with `test/schedule-order-parity.test.mjs`.
- `presentationRunner.js` advances display demand. `simLaneMain.js` bridges inputs and completed
  state to the worker in `wholeSimBrowserWorker.js`. Shared and transfer transports use the same
  simulation. The synchronous loop for Node fixtures lives in `scripts/test-kit/headlessLoop.mjs`.
- Start pacing checks with `test/frame-clock-traces.test.mjs`. For a live batch, the flight
  recorder is `window.__SF_WITNESS__` (`runtimeWitness.js`).
- Sim uses `state.rng` and `state.simTime`, never ambient randomness or wall time.
- `physicsAuthority.js`/Rapier own live physics authority. Compatibility modules are not the default
  gameplay seam.
- `physicsBody` (schema v1) authors a body's shape plus optional `density`, `contact` overrides,
  `impactDamageScale`, `fieldResponseMult`, and `collisionProxyManifest` — the same proxy manifest
  shared with measured skins. Bump `physicsBody.revision` to rebuild a mutated body spec.
- Core changes are broad: run focused tests through own-tree and `npm run -s check:sim:quick` through
  game-lock. The lead boots the game once per landed batch.
- Production calendar owners run at their authored phases on every fixed tick, including catch-up; `partitionUpdateSystems(..., { state, bus }).updateDt` supplies their elapsed simulation time. Table/near/glass keep fixed dt, keepalive is separate, and New Game/save restoration reset calendar baselines. Regressions: `test/sim-clock-catchup.test.mjs` and `test/calendar-elapsed-time.test.mjs`.
- `periodicClock.js` bounds due work per invocation without discarding valid accumulated time. Imported impossible clocks are repaired separately from runtime-corruption rejection. Focused proof: `node --test test/numeric-update-liveness.test.mjs test/calendar-elapsed-time.test.mjs`; do not replace carried backlog with a blanket elapsed-time clamp.

- Contact numerical recovery checks solver-only changes against pre-solve counterpart motion and repairs position as well as velocity; queued impulses and legitimate momentum remain in the trusted prediction. Focused proof: `node --test test/sg02-contact-sanity-recovery.test.mjs test/sg02-player-contact-give.test.mjs`.
