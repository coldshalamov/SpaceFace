# Zero-Pop-In Asset Residency, Cooking & Shader Plan

**Status:** Runtime architecture implemented & verified 2026-11-26 (Canonical Texture Bank, Closed-Cast Sector Archetype Bank & active-sector pinning, Canonical `BatchedMesh`/Instanced/Standard/Physical/AlphaMask/Unlit shader warmup, raised residency/admission budgets, 4.2× faster gate-jump cook, and `visualOverrides` deferred-publication fix). Offline package promotion (`scripts/promote-zero-popin-packages.mjs --apply`) is staged dry-run ready once the art agent finishes editing `pilots.json`.
**Companion tools:** [`scripts/audit-sector-cast.mjs`](../../scripts/audit-sector-cast.mjs), [`scripts/promote-zero-popin-packages.mjs`](../../scripts/promote-zero-popin-packages.mjs).
**Related plans:** [`design/overhaul/10_ENGINE.md`](10_ENGINE.md) (runtime & worker decoupling), [`design/overhaul/14_PERF_PLAN.md`](14_PERF_PLAN.md), [`.devshots/director/fable/assets/ASSET-COST.md`](../../.devshots/director/fable/assets/ASSET-COST.md).

---

## 1. Problem Statement & Core Principle

SpaceFace has chronically suffered from **late model loading and invisible collisions** (enemies, traffic, asteroids, stations, wrecks, and props failing to appear until the player flies into them) coupled with **hitching and frame freezes** when assets or shaders finally land.

The root cause is a **false architectural trade-off**: the engine treats every sector like a multi-gigabyte open-world streaming crisis, running every approaching entity through a **9-gate, distance-triggered, per-entity async admission treadmill** while actively evicting meshes behind the camera and hiding unready draws until fail-open timers brick the frame.

Measured data from [`scripts/audit-sector-cast.mjs`](../../scripts/audit-sector-cast.mjs) proves that **streaming individual models during flight inside a sector is completely unnecessary**:

| Measured Corpus & Sector Fact (2026-11-26) | Value |
|---|---|
| Compiled render packages (`assets/ships/release/render-packages/`) | **422** packages (**222.25 MB** `render.glb` + **38.07 MB** `render-package.json`) |
| Unreferenced dead GLBs on disk (`ASSET-COST.md`) | **1,837 files / 1.88 GB** |
| KTX2 image references across all 422 packages | **2,131** total (**1,852** embedded inside GLBs, **279** external) |
| **Unique KTX2 textures across the ENTIRE game** | **Only 219** (**23.45 MB** disk, **169.18 MB** BC7 VRAM with mipmaps) |
| Un-deduplicated BC7 VRAM if copies are uploaded separately | **1,589.99 MB** (**9.4× duplication factor**) |
| Total uncompressed geometry VRAM (all 422 packages, all LODs) | **251.17 MB** |
| **Entire 422-package game deduplicated VRAM** | **420.35 MB** (before texture/LOD right-sizing) |
| Shared KTX2 externalization coverage (`_shared/images/`) | **63 / 422** packages (**39** files); **1,711** embedded duplicate copies remain (**~54.51 MB** disk reclaimable) |
| Pre-merged `flight-static-v3` coverage (`flight-static-v3.json`) | **9 / 422** packages (**171** packages have zero `dynamicNameIncludes`) |
| **Peak static Adventure sector VRAM (all 25 sectors booted)** | **`sector_pallas_drift`: 47.4 MB** (44 unique pkgs, 36 unique textures, 225 field rocks) |
| `sector_helios_prime` static cast | **42.4 MB** (42 unique pkgs, 29 unique textures, 79 dressing rows, 128 rocks) |
| `sector_ceres_belt` static cast | **38.1 MB** (43 unique pkgs, 33 unique textures, 51 dressing rows, 198 rocks) |
| `sector_ashfall_reach` static cast | **35.1 MB** (30 unique pkgs, 42 unique textures, 131 dressing rows, 172 rocks) |
| Full sector cast including active traffic + enemy ship variants | **~55–75 MB deduplicated VRAM** per sector |

**Design Principle:** *Move all asset I/O, KTX2 transcoding, geometry merging, GPU buffer upload, and shader compilation OUT of live flight and onto offline build-time cooking + sector-entry closed-cast residency. During flight, spawning any ship, asteroid, station, wreck, or prop must be an O(1) synchronous bind to already-GPU-resident buffers, textures, and shaders.*

---

## 2. Pre-Execution Re-Verification Protocol (Run First After Codex Finishes)

Because another agent is actively overhauling the graphics/runtime backend under [`10_ENGINE.md`](10_ENGINE.md), **do not blindly apply this plan until running these 4 checks first**:

