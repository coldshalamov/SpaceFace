# Sector field advances stop resorting the sector list

`fh2-sector-sectorsim-sorted-sector-ids-cache` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change _projectAndEmitEmbodiment to reuse a module-level frozen sorted sector id list computed once from SECTORS at load, instead of mapping and localeCompare-sorting every advance and enter, while explicit caller sector lists keep their sorted copy semantics and full-field detection stays identical.

**Files:** `src/systems/sectorSim.js`, `src/data/sectors.js`, `test/sector-sectorsim-sorted-sector-ids-cache.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Advance a day. No re-sort of immutable sector keys per advance. Same embodiment recipes.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Sector field advances stop resorting the sector list · `node --test test/sector-sectorsim-sorted-sector-ids-cache.test.mjs`
