# Core

[gameState.js](gameState.js) sets defaults and backend flags. Keep them consistent with
[save normalization](../save/AGENTS.md). System order and clocks live in the
[schedule](../sim/AGENTS.md). Reuse `math.js` and the helpers indexed by `scripts/check-helper-copies.mjs`.

## Frame and time

- `presentationRunner.js` drives requestAnimationFrame, visibility, restore, frame caps and
  presentation of committed state. `simLaneMain.js` sends input and clock commands to
  `wholeSimBrowserWorker.js`. Poses and combat pictures cross via `renderTable.js`, events
  via the shared ring. Node fixtures use `scripts/test-kit/headlessLoop.mjs`.
- Inspect live pacing with `window.__SF_WITNESS__` or clock decisions in `test/frame-clock-traces.test.mjs`.
- Calendar systems run at authored phases even in catch-up. `partitionUpdateSystems(...).updateDt`
  supplies elapsed simulation time. Table, near and glass use fixed dt. Keepalive runs separately.
  New Game and restore reset calendar baselines.
- `periodicClock.js` bounds work per call while preserving backlog. Repair invalid imports
  separately from rejecting runtime corruption. A blanket time clamp loses valid elapsed time.
  See `test/calendar-elapsed-time.test.mjs`, `test/sim-clock-catchup.test.mjs` and
  `test/numeric-update-liveness.test.mjs`.

## Physics

`physicsAuthority.js` and Rapier own live physics. `physicsBody` v1 holds shape, density,
contact overrides, `impactDamageScale`, `fieldResponseMult` and the `collisionProxyManifest`
shared with measured skins. Bump `physicsBody.revision` when mutating the spec to rebuild the body.

Contact recovery compares solver changes with pre-solve counterpart motion. Repair position
and velocity while retaining queued impulses and legitimate momentum in the prediction.
See `test/sg02-contact-sanity-recovery.test.mjs` and `test/sg02-player-contact-give.test.mjs`.
