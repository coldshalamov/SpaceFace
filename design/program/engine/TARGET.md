<!-- LIFETIME: LIVE — the exact target structure for ENGINE_PLAN.md Phases 3–6. Lead-owned. -->
# Engine target structure (lead, 2026-12-04)

Written from the generated inventory (`inventory.json`: 3,900 src files, 326 HOT, 229 systems, 113 saved fields,
4 duplicate groups) and the code itself. This is the structure the port lands in. Builders implement it; they do
not redesign it. A change to this file is a lead decision.
The invariants every job is checked against (I1-I49, the readiness, clock, worker and save laws) are in
[`INVARIANTS.md`](INVARIANTS.md); the jobs that build this structure are in [`plans/first-hour/`](../../../plans/first-hour/README.md).

## 1. The boundary: column-backed entities (how nothing gets lost)

Today every entity is a JS object in `state.entities` (`makeEntity`, `src/core/entity.js`) whose `pos`, `vel`,
`prevPos` are `SimVector3` instances, and `combatTable.js` *copies* a few fields into typed arrays each tick.

Target: the hot fields live in **column memory** (the crowd core's WASM linear memory, fixed capacity, never
grown → typed-array views never detach). The entity object stays — every cold field, every saved field, every
reader is unchanged — but its `pos` / `vel` / `prevPos` become a `ColumnVec3` with **the exact `SimVector3` API**
(same methods, same operation order, getters/setters onto `X[slot]`, `Y[slot]`, `Z[slot]`).

- All ~1.8 M lines of JS that read `entity.pos.x` keep working byte-for-byte; values are the same f64s, so every
  replay stays exact. Nothing is rewritten to be ported.
- Every entity of every type gets a transform slot (one universal table), so `entity.pos` is one class
  everywhere and V8 stays monomorphic.
- Families add their own columns (ships: hull, heat, intent, AI slot; rocks: mass, radius, sleep; bullets: owner,
  damage, ttl; pickups/debris: kind, ttl).
- Slot rule: slots are allocated in spawn order and freed slots are reused lowest-first; **iteration is by a dense
  order list kept in spawn (Map-insertion) order**, never by slot index. This reproduces today's `Map` iteration.
- Saves read through the getters, so the save shape does not change and no migration is needed. Physics sleep
  state, when the core owns it, gets a save field and a migration (ENGINE_PLAN Phase 5, physics).
- `combatTable.js` (copy-in SoA) is deleted once the transform table exists: its columns *are* the table.

## 2. The crowd core (`engine/crowd-core`, Rust → `src/core/crowdCore/crowd_core.wasm`)

