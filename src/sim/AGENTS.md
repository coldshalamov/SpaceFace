# Simulation schedule and projections

Declare each system once in `SYSTEM_DECLARATIONS` in [schedule.js](schedule.js).
It owns init rank, update order, mode filters, clocks, lanes, capabilities, factories and aliases.
Keep it import-free. [Runtime](../runtime/AGENTS.md) binds the declarations.
Order and timing examples live in `test/schedule-order-parity.test.mjs`,
`test/system-order-constraints.test.mjs` and `test/pace-independence.test.mjs`.

- `killcamTape.js` registers `killcamRecorder` on the table clock. `note()` stores poses
  in a five-second 30 Hz ring. It never changes credits, velocity or run phase.
- `sector/embodiment.js` projects intent from sector scalars. Leave spawning and state
  changes to the systems. `proposedRecordId` must match `worldRecords.stableRecordId`.

See `test/killcam-tape.test.mjs` or `npm run check:m2:sector-embodiment` for those paths.
