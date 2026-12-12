# Station listings stop rebuilding the same recipe list

`fh2-sector-listing-recipes-built-once-per-board` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change marketRowsFor and sectorEventContext to build the produced-at-station set from pressureRecipesForRegion once per listing pass and pass that set into producedAtStation, instead of rebuilding sliced recipe arrays for every commodity, while preserving tier-gated producedHere exceptions exactly.

**Files:** `src/economy/marketModel.js`, `src/economy/regionalSupply.js`, `test/sector-listing-recipes-built-once-per-board.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Rebuild a full station market. Compute regional recipes once for the board and compare every listing.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Station listings stop rebuilding the same recipe list · `node --test test/sector-listing-recipes-built-once-per-board.test.mjs`