- Plain `cargo build --target wasm32-unknown-unknown`, `extern "C"` exports, committed `.wasm`.
- f64 everywhere the JS used f64. Transcendentals only through a Rust port of the same fdlibm code as
  `src/core/detMath.js` (bit-equal to V8's `Math.*`; JS keeps native `Math.*`), so JS and Rust agree to the bit. `sqrt` and + − × ÷ are exact in both.
- One uniform spatial grid rebuilt once per step (counting sort). **It replaces every per-system entity scan**:
  `spatialQuery.js`, the swarm/tether/mining/pickup O(n²) loops, and the radius queries in the HOT story systems.
- `state.rng` keeps one owner and today's draw order: the core never draws random numbers; JS draws and passes
  values in, in the same sequence as now.
- Zero allocation per step; capacities from Phase 0 (60 ships, 300 rocks, 2,000 bullets, + headroom ×2).

### What moves into the core (per-object per-step loops only)
| Family | Moves in | Stays JS |
|---|---|---|
| Bullets | spawn/integrate/expire, swept hits vs ships and rocks, hit event buffer | weapon choice, damage rules applied per hit event, stunts/kill credit |
| Pickups / debris | integrate, magnet/collect radius tests, expiry | what a pickup grants, cargo, economy |
| Rocks | integrate, owned deterministic sleep, grid membership | mining yields, formations data |
| Ships / AI | steering motor, separation, time-sliced perception queries | AI decisions, doctrine, squads, barks |
| Physics | Rapier stays (prebuilt `@dimforge/rapier3d-compat`), fed by column buffers; projectiles leave Rapier (patch `S1`) | contact consequences |

### HOT systems that are not crowd families (83 HOT systems in the update order)
Most of them (bellhop, mop, receipt, tallyho, lamplighter, faction_*, etc.) are HOT only because they scan all
entities every step to find their own. They stay JS and switch from scanning to **core queries**
(`queryRadius`, `queryLane(type)`, `queryTagged(tag)`) — no full scan. Each such switch is checked by the replays.

## 3. Duplicate groups — survivors (decided)

### Clocks (4 → 1): **`src/render/worldFrame.js`**
- `presentationSimClock.js` → merged into `worldFrame.js`, then deleted.
- `core/periodicClock.js` is a pure accumulator helper, not a clock: keep it as a utility.
- `presentation/stationLifeClock.js` is an 8-line WeakMap association: keep it.
- The worker's legacy stop-and-wait clock (`localClock.legacy`, `legacyStopAndWait`, `LEGACY_STALE_ACK_MS`) is deleted.

### Publication (10 → 1): **one shared render table** (grows out of `simPoseTable.js` + `committedCombatFrame.js`)
- The simulation writes transforms plus per-family render columns into one double-buffered shared table.
  The renderer reads it, and nothing else crosses.
- Deleted when every reader is moved:
  - `simSnapshot.js`, `presentationSnapshot.js`, `presentationWorld.js`, `presentationPublisher.js`,
    `presentationBindMemo.js`, `snapshotFence.js`;
  - `combatDrawPacket.js` and `combatPicturePublisher.js`, which fold into the table's draw-list columns.
- `core/inputCommandSnapshot.js` is input, not publication: keep it.

### Draw batching (23 → 3)
1. **Instance layer (new, `src/render/instanceLayer/`).** One instanced draw per mesh × material for every
   dynamic body: ships, rocks, bullets, pickups, debris and wrecks.
   - Its members are filled straight from the render table, with no cohort cap.
   - It absorbs and deletes `rigidOpaqueBatch.js`, `rigidOpaqueBatchPolicy.js`, `rigidBatchShadowGate.js`,
     `opaqueMaterialBatch.js`, `materialBatchKey.js`, `batchedInstanceRenderer.js` (unwired today) and
     `instanceChunkSubmitPolicy.js`.
   - It also takes over the pools that already follow the right pattern: `asteroidInstancePool.js`,
     `creditChipBatch.js`, `weapons/energyBoltPool.js`, `weapons/ribbonPool.js` and
     `forceLanguage/weaponDischargePool.js`.
2. **Static merge (`staticBatchGeometryCache.js` survives).** It covers rooms, arena sets and scenario props.
   - `scenarioPropBatching.js` and `arenaSets/foundryStaticIndexPrefix.js` become inputs to it.
   - Before that merge, `compiledWorldDrawCommands.js` (rigid layout map) is folded into the instance layer.
3. **Effects (`combat/instancedSpritePool.js` survives).** It covers particles, flipbooks and marks.
   - `pooledPresentationMarks.js`, `forceLanguage/emergentPrimitivePools.js`, `forceLanguage/sweptSurfaceBatch.js`,
     `openFaunaBatch2Geometry.js` and `rendererPoolProducer.js` merge into it, or into the instance layer where
     the thing is a solid body.
- `presentation/combatChoreography.js` was a name-match false positive: keep it.
- **Hull leaf merging happens at cook time only.**
  - Today it is done twice. The build scripts (`scripts/lib/cockpitDomeStaticMerge.mjs`,
    `rootPartDetailMerge.mjs`, via `build-render-package-pilots.mjs`) merge leaves into the package, and
    `optimizeStaticBatches` in `src/render/visualFactory.js` merges them again at load.
  - Every hull ships already merged in its render package. The load-time merge is deleted when the instance
    layer lands.

### Readiness / admission (24 → 2): **`contentManifest.js` (what can be drawn) + `residencyManager.js` (one owner of load state)**
- Everything a run can draw is in the manifest and is resident and compiled before flight. The following are
  merged into those two owners or deleted:
  - `assetResidency`, `asyncAdmission`, `authoredAdmissionPolicy`, `flightReadySet`
  - `latePipelineAdmission`, `liveGeometryAdmission`, `openingAdmission`, `openingGpuAdmission`
  - `pipelineReadiness`, `shadowDepthAdmission`, `startupGpuResidency`, `textureReadiness`
  - `admissionSliceBudget`, `appearanceAdmissionReceipt`, `bodyAdmissionFamilies`, `crucibleWarmPackageResidency`
  - `runtime/openingAdmissionPlanning`, `runtime/residencyAdmissionQueries`, `runtime/sectorPrewarmPopulation`
- A program that compiles in flight is a manifest bug, caught by a test, never paced in.
- `vfxAdmissionPriority`, `shakeAdmission` and `core/presentationAdmission` are presentation priority, not load
  readiness. Review them at the render port: keep them only if they are not per-frame scans.
- `core/ceresWorkfleetLayoutAdmission` is simulation layout: keep it.

## 4. Render
- Render runs on its own thread: an OffscreenCanvas in a worker. Main thread = input + DOM interface only.
- The instance layer, static merge and effects are the only scene contents for gameplay; per-entity Object3D
  trees remain only for the player hull close-up and the menus/previews.
- WebGPU where available, otherwise WebGL2 with the same draw shape (phones).
  - Every program is compiled at load from the content manifest.
- Lighting:
  - Static lighting is the stored bake (`arenaSets/foundryLightBake*`, extended to other places).
  - Plus one key light, ambient, and a constant 4-light dynamic pool (`dynamicLightPool.js`).
  - The light count never changes in play, so nothing recompiles.
- Static rooms ship gameplay-distance LODs. The triangle budget is a test.
- Interface redraws only on change.

## 5. Order of work (ENGINE_PLAN Phases 4–6)
1. **Behaviour lock committed.**
   - Then the `ColumnVec3` transform table behind a flag, with all replays exact. Then the flag is removed.
2. **Bullets.**
   - Core bullets + hit events; `S1` (projectiles out of Rapier).
   - Delete the projectile body branch and the per-projectile render groups (instance layer).
3. **Pickups / debris → rocks** (with owned sleep, from patch `S2`) **→ ships/AI motor.**
   - Then the HOT story systems switch to core queries.
4. **Publication → one render table; clocks → `worldFrame`.**
5. **Render thread + instance layer + manifest residency.**
   - Batching and admission groups deleted.

Each step exits only when all replays pass (exact, or for a port "plays the same" with a lead re-record: ENGINE_PLAN
"How work is checked"), the old path is deleted (zero importers, checked by
`inventory.mjs`), and the lead has booted the game once to look.
