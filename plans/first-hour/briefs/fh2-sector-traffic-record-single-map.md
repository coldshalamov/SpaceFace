# Freighter tick keeps one record index instead of two

`fh2-sector-traffic-record-single-map` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change update in traffic to store freighter record and roster index together in the single reused recordById scratch map, deleting the parallel recordIndexById map and its clear and set work, while spliced dead records and world-site loss flags follow the same backward loop.

**Files:** `src/systems/traffic.js`, `src/systems/trafficJobOps.js`, `test/sector-traffic-record-single-map.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Follow a busy port for 60 ticks. At most one index entry per freighter per tick. Same ordered route changes.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Freighter tick keeps one record index instead of two · `node --test test/sector-traffic-record-single-map.test.mjs`
