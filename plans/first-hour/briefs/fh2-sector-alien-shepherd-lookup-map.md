# Fauna shepherds resolve by site without repeated finds

`fh2-sector-alien-shepherd-lookup-map` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change tickAlienEcologySites to build a siteId-to-shepherd map once from its cached shepherd list and pass it into tickFauna, replacing a shepherds.find scan for every fauna tick, while first-shepherd-wins ordering for shared sites and lure behaviour remain exactly as scanned today.

**Files:** `src/systems/alienEcology.js`, `src/data/alienEcology.js`, `test/sector-alien-shepherd-lookup-map.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Visit a severed relay. No per-site shepherd search. Steering and site assignment agree with the original.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Fauna shepherds resolve by site without repeated finds · `node --test test/sector-alien-shepherd-lookup-map.test.mjs`
