# 27 — Duplicate-system map: five systems where one would do

A map, not a refactor (CLEANUP-1 I6, plan 25 I6). For each duplicated idea: the
modules, the one that should own it, and what moving callers would take. The owners
below follow [21_ONE_OWNER_PLAN.md](21_ONE_OWNER_PLAN.md) and
[22_UNIFIED_SYSTEMS.md](22_UNIFIED_SYSTEMS.md). No code moves here; the queue for
consolidation after the show starts from this page.

## 1. Asset readiness (~8 modules)

Eight modules answer some flavour of "is this asset ready?" Overlaps, not
identical — the fight is over what may draw now vs what is resident vs what the
boot pass cooked.

| Module | Role |
|---|---|
| [assetResidency.js](../src/render/assetResidency.js) (`src/render/assetResidency.js:1-4`) | Ref-counted ownership of decoded authored GPU resources; presentation-only, never sim state. |
| [residencyManager.js](../src/render/residencyManager.js) (`src/render/residencyManager.js:1-11`) | The one "may this drawable be submitted now" verdict with a per-drawable proof; turns "upload this" into a budgeted queue. |
| [startupGpuResidency.js](../src/render/startupGpuResidency.js) (`src/render/startupGpuResidency.js:1-5`) | Boot-time GPU admission, queue pacing, hitch telemetry. |
| [pipelineReadiness.js](../src/render/pipelineReadiness.js) (`src/render/pipelineReadiness.js:1-10`) | Opening-pipeline readiness, startup budgets, boot-work reporting. |
| [openingGpuAdmission.js](../src/render/openingGpuAdmission.js) (`src/render/openingGpuAdmission.js:1-13`) | Finite opening GPU admission against the live target (real draws, not keys). |
| [asyncAdmission.js](../src/render/asyncAdmission.js) | Async admission scheduling + deadline (`AUTHORED_ASYNC_DEADLINE_MS`). |
| [authoredAdmissionPolicy.js](../src/render/authoredAdmissionPolicy.js) | Policy for which authored work admits when. |
| [flightReadySet.js](../src/render/flightReadySet.js) | The flight-ready set that gates the opening. |

**Owner:** `residencyManager.js` for the draw verdict, `assetResidency.js` for
ref-counted resource ownership, `startupGpuResidency.js` for boot. **Moving
callers:** fold the admission policies into thin requesters of the manager;
`pipelineReadiness.js` keeps only the opening gate; `flightReadySet.js` reads the
manager's proof instead of its own flags. **Takes:** the gate/net visual baselines
plus the opening census; `npm run check:backend` must stay green.

## 2. Ship stock warm-up (3)

Three warmers stock packages ahead of need. They share the mechanism (queue real
work behind the veil, publish when proven) but not an owner.

| Module | Role |
|---|---|
| [readyPackagedBodies.js](../src/render/readyPackagedBodies.js) | Which packaged bodies are ready to publish. |
| [crucibleWarmPackageResidency.js](../src/render/crucibleWarmPackageResidency.js) | Warm-package residency for the Crucible/Foundry stock. |
| [saveEnvelopeSectorWarm.js](../src/render/saveEnvelopeSectorWarm.js) | Sector warm for Adventure save envelopes. |

**Owner:** one stock owner behind the residency manager (S4 tier). **Moving
callers:** the three callers queue stock through one API; the arena/Adventure
routes keep their own stock lists. **Takes:** the round-stock hold (`run:waveStockHold`)
and `Again` rebuild path; door-route + Again timing captures.

## 3. Shader warm-up (3)

Three warms compile ahead of the fight. Same shape: queue a real subject, yield
between units, never dummy draws or keys.

| Module | Role |
|---|---|
| [precompile.js](../src/render/precompile.js) (`src/render/precompile.js:1-11`) | The owned compile set: ships, weapons, enemies, opening composition. |
| [openingEffectWarm.js](../src/render/openingEffectWarm.js) (`src/render/openingEffectWarm.js:1-10`) | Combat/engine effect programs that would otherwise first-link in flight. |
| [nextContactWarm.js](../src/render/nextContactWarm.js) (`src/render/nextContactWarm.js:1-2`) | Predictive compile of the next real contact hull from traffic intent. |

Plus the scheduler underneath: [compilePresentSlice.js](../src/render/compilePresentSlice.js)
(`src/render/compilePresentSlice.js:1-4`) slices compiles into present beats.
**Owner:** `precompile.js` owns the set; the two small warms feed it lists.
**Moving callers:** `openingEffectWarm.js` and `nextContactWarm.js` become list
builders. **Takes:** the pinned gate's `programsOnGlass` = 0 and `programsAfterVeil`
lines; run-manifest integration (R14) is the real fix.