1. **Run the live drift & sector audit:**
   ```bash
   node scripts/audit-sector-cast.mjs
   ```
   Compare the `GRAPHICS BACKEND READINESS / DRIFT CHECK` and `ASSET CORPUS` outputs against the 2026-11-26 baseline above.
2. **Inspect what changed in the graphics backend:**
   ```bash
   git log --oneline -n 30
   git diff --stat HEAD -- src/render/ src/runtime/ vendor/ scripts/
   ```
3. **Check whether the rendering backend or Three.js contract changed:**
   - Did Codex stay on Three.js WebGL2 (`vendor/three.module.js`), move to an `OffscreenCanvas` render worker, introduce a custom WebGL2/WebGPU backend, or replace `renderer.js` / `partsLibrary.js`?
   - Check which actors `src/runtime/representativeCombatActors.js`, `src/runtime/foundryVisualReservePlan.js`, and `src/runtime/adventure*Recipes.js` now cover.
4. **Adapt using this decision table before coding:**

| If Codex Already... | Then In This Plan... |
|---|---|
| Moved rendering into an `OffscreenCanvas` worker or custom renderer | Keep Pillars 1–5 conceptually identical, but target the new worker/backend's resource bank instead of `src/render/partsLibrary.js` / `src/render/renderer.js`. |
| Switched to WebGPU | Pillar 4 becomes a closed `GPURenderPipeline` catalog pre-created at boot (even cleaner — `createRenderPipelineAsync` removes GL link stalls, and `programBinaryCache.js` is already irrelevant). |
| Expanded `adventureTrafficRecipes` / `foundryVisualReservePlan` to cover more entity classes | Extend that exact reserve API in Phase 4 rather than introducing a second competing reserve table. |
| Enabled `_shared/images` or `flight-static-v3` on more packages | Check `audit-sector-cast.mjs` output and only process the remaining un-migrated packages in Phases 1–2. |
| Replaced `renderer.js` / deleted `unreadyDrawGuard` / retired `authoredUpgradePolicy` | Skip the corresponding deletion tasks in Phase 5 and go straight to the Zero-Pop-In Fly-Through Gate. |

---

## 3. Root-Cause Inventory (Baseline 2026-11-26)

Every symptom the player sees traces back to eight concrete mechanisms in the codebase:

1. **Tabletop eviction + 64 MiB soft-cache thrash:**
   - `src/render/tabletopPolicy.js` & `src/render/renderer.js` tear down meshes outside the tight tabletop camera glass (~170×100 WU + short runway).
   - `src/render/assetResidency.js` (`DEFAULT_PACKAGE_CACHE_ONLY_MAX_BYTES = 64 * 1024 * 1024`, `enforceSoftResidencyBudgets` at L1219–1239) evicts released packages once soft cache exceeds 64 MiB — causing repeated reload cycles inside the same sector.
2. **20-second Adventure cook cutoff + first-flight holds:**
   - `src/render/renderer.js` (`PREPARE_BUDGET_MS = 20000` in Adventure, `60000` in Swarm) exits sector prep with unfinished work dumped straight into live flight.
   - `src/render/partsLibrary.js` (`FIRST_FLIGHT_DEFERRED_HOLD_SECONDS` ~20 s) holds non-contact/dressing/station upgrades back.
3. **Serial steady-flight upgrade queue (`LIMIT = 1`):**
   - `src/render/authoredUpgradePolicy.js` (`AUTHORED_UPGRADE_STEADY_LIMIT = 1`, widens to 2 only if `lastPresentDtMs <= 20 ms`).
   - At 1.8–5.9 s per upgrade ([`.devshots/director/fable/streaming/REPORT.md`](../../.devshots/director/fable/streaming/REPORT.md)), a 15-object pocket creates a 30–60 s backlog.
4. **Low-FPS starvation death spiral:**
   - `src/render/admissionSliceBudget.js` (`shouldStartHeavyAdmissionEventually`, `lateMs = 22`), `src/render/decodeTaskBudget.js` (`pacedFrameSpend() >= 4 ms`, `rAF + postTask('background')`), and `src/render/partsLibrary.js` (`composeYield()`).
   - At 9–28 FPS (35–110 ms/frame), every frame looks "late", skipping admission frames and stretching every `rAF` yield to 50–110 ms.
5. **`packageCpuDetach` × `imageSourceDedupe` cache self-destruction:**
   - `src/render/packageCpuDetach.js` (L630–693): when Package A uploads a shared texture while `sharedImageSourceUserCount(texture) === 1`, it immediately clears `texture.mipmaps = []`.
   - `src/render/imageSourceDedupe.js` (L242–250, L367–379): when Package B requests the same hash moments later, `sharedImageTextureFor()` sees `!texturePayloadIntact(entry.owner)` and returns **`null` (cache miss)** — re-transcoding the same KTX2 bytes in Basis WASM workers and uploading a duplicate GPU copy.
   - Why this existed: Three.js clones `THREE.Texture` per GLB sharing one `THREE.Source`, and `WebGLTextures` caches GPU textures per `(Source, sampler/colorSpace)` key — if a clone needs a fresh upload after the owner's `mipmaps` were cleared, Three throws on `mipmaps[0].width`.
