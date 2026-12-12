# Priority courier checks finish in one roster pass

`fh2-sector-traffic-priority-courier-one-scan` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change the priorityMissing calculation in _onSectorEnterSteps to one roster pass tracking authored cast candidate and itinerary hits together, only then scanning far actors and world records if still missing, instead of three roster some calls plus two full materialisations, preserving the single-exception admission rule.

**Files:** `src/systems/traffic.js`, `src/systems/trafficConvoyOps.js`, `test/sector-traffic-priority-courier-one-scan.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Enter Charon with an authored cast. Resolve priority in one roster pass and admit the courier once.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Priority courier checks finish in one roster pass · `node --test test/sector-traffic-priority-courier-one-scan.test.mjs`
