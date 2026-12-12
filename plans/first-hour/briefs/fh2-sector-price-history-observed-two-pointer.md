# Price charts merge observation marks without quadratic scans

`fh2-sector-price-history-observed-two-pointer` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change priceHistoryPoints to sort the observed timestamps already filtered by window, then walk them once with a moving pointer while mapping sorted times, replacing obs.some inside every point, and keep duplicate or out-of-window observations from ever shifting a modelled point.

**Files:** `src/economy/marketModel.js`, `src/systems/economy.js`, `test/sector-price-history-observed-two-pointer.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Open price history with repeated sightings. After sorting, merge in one linear traversal with the same displayed curve.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Price charts merge observation marks without quadratic scans · `node --test test/sector-price-history-observed-two-pointer.test.mjs`
