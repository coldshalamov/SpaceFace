# Ecology sites stop rescanning fauna for predators

`fh2-sector-alien-predator-site-set-once` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change tickAlienEcologySites to build a predator siteId set in the same single fauna pass that already collects members, replacing the separate predatorsOn filter and per-site some scan, while aggregate fauna exclusion and quiet-site behaviour keep the exact predicates used today.

**Files:** `src/systems/alienEcology.js`, `src/data/alienEcologyState.js`, `test/sector-alien-predator-site-set-once.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Observe a nursery with predators. One traversal of fauna per update. Preserve the pulse sequence.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Ecology sites stop rescanning fauna for predators · `node --test test/sector-alien-predator-site-set-once.test.mjs`
