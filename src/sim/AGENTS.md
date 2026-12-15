# src/sim/

`src/sim/schedule.js` owns fixed-step order, mode filters and clocks. This folder also contains shared simulation helpers, recordings and pure projections.

- A system's execution position and init rank live in its declaration in `src/sim/schedule.js`; `src/runtime/authoritativeSystemManifest.js` re-exports the orders, and the lane bindings are generated from the schedule.
- Ordering and cadence tests: `test/schedule-order-parity.test.mjs`, `test/system-order-constraints.test.mjs`, `test/pace-independence.test.mjs`.
- `src/sim/killcamTape.js` is the registered `killcamRecorder` (table clock). `note()` only stores poses in a 30 Hz, 5 s ring. Do not write credits, velocity, or run phase from it.
- `src/sim/sector/embodiment.js` projects intent recipes from sector-sim scalars. No `Math.random`, no `Date`, no DOM, no entity spawn, no credit, cargo, reputation, or hull writes. `proposedRecordId` must stay identical to `worldRecords.stableRecordId`.
- Focused tests: `test/killcam-tape.test.mjs`; sector-embodiment check: `npm run check:m2:sector-embodiment`.

See `docs/systems/architecture-guard.md` and `docs/systems/world.md`.
