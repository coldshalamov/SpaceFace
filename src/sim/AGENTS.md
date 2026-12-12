# src/sim/

`schedule.js` owns fixed-step order, mode filters and clocks. This folder also contains shared simulation helpers, recordings and pure projections.

- Insert a system at its execution position in the schedule. Keep init in `src/runtime/authoritativeSystemManifest.js`.
- Run `node --test --test-concurrency=1 test/schedule-order-parity.test.mjs test/system-order-constraints.test.mjs test/pace-independence.test.mjs` for changes to ordering or cadence.

- `killcamTape.js` is the registered `killcamRecorder` (table clock). `note()` only stores poses in a 30 Hz, 5 s ring. Do not write credits, velocity, or run phase from it.
- `sector/embodiment.js` projects intent recipes from sector-sim scalars. No `Math.random`, no `Date`, no DOM, no entity spawn, no credit, cargo, reputation, or hull writes. `proposedRecordId` must stay identical to `worldRecords.stableRecordId`.
- Proof: `node --test test/killcam-tape.test.mjs`; `npm run check:m2:sector-embodiment`.
