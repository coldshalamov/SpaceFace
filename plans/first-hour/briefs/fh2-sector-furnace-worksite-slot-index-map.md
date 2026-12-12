# Refinery pods reconcile without rescanning every body

`fh2-sector-furnace-worksite-slot-index-map` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change syncFurnaceWorksite to build one slot-to-bodies map from a single entityList pass before handling its three lots, and count received and lost lots in one loop inside prepareFurnaceSettlement, while duplicate live twins are still retired exactly as the per-lot filter did.

**Files:** `src/missions/furnaceWorksiteRuntime.js`, `src/missions/furnaceWorksite.js`, `test/sector-furnace-worksite-slot-index-map.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Feed all three marked lots and settle the furnace. At most one entity traversal per sync with identical feed counts and payment.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Refinery pods reconcile without rescanning every body · `node --test test/sector-furnace-worksite-slot-index-map.test.mjs`