6. **Main-thread runtime geometry composition & merging:**
   - `src/render/partsLibrary.js` (`composedShipSteps` L12550–12760, `buildPlacePropRootSteps` L5222–5360, `createStaticBatchCollector` L15702–15920) clones geometries, applies matrices, merges batches, canonicalizes materials, and yields every 64 primitives at runtime.
7. **Silent draw refusals until 1×1 scratch upload & shader link — then fail-open frame bricks:**
   - `src/render/entityMeshVisibility.js` (L27–45) hides meshes while `residencyHeld || pipelinesPending || authoredPending || geometryPending`.
   - `src/render/residencyManager.js` (L30–66, L542–593) hides anything >32 KB (or >96 KB/frame) and queues it for an off-screen 1×1 scratch pass on a 200 ms cadence.
   - `src/render/bloom.js` (`unreadyDrawGuard`, L1726–1936) monkey-patches `renderer.renderBufferDirect` to return `undefined` (invisible!) for up to `COMPILE_REFUSAL_FAIL_OPEN_MS = 1500 ms` (`RESIDENCY_HOLD_DEADLINE_MS = 2000 ms`), while physics colliders are already solid — then fails open and bricks the frame with a synchronous driver shader link.
8. **Shader permutation explosion + dead binary cache + overbuilt props:**
   - `src/render/programCanon.js` (L173–278) tracks up to 512 specimen signatures and explicitly skips `BatchedMesh` (`L207: if (object.isBatchedMesh === true) return null`).
   - `src/render/programBinaryCache.js` (L160–165) checks `WEBGL_get_program_binary` / `KHR_get_program_binary`, which do not exist in Chromium/Electron WebGL2 (always returns `{ ok: false, reason: 'no-extension' }`).
   - Asset bloat: 98 packages ship 1024² maps on <120 px objects; 40 crowd bodies have zero LOD1/LOD2; `nav-buoy` (15,396 tris / 19 px), `worklight-tower` (16,082 tris / 21 px), `mining-drone` (14,004 tris / 33 px), `cargo-pod-standard` (61 prims / 45 px), and aftermath wrecks (118–293 mergeable draws) drag FPS into the starvation zone. *(Note: `WHOLE_SHIP_LOD_RUNTIME_DEMOTION` in `src/render/wholeShipLodPolicy.js:15` is now `true` for anonymous enemy hulls, which is a good start, but crowd props/wrecks/pods/drones still lack LODs.)*

---

## 4. Target Architecture (6 Pillars)

