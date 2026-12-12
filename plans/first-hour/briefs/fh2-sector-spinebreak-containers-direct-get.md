# Recoupling checks stop walking the whole sector

`fh2-sector-spinebreak-containers-direct-get` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change spineBreakContainers to resolve each known worksite container through state.entities.get using the container row id already validated today, instead of filtering all entityList rows per call, while identity generation spine instance and seen-index checks keep their exact failure behaviour for missing bodies.

**Files:** `src/missions/spineBreakWorksite.js`, `src/systems/missions.js`, `test/sector-spinebreak-containers-direct-get.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Recouple a Spine Break container. No whole-entity traversal per outcome query. Check live and available counts.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Recoupling checks stop walking the whole sector · `node --test test/sector-spinebreak-containers-direct-get.test.mjs`
