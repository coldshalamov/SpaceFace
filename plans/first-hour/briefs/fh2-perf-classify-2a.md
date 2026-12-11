# fh2-perf-classify-2a — the activity owner is told which bodies changed cell and which wake times are due (slice 1 of fh2-perf-classify-2)

**Lane:** sim. **Budget:** 60 minutes. **Risk tier:** 3.

## What the player gets
No visible change; this is the input the owner needs so its per-tick work shrinks to what changed (2b removes the walk).

## The work
1. In `src/world/activityRuntime.js` add a work list the owner reads: (a) a wake-tick bucket or min-heap keyed by each record's next wake tick, filled where wake fields are written, (b) a `movedCells` id list published by the physics/spatial-hash step each tick (the hash already knows which bodies crossed a cell; expose it, do not recompute), (c) the existing queued events.
2. Direct writes to position or wake fields by tests and legacy callers must still reach the work list: route them through the one setter the owner already exposes, or mark the record dirty there.
3. In this job the owner still runs its current walk AND asserts, under `SF_CLASSIFY_VERIFY=1` only, that the work list is a superset of every record whose class actually changed that tick (no divergence over the 377k-body random walk). Report the divergence count.
4. Keep every existing test green. `check:sim:quick` twice, same hash as HEAD.
Wired-in: the feeds are produced on every tick by the live physics step. 2b deletes the walk and the verify assertion.

## Done when
Feeds exist and are produced on the live tick; zero divergences under SF_CLASSIFY_VERIFY; existing tests green; replay equal.

## Changed approach (12-11 P2, after the first terra stop with no code)
Terra found that class depends on distance from the PLAYER, so a stationary body can change class when only the player moves, and no spatial-hash cell feed can see that. Use a kinetic deadline instead of a cell feed: when a body is classified and settles (the existing settle proof), compute `deadline = tick + floor((distanceToNearestClassEdge - margin) / (maxBodySpeed + maxPlayerSpeed) / dt)` using the speed caps the game already enforces, and put the body in the wake bucket/heap at that tick. A body cannot cross an edge before its deadline, so it needs no visit until then. Direct position or wake writes (survivalWave.js:2254-2255 and 2325-2326, teleports, spawns) must call `requestActivityReclassify(record)` (existing explicit notification) which re-buckets at the current tick; update those producers in the same job. Under SF_CLASSIFY_VERIFY=1 assert that no body changes class before its deadline over the 377k random walk. Drop the spatial-hash `movedCells` feed entirely; the files list shrinks to activityRuntime.js, survivalWave.js, the test.

## Changed approach 2 (12-11 P2): needs a lead design call; do not rerun as written
Second terra stop (2 min, no code): kinetic deadlines need a speed bound, but `sg02DynamicBodyOwner.js:5359` limits only drive-added speed; shoves, rope throws, wells and contacts add velocity the clamp does not cap, so no deadline is provably safe. The classify cost left after fh2-perf-classify is about 0.2 ms over the source number (0.717 vs 0.52 ms), so this is low value until the owner has a feed. Options for the lead: (a) the sg02 body owner publishes a `velocityChanged` id list on every impulse/contact application, and deadlines are re-bucketed from it; or (b) accept the walk, run it at most once per tick and read columns instead of objects. Pick one and re-brief.
