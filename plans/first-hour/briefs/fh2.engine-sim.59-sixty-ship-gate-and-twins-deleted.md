# fh2-engine-sim-59 · Keep the full crowd moving

A good run can fill both sides of the Foundry with hulls, mines and flying scrap. Everyone still gets to steer. Never buy frame time by reducing the wave, delaying a telegraph or dropping a collision.

## What runs

Use `node scripts/engine/budget-check.mjs --scenes=crowd40,crowd60` for the whole batch. Both use real Swarm 12 spawns and the same per-step admission allowance. Only the 60-ship stress room raises its local population ceiling. An under-filled run below 95% fails. Keep the smaller live room limit independent of the stress fixture.

At 0544e7151b3 plus the bench change, 1,200 measured steps after 300 warm steps averaged 39.98 and 59.98 hostile ships. All 60 fit the shared motor at peak, including eight Jackals. Both rows inherit the Swarm burst ceilings. The counters can fail the build. Wall times guide work on a busy development machine.

## What remains

The 60-ship run took 13.47 ms mean, 27.96 ms p99, 66.55 ms worst. AI took 4.53 ms, including 3.45 ms in the shared pack path. The old 52+8 split also took 4.54 ms overall. No speed win claimed. Work toward 3 ms AI and 16.7 ms whole step with fewer outliers. Check the cast, sensor and spatial work paid per step before porting individual arithmetic kernels. Keep the active steering and spatial implementations until every consumer has a working replacement. Deleting live code on the assumption of a Rust port would break flight.

Use the shared replay check after simulation changes. One heavy runner at a time. This headless stress room makes no guarantee about GPU time or a field of 2,000 concurrent projectiles.
