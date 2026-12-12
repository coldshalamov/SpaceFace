# Deferred sector entry stops quadratic provider checks

`fh2-sector-sector-enter-provider-dedupe-set` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change deferSectorEnterMaterialization to dedupe through a provider-plus-epoch Set kept beside the FIFO queue and rebuilt only when queue length diverges after drains splice or shift, replacing the per-provider queue.some scan, whilesuperseded epochs are discarded on rebuild and never drain.

**Files:** `src/core/sectorEnterDefer.js`, `src/systems/traffic.js`, `test/sector-sector-enter-provider-dedupe-set.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

On sector entry enqueue repeated providers. No linear queue scan per insertion. Each distinct cohort materializes once.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Deferred sector entry stops quadratic provider checks · `node --test test/sector-sector-enter-provider-dedupe-set.test.mjs`
