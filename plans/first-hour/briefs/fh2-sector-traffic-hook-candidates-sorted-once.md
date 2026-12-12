# Hooked freighters assign from one sorted candidate list

`fh2-sector-traffic-hook-candidates-sorted-once` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Extract the duplicated available-freighter map filter and stableTrafficKey sort from _applyWorldSiteTrafficHooks and _applyClaimTravelHooks into one helper called once per hook application, then let each hook pick its preferred or fallback role from that cached list preserving tie order exactly.

**Files:** `src/systems/traffic.js`, `src/systems/trafficJobOps.js`, `test/sector-traffic-hook-candidates-sorted-once.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Enter Ceres with simultaneous hooks. Sort the candidate roster once and preserve the assigned routes.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Hooked freighters assign from one sorted candidate list · `node --test test/sector-traffic-hook-candidates-sorted-once.test.mjs`
