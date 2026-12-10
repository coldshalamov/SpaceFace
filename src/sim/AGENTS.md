# src/sim/

Recordings and pure projections. Not a second `GameState` owner.

- `killcamTape.js` is the registered `killcamRecorder` (table clock). `note()` only stores poses in a 30 Hz, 5 s ring. Do not write credits, velocity, or run phase from it.
- `sector/embodiment.js` projects intent recipes from sector-sim scalars. No `Math.random`, no `Date`, no DOM, no entity spawn, no credit, cargo, reputation, or hull writes. `proposedRecordId` must stay identical to `worldRecords.stableRecordId`.
- Proof: `node --test test/killcam-tape.test.mjs`; `npm run check:m2:sector-embodiment`.