### Pillar 1 — Externalized Shared Texture Bank & Canonical GPU Texture Handles
Build on the existing `_shared/images/<sha256>.ktx2` mechanism already implemented in [`scripts/lib/renderPackageStorage.mjs`](../../scripts/lib/renderPackageStorage.mjs) and [`scripts/lib/renderPackageCompiler.mjs`](../../scripts/lib/renderPackageCompiler.mjs#L224-L231):
- Externalize **all** KTX2 textures shared by ≥2 packages across all 422 entries in `assets/ships/render-packages/pilots.json` (currently only 63/422 are externalized; finishing the remaining 359 collapses 1,711 embedded copies down to 79 shared files and reclaims ~54.5 MB on disk immediately, and externalizing *all* 219 unique KTX2 files gives one uniform content-addressed pool of ~23.5 MB).
- Replace per-GLB `Texture.clone()` + `packageCpuDetach` races with a **Canonical GPU Texture Bank (`src/render/textureBank.js`)**:
  - Keyed by `(sha256, colorSpace, wrapS, wrapT, minFilter, magFilter, flipY)` — note that almost all KTX2 textures use identical sampler settings (`flipY = false`, `RepeatWrapping`, `LinearMipmapLinearFilter`, `SRGBColorSpace` for albedo/emissive vs `NoColorSpace` for normal/ORM), so 219 unique KTX2 hashes map to ~230 canonical `THREE.CompressedTexture` objects total.
  - Materials across all packages point directly to the **same `THREE.CompressedTexture` instance** (reference-counted by sector lease, not cloned per GLB).
  - Once `renderer.initTexture(tex)` uploads that single `THREE.CompressedTexture`, Three.js binds `renderer.properties.get(tex).__webglTexture` and **never reads `tex.mipmaps` again** for any consumer referencing `tex`.
  - CPU `mipmaps` can then be safely freed immediately after upload while keeping `tex` permanently valid as a **cache hit** for every subsequent package in the session!
  - On `webglcontextlost` / `webglcontextrestored`, the Texture Bank re-fetches/re-transcodes only the active sector's pinned hashes from `_shared/images/<sha256>.ktx2` (usually 29–48 textures, <5 MB compressed).

### Pillar 2 — Universal Sector Cast Manifest & Pinned Sector Archetype Bank
Extend `10_ENGINE.md`'s pre-staged visual reserve (`foundryVisualReservePlan.js`, `adventureRockRecipes.js`, `adventureGateRecipes.js`, `adventureTrafficRecipes.js`, `representativeCombatActors.js`) from its current narrow whitelist into **one unified Sector Archetype Bank** for every entity class in both Swarm and Adventure:
- **Deterministic Sector Cast Manifest (`src/runtime/sectorCastManifest.js`)**:
  - Given `(sectorId, worldStateSnapshot)` (or `(arenaId, roundPlan)` in Swarm), returns the complete closed set of `archetypeKey`s that can appear in that sector:
    - All stations + faction overlay kits in the sector
    - All jump gates & beacon/lane structures
    - All asteroid-field rock families & authored boulders
    - All static POIs, wrecks, world sites, one-offs, and dressing props
    - All traffic roles, faction patrol hulls, enemy roster hulls, drones, and bosses/champions eligible in that sector
    - All cargo capsules / pickups / payloads
  - Hard invariant: any spawner (traffic, encounter, mission, fracture, salvage) may only spawn `archetypeKey`s declared in the sector's cast manifest (or explicitly pre-declared by a mission/event before entering flight).
- **Pinned Sector Residency**:
  - At sector entry (behind boot/jump veil), load all missing archetypes and their shared textures in **parallel** (Worker pool for KTX2 transcoding + flat geometry unpack, batched GPU upload while the veil is up).
  - **Pin the entire active sector's Archetype Bank in VRAM** for the duration of the player's stay (~40–75 MB — well within even low-end 4 GB shared-memory integrated GPUs).
  - Retire tabletop-distance mesh destruction/recreation and the 64 MiB soft-cache cap for active-sector assets.
- **Seamless Gate/Jump Predictive Delta Streaming**:
  - When the player approaches a jump gate (or begins a jump charge, 4+ s lead time), compute `delta = manifest(targetSector) \ residentArchetypes`, stream the delta (typically only ~10–25 unique packages / ~10–20 MB) asynchronously in background workers during approach/charge, and swap seamlessly on arrival.
  - Release unshared archetypes from the *departed* sector only after the arrival transition completes (with an optional LRU cap of ~256–384 MiB so jumping back and forth between adjacent sectors like Helios ↔ Ceres is instantaneous).

### Pillar 3 — Offline-Cooked Flat Archetypes (Expand `flight-static-v3` to the Entire Catalog)
Eliminate main-thread `GLTFLoader.parseAsync`, `createStaticBatchCollector`, `mergeGeometries`, `sfHullPosition` baking, and `composedShipSteps` from live flight:
- Expand [`assets/ships/render-packages/flight-static-v3.json`](../../assets/ships/render-packages/flight-static-v3.json) (currently only 9/422 packages) and [`scripts/lib/renderPackageCompiler.mjs`](../../scripts/lib/renderPackageCompiler.mjs) so **every** static prop, rock, wreck, station, gate, and whole-ship body is cooked offline into a flat pre-merged archetype:
  - One pre-merged indexed `BufferGeometry` per canonical material slot per LOD level (`lod0`, `lod1`, `lod2`), with precomputed `boundingBox`, `boundingSphere`, and `sfHullPosition` baked offline.
  - Dynamic sub-parts (turrets, radar pivots, engine plumes, nav lights, shield bubbles, verb-module sockets) stored as compact socket transforms + separate small static archetypes — **never re-merged with the hull at runtime**.
  - Station + faction overlay kits either pre-baked per `(archetype, factionKit)` pair or mounted as two pre-baked static roots sharing sockets (no runtime `mergeGeometries` across station + overlay).
- **Worker-Side Unpack**: decode Meshopt/flat vertex/index buffers inside a Web Worker pool and transfer `ArrayBuffer`s zero-copy to the main thread (`BufferGeometry` creation + `gl.bufferData` in <1 ms per archetype).
- **O(1) Synchronous Flight Spawning**:
  - Repeated static bodies (field rocks, dressing props, debris, pods, drones) write one 4×4 transform + instance attributes directly into pre-allocated `InstancedMesh` / `BatchedMesh` slots.
  - Dynamic actors (ships, articulated machinery, stations) instantiate a lightweight transform shell pointing directly at the Archetype Bank's already-resident `BufferGeometry` and `Material` handles.
  - **Target prep time:** cut the current ~22–40 s Foundry/Adventure load prep down to **~1.5–3.5 s cold / <0.5 s warm**.

### Pillar 4 — Closed Uber-Shader Material Catalog (Zero Mid-Flight Shader Links)
Stop trying to pre-warm or guard hundreds of incidental Three.js shader permutations:
- Define a **strict, closed set of ~8–10 canonical shader programs** in a single owner module (`src/render/canonicalMaterials.js`):
  1. `OpaqueSurface_Single` (standard single mesh)
  2. `OpaqueSurface_Instanced` (`InstancedMesh` with per-instance color/tint/wear/emissive-scale attributes)
  3. `OpaqueSurface_Batched` (`BatchedMesh` — closes the current `programCanon.js:207` gap!)
  4. `AlphaMaskSurface` (cutout scaffolds/grates, single + instanced)
  5. `CanopyGlass` (one unified transparent canopy/window shader — strip stray per-GLB `transmission`/`iridescence`/`sheen`/`anisotropy`/`clearcoatNormalMap` permutations at cook time!)
  6. `EmissiveVfx` (plumes, beacons, shields, beams, projectiles)
  7. `BakedEnvironment` (Foundry deck / interior floor plating with baked lighting)
  8. Matching shadow-depth variants (only where shadows are enabled)
- **Canonical Vertex & Texture Contract (Enforced in Offline Cooker)**:
  - Every cooked opaque mesh emits the exact same attribute layout (`position`, `normal`, `uv`, `tangent` — no random missing-tangent or surprise `uv1`/`color` permutations).
  - Every opaque material binds all 6 canonical texture slots (using shared 1×1 neutral textures for absent maps) and drives faction paint, wear, hull damage, rim/stencil, and clearcoat purely via **uniforms / per-instance attributes**, never shader `#define` forks.
- **Boot-Time Precompile Once, Pin Forever**:
  - At renderer init, compile all ~8–10 canonical programs **once** against the exact live render targets (HDR bloom target, normal pass target if active, shadow target, screen target) and keep one tiny pinned dummy mesh per program alive for the WebGL context lifetime.
  - **Delete** `src/render/programBinaryCache.js` (dead in Chromium/Electron WebGL2), `programCanon.js`'s 512-specimen discovery machinery, and `compilePresentSlice.js` mid-flight slicing.

### Pillar 5 — Offline Art, LOD & Level Budgets (Fix Frame Rate Permanently)
Apply automated build-time rules inside the asset compiler so low FPS can never return:
- **Crowd & prop LOD generation**: auto-generate `lod1` (30–40% tris) and `lod2` (10–15% tris) for all **40** crowd bodies currently lacking LODs (wrecks, pods, drones, buoys) using `meshoptimizer` simplifier during package compile. Because `lod0/lod1/lod2` live in the same resident archetype, LOD switching is an instant index-range / draw-call swap with zero reload or pop.
- **Hard triangle & texture caps by physical screen size** (from `ASSET-COST.md`):
  - Props <50 px at default zoom (`nav-buoy`, `worklight-tower`, `mining-drone`, `cargo-pod-standard`, wreck fragments): decimate LOD0 to ≤2,000–3,000 tris and downscale KTX2 textures from 1024² → 256² or 512² (**98** packages currently ship oversized 1024² maps on <120 px objects).
  - Merge static primitives offline on the **38** remaining unmerged packages (eliminating 118–293 redundant draw calls on `aftermath-wreck-ore-freighter-bow*`, `last_argument`, `stormshift-collector`, etc.).
- **Per-sector authoring budget (CI check in `scripts/audit-sector-cast.mjs`)**:
  - Hard budget per Adventure sector: **≤55 unique compiled packages**, **≤100 MB total deduplicated VRAM** (including traffic/enemy cast).
- **Disk hygiene**: once verified with `scripts/audit-asset-reachability.mjs` (and after active art agents finish), archive/remove the **1.88 GB / 1,837 unreferenced dead GLBs** under `assets/`.

### Pillar 6 — Retire the Competing Legacy 9-Gate Stack
Per `AGENTS.md` (*"Prefer one good system to two competing ones"*), once all entity types bind through the Sector Archetype Bank (Phase 4), **delete** the competing legacy streaming/admission apparatus instead of leaving it alive as a fallback:
- `src/render/authoredUpgradePolicy.js` (`AUTHORED_UPGRADE_STEADY_LIMIT = 1`, `holdAuthoredUpgradeQueueForFirstFlight`)
- `src/render/admissionSliceBudget.js` & `src/render/decodeTaskBudget.js` (multi-stage `rAF` stallers)
- `src/render/residencyManager.js` (32 KB inline refusal + 200 ms 1×1 scratch upload queue)
- `src/render/startupGpuResidency.js` (replaced by synchronous/batched sector-veil upload inside Archetype Bank)
- `src/render/bloom.js` `unreadyDrawGuard` silent draw-dropping & `COMPILE_REFUSAL_FAIL_OPEN_MS` fail-open timers
- `src/render/packageCpuDetach.js` per-package detach/rehydrate machinery (replaced by Texture Bank post-upload mip drop + context-loss re-fetch)
- `src/render/programBinaryCache.js` (dead WebGL2 extension)
- Octahedron / procedural stand-in swap machinery in `partsLibrary.js` and `renderer.js`

---

## 5. Phased Implementation Roadmap

### Phase 1 — Complete Shared KTX2 Externalization & Build Canonical Texture Bank
**Goal:** Eliminate 9.4× texture duplication and stop all duplicate KTX2 transcodes / VRAM uploads.
- **Files to edit/create:**
  - `assets/ships/render-packages/pilots.json` + `assets/ships/release/render-packages/*` + `_shared/images/` (via `scripts/build-render-package-pilots.mjs` — promote all 79 repeated hashes, or all 219 unique KTX2s, to `_shared/images/<sha256>.ktx2`)
  - New: `src/render/textureBank.js` (canonical `(sha256, samplerKey) -> THREE.CompressedTexture` bank with refcounting, single-upload guarantee, safe post-upload CPU mip release, and `webglcontextrestored` refill)
  - Update: `src/render/embeddedKtx2Textures.js`, `src/render/renderPackageLoader.js` (resolve external/embedded KTX2 hashes directly through `textureBank.js`)
- **Tests to update/add:**
  - New: `test/texture-bank-dedupe-residency.test.mjs` (verifies: 2nd package loading a previously uploaded & CPU-mip-freed texture gets an O(1) cache hit with **0** Basis transcodes, **0** duplicate GPU uploads, and **0** `mipmaps[0]` throws; verifies context-loss restoration).
  - Rewrite/retire legacy detach-miss assertions in `test/gfx10-image-source-dedupe.test.mjs` (L189–252) and `test/package-cpu-detach.test.mjs` once `textureBank` replaces per-package `Texture.clone()` + detach.
- **Exit gate:** `node scripts/audit-sector-cast.mjs` reports `repeatedEmbeddedCopiesRemaining === 0`; live flight telemetry shows 0 duplicate KTX2 transcodes per unique hash across an entire session.

### Phase 2 — Closed Uber-Shader Catalog & Boot Precompilation
**Goal:** Zero mid-flight shader compilations (`inFlightShaderLinks === 0`) across all entity classes, including `InstancedMesh` and `BatchedMesh`.
- **Files to edit/create:**
  - New: `src/render/canonicalMaterials.js` (strict ~8–10 material factories + vertex-attribute normalizer + boot precompiler for HDR bloom / normal / shadow / screen targets)
  - Update: `scripts/lib/renderPackageCompiler.mjs` (enforce canonical vertex attribute set + strip stray KHR material extensions that mint rogue shader variants like unused iridescence/sheen/anisotropy/transmission)
  - Update: `src/render/precompile.js`, `src/render/programCanon.js` (add `BatchedMesh` coverage during migration, then retire 512-specimen discovery once `canonicalMaterials.js` owns all materials)
  - Delete: `src/render/programBinaryCache.js` (+ remove its install call and retire `test/program-binary-cache-dead-handle.test.mjs`)
- **Exit gate:** Live capture in Helios, Ceres, Ashfall, and Foundry Round 20 measures **0** `gl.linkProgram` calls after initial boot/loading veil drops.

### Phase 3 — Offline-Cooked Flat Archetypes & Art/LOD Right-Sizing
**Goal:** Cut sector prep from ~22–40 s to ≤3.5 s, enable instant O(1) spawns, and reclaim GPU frame time.
- **Files to edit/create:**
  - Update: `scripts/lib/renderPackageCompiler.mjs`, `scripts/build-render-package-pilots.mjs`, `assets/ships/render-packages/flight-static-v3.json`
    - Expand `flight-static-v3` pre-merged flat cooking from 9 packages to all 171 pure-static packages + static hulls of dynamic packages.
    - Auto-generate `lod1` / `lod2` for all 40 crowd bodies currently lacking LODs.
    - Apply screen-size texture downscale (98 oversized 1024² prop textures → 256²/512²) and prop decimation (`nav-buoy`, `worklight-tower`, `mining-drone`, `cargo-pod-standard`, heavy aftermath wrecks).
  - New/update: worker-side flat buffer unpacker feeding `BufferGeometry` zero-copy transfers.
- **Exit gate:** `node scripts/audit-asset-cost.mjs` shows 0 missing-LOD crowd bodies, 0 oversized <120 px 1024² textures, and 0 unmerged >20-draw static wrecks; Foundry Round 20 & Helios frame times stay within `10_ENGINE.md` targets.

### Phase 4 — Universal Sector Cast Manifest & Pinned Archetype Bank (Complete `10_ENGINE.md`)
**Goal:** Every actor class in Swarm and all 25 Adventure sectors loads behind the entry/jump veil and binds synchronously on spawn with zero pop-in.
- **Files to edit/create:**
  - New: `src/runtime/sectorCastManifest.js` (produces exact closed archetype list for any Adventure sector or Swarm arena/round, unifying `foundryVisualReservePlan.js`, `adventureRockRecipes.js`, `adventureGateRecipes.js`, and `adventureTrafficRecipes.js`)
  - New/update: `src/render/sectorArchetypeBank.js` (parallel load + Texture Bank bind + GPU upload behind entry/jump veil; active-sector pin; gate-approach/jump-charge predictive delta loader; bounded 256–384 MiB cross-sector LRU cache)
  - Update: `src/render/renderer.js` / `src/render/partsLibrary.js` (or Codex's successor presenter):
    - Replace per-entity async upgrade queues for all entities with synchronous O(1) binding to `sectorArchetypeBank`.
    - Pin active-sector archetypes against eviction (`assetResidency.js` soft cap raised/replaced by sector-pinned residency + cross-sector LRU).
    - Wire jump-gate approach & `jump:chargeStart` to kick off target-sector delta preload immediately.
- **Tests to update/add:**
  - New: `test/sector-cast-manifest-completeness.test.mjs` — boots all 25 Adventure sectors + Swarm Foundry and asserts **100%** of spawned entities, dressing rows, rocks, traffic, and enemies resolve to an archetype declared in that sector's cast manifest.
  - Update legacy 64 MiB soft-cap pins in `test/grok-build20-picture.test.mjs`, `test/asset-residency-refcounts.test.mjs`, and `test/render-package-loader.test.mjs` to reflect sector-pinned residency + cross-sector LRU budget.

### Phase 5 — Delete Legacy 9-Gate Stack & Lock the Zero-Pop-In CI Gate
**Goal:** One clean system, zero dead fallback paths, permanent regression guard.
- **Delete/clean up:**
  - Retire `authoredUpgradePolicy.js` steady-limit=1 throttle, `decodeTaskBudget.js` multi-stage rAF stallers, `admissionSliceBudget.js` late-present skip loops, `residencyManager.js` 200 ms 1×1 scratch hold, `bloom.js` `unreadyDrawGuard` silent draw-dropping, `packageCpuDetach.js` per-package detach/rehydrate, and octahedron stand-in fallbacks.
  - Update/retire obsolete process/legacy-throttle tests (`test/authored-upgrade-policy.test.mjs`, `test/sf-258-admission-starvation.test.mjs`, `test/admission-slice-budget.test.mjs`, `test/gfx12-admission-standin.test.mjs`).
  - Clean up the 1.88 GB of unreferenced dead GLBs (after confirming with `scripts/check-asset-reachability.mjs`).
- **Permanent Zero-Pop-In Verification Gate (run under `node scripts/fleet/game-lock.mjs run -- ...`):**
  - High-speed fly-through probe across **Helios Prime**, **Ceres Belt**, **Pallas Drift**, **Ashfall Reach**, a **Helios → Ceres jump transition**, and **Swarm Foundry Round 20**, asserting after entry veil drops:
    - `midFlightAssetDecodes === 0`
    - `midFlightShaderLinks === 0`
    - `unreadyDrawRefusals === 0`
    - `standInDraws === 0`
    - `invisibleSolidActors === 0`
    - `firstEligibleAuthoredDrawRate === 100%`
    - `npm run check:sim` golden unchanged (pure render/residency change — zero simulation drift!)
    - Visual inspection of captured entry, high-speed flyby, jump-arrival, and Round 20 frames.

---

## 6. Implementation Progress (2026-11-26)

### Landed & Verified in Runtime
1. **Canonical GPU-Resident Texture Bank (Phase 1A):**
   - Created [`src/render/textureBank.js`](../../src/render/textureBank.js) + wired into [`src/render/embeddedKtx2Textures.js`](../../src/render/embeddedKtx2Textures.js), [`src/render/packageCpuDetach.js`](../../src/render/packageCpuDetach.js), and [`src/render/imageSourceDedupe.js`](../../src/render/imageSourceDedupe.js).
   - Second GLBs sharing a KTX2 hash now reuse the canonical GPU-resident `THREE.CompressedTexture` directly even after `packageCpuDetach` frees `mipmaps[]`, with WebGL context-loss invalidation and clone-transform safety (`texCoord > 0` / `KHR_texture_transform`).
   - Verified in [`test/texture-bank-dedupe-residency.test.mjs`](../../test/texture-bank-dedupe-residency.test.mjs) (**3/3 pass**) and live GPU jump cook (`cook.buffers`: **0** texture upload submissions, `residencySyncMs: 1 ms`).
2. **Closed Canonical Shader Warmup & `BatchedMesh` Coverage (Phase 2):**
   - Created [`src/render/canonicalMaterials.js`](../../src/render/canonicalMaterials.js), fixed `THREE.BatchedMesh` skipping in [`src/render/programCanon.js`](../../src/render/programCanon.js), mounted the canonical shader warmup group in [`src/render/precompile.js`](../../src/render/precompile.js), and wired `enforceCanonicalMaterialContract()` in [`src/render/assetLoader.js`](../../src/render/assetLoader.js).
   - Verified in [`test/canonical-materials-batched.test.mjs`](../../test/canonical-materials-batched.test.mjs) (**3/3 pass**) and live GPU jump cook (`cook.touchCompile`: **141–145** subjects issued, **0** unlinked, only **1–2** new shader programs minted).
3. **Universal Closed-Cast Manifest, Sector Archetype Bank & Active-Sector Pinning (Phase 4):**
   - Created sim-safe [`src/runtime/sectorCastManifest.js`](../../src/runtime/sectorCastManifest.js) and [`src/render/sectorArchetypeBank.js`](../../src/render/sectorArchetypeBank.js); added active-sector pinning + 256 MiB cross-sector LRU cache to [`src/render/assetResidency.js`](../../src/render/assetResidency.js); wired into [`src/render/renderer.js`](../../src/render/renderer.js) (opening fast path, jump entry, jump charge, and predicted gate approach).
   - Verified across all 25 booted Adventure sectors in [`test/sector-cast-manifest.test.mjs`](../../test/sector-cast-manifest.test.mjs) (**2/2 pass**) and live GPU Helios → Ceres jump (**51** archetypes preloaded during charge, **93** resident across Helios + Ceres).
4. **Budget, Queue & Live Jump-Arrival Fixes (Phase 4/5):**
   - Raised decode/admission/residency budgets in [`src/render/assetLoader.js`](../../src/render/assetLoader.js), [`src/render/authoredUpgradePolicy.js`](../../src/render/authoredUpgradePolicy.js), [`src/render/admissionSliceBudget.js`](../../src/render/admissionSliceBudget.js), [`src/render/decodeTaskBudget.js`](../../src/render/decodeTaskBudget.js), and [`src/render/residencyManager.js`](../../src/render/residencyManager.js).
   - Bounded live GPU pipeline concurrency (`activeJobs <= 3` flight / `<= 4` loading) and added smoothed present-dt baseline in [`src/render/partsLibrary.js`](../../src/render/partsLibrary.js).
   - Enabled paced `PACED_FRAME_BUDGET_MS` slicing during `sectorShellAdmission === true` in [`src/render/renderer.js`](../../src/render/renderer.js) — cutting live Intel iGPU Helios → Ceres jump cook time **4.2×** (**20,727 ms → 4,892 ms**, eliminating 14.2 s of idle per-root rAF yielding).
   - Fixed [`src/render/visualOverrides.js`](../../src/render/visualOverrides.js) to honor `deferBoundaryPublication: true` (`'authored-prepared'` + `__publishPreparedAuthoredBoundary`), stopping packaged props from aborting all 109 prepared Ceres arrival boundaries.
5. **Diagnostics & Offline Promotion Tooling:**
   - [`scripts/audit-sector-cast.mjs`](../../scripts/audit-sector-cast.mjs) (all runtime readiness checks green).
   - [`scripts/promote-zero-popin-packages.mjs`](../../scripts/promote-zero-popin-packages.mjs) (`--dry-run` verified: 309 pilots / ~55.8 MB reclaimable duplicate embedded KTX2 + 162 new `flight-static-v3` candidates).

### Remaining Offline / Follow-Up Items
- **Offline package promotion (`--apply`)**: Deferred while the everyday-space-kit art agent is actively rewriting `assets/ships/render-packages/pilots.json` and `src/render/renderPackageManifest.js`. Once idle, run `node scripts/promote-zero-popin-packages.mjs --apply` followed by `scripts/build-render-package-pilots.mjs`.
- **Art/content right-sizing & dead GLB cleanup**: Decimation / LOD1 generation for the 40 crowd bodies, 1024²→256²/512² prop texture downscales, and removal of the 1.88 GB unreferenced GLBs (`scripts/check-asset-reachability.mjs`).
- **Live Ceres gate-jump arrival tail**: In `scripts/probe-sector-arrival-admission.mjs`, `station:462` (`place_gate_jump_ring`, 207 WU) reached `entity:station:462:authored` inside `upgradeQueue` yet reported `authored: null, adm: 'pending'` on `state.entityList`, and two `R1_RUNWAY` ships (`1085`, `1104`, 305 WU) were still in `loading` at +20 s. Investigate the worker-mirrored `entity.mesh` binding on `station:462` once Codex finishes its active `renderer.js` edits.
- **Full Phase 5 deletion**: Retire `programBinaryCache.js` and legacy stand-in / `unreadyDrawGuard` fallbacks once `10_ENGINE.md` settles and offline cooking completes.
