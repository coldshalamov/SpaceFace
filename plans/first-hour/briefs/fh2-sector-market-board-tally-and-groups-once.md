# Market play board groups contracts in one pass

`fh2-sector-market-board-tally-and-groups-once` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change marketPlayBoard to group open shares slips settled rows and pod receipts by station in a single pass each and call auditorTally once reusing its value for scanMult, instead of four full filters plus two tally calls, while the last-four and last-six slices keep their current order.

**Files:** `src/systems/economy.js`, `src/economy/marketModel.js`, `test/sector-market-board-tally-and-groups-once.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Open a busy market board. Build the station tally once and keep every contract in its original order.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Market play board groups contracts in one pass · `node --test test/sector-market-board-tally-and-groups-once.test.mjs`
