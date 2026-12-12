# Encounter weights stop rebuilding whole sector cards

`fh2-sector-regional-weight-light-read-core` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Add a private lightweight core inside regionalEcologyReadout returning only profile row wound and cause bias, let regionalEncounterWeight and regionalTrafficRoleWeights read it without summary strings or object spreads, and keep the public readout wrapping that core unchanged for scanner and map readers.

**Files:** `src/systems/regionalEcology.js`, `src/data/regionalEcology.js`, `test/sector-regional-weight-light-read-core.test.mjs` **Lane:** sim

**Depends on:** fh2-sector-regional-readout-one-cause-scan

## Done in play

Generate a traffic roster. Build zero display summaries in the weight loop and keep the same seeded roster.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Encounter weights stop rebuilding whole sector cards · `node --test test/sector-regional-weight-light-read-core.test.mjs`
