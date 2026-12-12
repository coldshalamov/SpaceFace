# Station market news stops sorting every sector event

`fh2-sector-market-station-events-direct-push` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change stationLiveEvents to pass its stationId into economyLiveEvents so scheduled rows for other stations are never normalised or sorted, while dynamic persisted rows keep identical dedupe and live-window rules, and a missing station gracefully returns the old empty result.

**Files:** `src/economy/marketModel.js`, `src/systems/economy.js`, `test/sector-market-station-events-direct-push.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Open station news during a regional event. Only local rows are allocated, with the same visible order and prices.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Station market news stops sorting every sector event · `node --test test/sector-market-station-events-direct-push.test.mjs`