## 4. Batching (4)

Four batchers, four mechanisms (instanced archetypes, BatchedMesh fold, retained
rigid admission, authored prop merge). The render-core scout's verdict stands: every
past trial that *wrapped* the live per-entity hierarchy lost; what won was
up-front merging + authored LOD ([23](23_BACKEND_PROGRAM.md) scout verdicts).

| Module | Role |
|---|---|
| [batchedInstanceRenderer.js](../src/render/batchedInstanceRenderer.js) (`src/render/batchedInstanceRenderer.js:1-7`) | One instanced draw per archetype from the dense snapshot. |
| [opaqueMaterialBatch.js](../src/render/opaqueMaterialBatch.js) (`src/render/opaqueMaterialBatch.js:1-8`) | Folds tiny same-material InstancedMesh pools into a few BatchedMeshes. |
| [rigidOpaqueBatch.js](../src/render/rigidOpaqueBatch.js) (`src/render/rigidOpaqueBatch.js:1-9`) | Retained BatchedMesh admission for repeated rigid opaque authored leaves. |
| [scenarioPropBatching.js](../src/render/scenarioPropBatching.js) (`src/render/scenarioPropBatching.js:1-4`) | Authored prop merge by material (`BATCH_SPECS`). |

Helpers: [staticBatchGeometryCache.js](../src/render/staticBatchGeometryCache.js) (shared
static-batch cache, `src/render/staticBatchGeometryCache.js:1-5`),
[materialBatchKey.js](../src/render/materialBatchKey.js),
[rigidOpaqueBatchPolicy.js](../src/render/rigidOpaqueBatchPolicy.js),
[rigidBatchShadowGate.js](../src/render/rigidBatchShadowGate.js).
**Owner:** the render-world owner (R17) per category, guarded by NET-3 per
category. **Moving callers:** cut category by category behind the veil with
draw-count + ms pass bars set *before* building; delete the old path per
cutover. Do not wrap the live hierarchy again.

## 5. Sim→picture feeds (6)

Seven mechanisms feed sim positions to render (per the [23](23_BACKEND_PROGRAM.md)
lead revision: per-draw readiness guard, whole-scene matrix walk, residency sweep,
re-bind passes, ~20 unconditional prepare steps, field queries, HUD layout). The
six worth naming as feeds:

| Module | Role |
|---|---|
| [snapshotFence.js](../src/render/snapshotFence.js) (`src/render/snapshotFence.js:1-11`) | Presentation fence: render reads the latest complete packed frame, never live entities; playout buffer (48). |
| [presentationSnapshot.js](../src/render/presentationSnapshot.js) | Packed frame factory + `SNAPSHOT_COLUMNS`. |
| [presentationWorld.js](../src/render/presentationWorld.js) (`src/render/presentationWorld.js:1-6`) | Dense disposable render-side mirror of authoritative entities (dirty flags). |
| [presentationPublisher.js](../src/render/presentationPublisher.js) | Journal publication into the mirror. |
| [presentationQueries.js](../src/render/presentationQueries.js) | Shared read queries over the mirror. |
| [presentationBindMemo.js](../src/render/presentationBindMemo.js) | Bind memoisation (bind-on-change, R7/T3). |

**Owner:** `snapshotFence.js` for the fence (the survivor in T5), `presentationWorld.js`
for the mirror. **Moving callers:** the feed rows in [23](23_BACKEND_PROGRAM.md)
R13/C1 migrate one entity type at a time; the R7 bind-on-change rows memoize the
readiness guard and skip clean static subtrees. **Takes:** NET-5 drawn-vs-pose = 0
per type; save round-trip tests; mirror stays for UI.

## 6. Effects (vfx.js + the vfx/ folder)

`src/render/vfx.js` (840 KB, pooled GPU shard cloud + transient buckets,
`src/render/vfx.js:5-11`) plus 52 files under `src/render/vfx/` (51 modules +
`AGENTS.md`) — recipes, causes, reads and batches — and three root satellites:
[vfxProfiles.js](../src/render/vfxProfiles.js) (quality tables),
[vfxColorLightDirector.js](../src/render/vfxColorLightDirector.js) (colour/light),
[vfxAccessibility.js](../src/render/vfxAccessibility.js).
**Owner:** the effects owner (R18/S6) with `vfx.js` owning pools. **Moving
callers:** nothing moves here until R16 (material collapse) → R17 (render world);
then batch effects as data anchored to C1, driven by C2, with NET-3 effect sheets
(each effect at fixed ages) and the owner's look check. Giant-file splits stay
deferred until after the show ([25](25_FIRST_HOUR_PLAN.md) deferred list).
