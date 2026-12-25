# src/core/ agent notes

Core owns state creation, the event bus, fixed-step loop, system registry, lifetime/physics authority,
and shared low-level contracts. See `docs/systems/architecture-guard.md`, `docs/systems/flight.md`, and
`docs/systems/physics.md` for how these systems work.

- `src/core/gameState.js` defines default state and backend flags; save normalization must agree with it.
- All system init rank, update order, modes, clocks, and aliases are declared in `src/sim/schedule.js`.
  `src/runtime/authoritativeSystemManifest.js` re-exports those declarations and orders, and
  `bindSystemEntries` validates and binds them; generated bindings live in
  `src/runtime/nodeSystemFactoryTable.js` and `src/runtime/presentationRegistry.js`. Ordering and
  cadence changes are covered by `test/schedule-order-parity.test.mjs`.
- `src/core/presentationRunner.js` is the one requestAnimationFrame presentation host around
  `SimulationRunner`: it schedules frame callbacks, presents the newest committed frame, coordinates
  fixed-step advancement or lane clock commands, owns lifecycle/visibility/focus/restore handling and
  frame-cap decisions, and feeds the witness, hitch, and frame-truth recorders.
  `src/core/simLaneMain.js` bridges inputs and completed state to the worker in
  `src/core/wholeSimBrowserWorker.js`. Poses and combat pictures cross in the shared render table
  (`src/core/renderTable.js`), events in the shared event ring. The synchronous loop for Node fixtures lives in `scripts/test-kit/headlessLoop.mjs`.
- Pacing checks use `test/frame-clock-traces.test.mjs`. The live flight recorder is
  `window.__SF_WITNESS__` (`src/core/runtimeWitness.js`).
- Sim uses `state.rng` and `state.simTime`, never ambient randomness or wall time.
- `src/core/physicsAuthority.js`/Rapier own live physics authority. Compatibility modules are not the
  default gameplay seam.
- `physicsBody` (schema v1) authors a body's shape plus optional `density`, `contact` overrides,
  `impactDamageScale`, `fieldResponseMult`, and `collisionProxyManifest` — the same proxy manifest
  shared with measured skins. Bump `physicsBody.revision` to rebuild a mutated body spec.
- Focused tests: `test/schedule-order-parity.test.mjs`, `test/frame-clock-traces.test.mjs`,
  `test/sim-clock-catchup.test.mjs`, `test/calendar-elapsed-time.test.mjs`,
  `test/numeric-update-liveness.test.mjs`, `test/sg02-contact-sanity-recovery.test.mjs`, and
  `test/sg02-player-contact-give.test.mjs`.
- Production calendar owners run at their authored phases on every fixed tick, including catch-up; `partitionUpdateSystems(..., { state, bus }).updateDt` supplies their elapsed simulation time. Table/near/glass keep fixed dt, keepalive is separate, and New Game/save restoration reset calendar baselines. Regressions: `test/sim-clock-catchup.test.mjs` and `test/calendar-elapsed-time.test.mjs`.
- `src/core/periodicClock.js` bounds due work per invocation without discarding valid accumulated time. Imported impossible clocks are repaired separately from runtime-corruption rejection; carried backlog is never replaced with a blanket elapsed-time clamp. Focused tests: `test/numeric-update-liveness.test.mjs` and `test/calendar-elapsed-time.test.mjs`.

- Contact numerical recovery checks solver-only changes against pre-solve counterpart motion and repairs position as well as velocity; queued impulses and legitimate momentum remain in the trusted prediction. Focused tests: `test/sg02-contact-sanity-recovery.test.mjs` and `test/sg02-player-contact-give.test.mjs`.
- Shared math and small helpers have one home each (`src/core/math.js` and the list in `scripts/check-helper-copies.mjs`). Import them; `npm run lint` fails on a copy.
