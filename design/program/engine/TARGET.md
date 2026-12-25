# SpaceFace engine target

Follow one Rope release from the key to the collision, the payout and the next picture.
Swarm and Adventure share that path. The expensive cases differ. A pack breaking apart
stresses contact and retirement, a busy port stresses queries, and Continue has to restore
the right ship, cargo and attachments before control returns.

This map describes the running engine. Each **target** points to its owner in the
[work list](../../../plans/first-hour/fh2-jobs.json). See [invariants](INVARIANTS.md)
for the numbered contracts, [playable flight](../../overhaul/10_ENGINE.md) for the
player's acceptance criteria and [performance](../../../plans/first-hour/PERFORMANCE-PLAN.md)
for budgets and dated measurements.

## 1. Frame ownership

| Boundary | Running code | What must survive the handoff |
|---|---|---|
| Device to worker | `src/core/inputCapture.js` captures key and pointer descriptors. `src/core/inputRing.js` queues commands and folds continuous samples between edges. `src/systems/input.js` applies device input. | A tap between frames is still a press. Keep the aim and the life the pilot saw with that press. |
| Worker to page | `src/core/wholeSimBrowserWorker.js` advances the world. `src/core/simLaneMain.js` receives published state, events and durable results. | Only the simulation settles a hit, changes custody or awards cargo. The renderer can miss a picture without repeating any of them. |
| Page to display | `src/core/presentationRunner.js` drives presentation. `src/render/renderer.js` prepares and submits the WebGL2 scene. HUD and audio also run on the page. | Camera, hull, Rope sockets and cues must agree on the body and instant shown. |
| Loading and saving | `src/core/loadSession.js` scopes opening work. `src/save/saveSystem.js` coordinates save capture and the save worker. | A result belongs to the launch or save generation that requested it. A canceled launch cannot replace a later world. |

The player boot in `src/main.js` checks cross-origin isolation, shared memory and WebGL2
through `src/core/bootCapability.js`. The worker owns the simulation even if the display stalls.
A fresh seeded worker for New Game and Again (target, LIFE-43) and a separately staged
restore for Continue, Load and F9 (target, LIFE-45) replace in-place run changes.
An Adventure crossing stays in the same worker (target, LIFE-49).

## 2. Simulation and contact

**Order.** `src/sim/schedule.js` declares the systems, modes, clocks and update order.
`src/core/authoritativeSimStep.js` applies input and runs the scheduled updates in one
loop with optional recording. AI precedes flight, weapons precede physics, and physics
precedes combat and the tether gameplay update. A Rope already attached applies its
spring before the native solve. A new press and an existing constraint enter at different
points in the step.

**Identity.** `src/core/entity.js` recycles ids and stamps each occupant with a generation.
`src/core/transformTable.js` stores current position, previous position and velocity in
columns. `ColumnVec3` exposes a vector view. The linked slot order preserves spawn order
when a slot is reused. Keep the occupant generation with any reference that can outlive
the step, including a delayed hit and a draw binding.

**Candidates.** `src/core/spatialQuery.js` builds the step query with `src/core/csrGrid.js`,
caches cover and tracks mid-step changes. `queryStepCandidates` handles a radius or a
segment. Consumers still use `src/core/spatialHash.js` too. Moving the core, combat and AI
readers (target, SIM-12) and the remaining readers (target, SIM-13) retires that second
grid. Preserve candidate order and the exact narrow test. A bolt crossing a cell boundary
and a pilot looking for cover need different tests.

**Bodies and shots.** `src/core/sg02DynamicBodyOwner.js` owns the Rapier bodies.
The attachment, contact, sleep and floor rules live under its physics helpers (I9–I11).
Plain bullets fly outside Rapier. `src/core/projectileFlight.js` holds a module-level
`ProjectileStore` from `src/core/projectileStore.js` and runs the flight kernel.
`src/core/physics.js` sweeps for hits. Store ownership per world (target, SIM-17)
and removal of the plain bolt entity shells (target, SIM-21) are separate changes.

**Consequences.** `src/systems/collisionConsequences.js` listens for physical impacts.
Damage, ownership and rewards belong to the deciding step. A rock released into another
ship needs the original actor, contact direction and closing speed even if the rock breaks.
Capture bolt hit data before listeners can change it (target, SIM-18).
Pilot sensing by occupied wing (target, SIM-23) and one helm decision per pilot life
(target, SIM-24) must preserve warnings and urgent responses.

## 3. Publication and time

1. **Earn a step.** The worker runs `FlightStepClock` in `src/core/flightPacing.js`,
   derived from `FixedStepClock` in `src/core/clock.js`. A turn can take up to four
   fixed 60 Hz steps within a 14 ms work budget. Extra whole debt is shed and the
   fractional phase survives. Three or more hostiles within 900 world units request
   0.88× speed with a 440 ms ease each way. This is a gameplay effect. A slow display
   never supplies the target tick.
2. **Publish the result.** The shared flight path writes RTB2 in `src/core/renderTable.js`.
   Version 10 has eight slots. A slot includes body rows, player vitals, structural
   sequence, beams, tether and projectiles. Each scheduled step carries its mean rate
   and deadline separately from the actual publication timestamp. A frozen keepalive
   consumes a scheduled slot without publishing a new gameplay picture.
3. **Read a picture.** The reader offers four ticks of history. Main's `DisplayClock`
   still blends from the latest publication timestamp using the page's eased rate.
   `src/render/snapshotFence.js` selects the display sample. The renderer uses both
   `src/render/presentedFrameRecord.js` for poses and camera and `src/render/worldFrame.js`
   for time. Building the common record in the frame host (target, TIME-9), moving
   hulls and combat off DisplayClock (target, TIME-10) and removing the page ramp
   (target, TIME-11) keep every drawer on the same bracket. Snap across a change of
   world or occupant. Never blend a new ship from the position of a dead one.
4. **Deliver facts in order.** `src/core/leanTransport.js` consumes ordered ring records,
   overflow data and durable messages alongside the replaceable picture. A skipped pose
   cannot cancel a save, press or reward. Gating each picture on its required event
   prefix belongs to the publication change (target, LIFE-27).

The transport can also send an RTB2 roster by transfer. The compact PSE1 codec in
`src/core/simPoseTable.js` serves the pose-only case without a render-table writer.
These are alternatives to the shared roster. Retiring the pose codec (target, LIFE-8)
and restricting the player transport to shared RTB2 (target, LIFE-W2) have different scope.

## 4. Arrival, rendering and cost

**Opening.** The load requirement (`createLoadRequirement` in `src/core/loadSession.js`)
is the one verdict for a first picture. `OPENING_ADMISSION_HANDLES` there only label
progress. `src/render/pipelineReadiness.js` and `src/render/residencyManager.js` still
stage and guard draws. A shader link says nothing about whether a particular mesh and
its textures reached this graphics context.

The Swarm and title sets (target, LOAD-10) and Adventure and player sets (target, LOAD-11)
specify what can appear before the next transition, including later waves, fits and
breakage. The per-context link gate owns completion and stock-program recovery
(target, LOAD-20). A context change invalidates the old GPU work. Keep the save
available on failure.

**Submission.** `src/render/instanceLayer/instanceLayer.js` uses InstancedMesh for
a single geometry and BatchedMesh for multi-geometry fittings. It also owns the rock
pool. Retained bindings (target, DRAW-8) and a visible list per view (target, DRAW-27)
must preserve articulated joints, picking, transparency and shadows.

**Materials and light.** `src/render/sharedMaterialRoles.js` names surface roles and
`src/render/materials/registry.js` owns shared finishes and surfaces.
`src/render/nocturne/bridge.js` sets `NOCTURNE_GPU_POINTS` to two. The pool in
`src/render/dynamicLightPool.js` assigns requests to those lights. Routing every
effect light through it remains work (target, FX-11). Keep the impact, fuse and
Rope cues readable when a request loses its light.

**Cost.** `src/render/opaqueStateSort.js` counts program and material changes and
distinct lit and effect materials within opaque passes. Read those counts alongside
uploaded bytes, preparation, submission and GPU time. The [rendering guide](../../../docs/systems/rendering.md)
explains what the counters cover. The moving fight on the reference laptop decides
whether the pilot can see and control the result.

## 5. The drawing core (plan, 2026-12-25)

Copy Godot's layout in our own code: one server owns every drawn instance behind a handle
(`renderer_scene_cull.h`), one loader keeps one record per asset (`resource_loader.h`), a
material is a key onto a shared shader (`material.h`). No outside engine, no second
renderer. Nothing in `src` reads `SF_RENDER_PATH`, so never compare stills across it.

### 5.1 The interface

These are target names; do not grep for them. Each call moves into an existing owner,
with no new layer beside it. For rocks, `drawn` already exists as `readAsteroidDraw`.

| Call | Meaning | Owner |
|---|---|---|
| `load(asset, {blocking}) -> record` | One record per asset, shared by all callers | `admitAuthoredAssetTask`, `createAssetResidencyRegistry` |
| `add(base, life, {cast, receive, order}) -> handle` | One drawn part of a record, a generated recipe or an effect's own mesh. `life` is a token the core only compares | `instanceLayer/`, `partsLibrary.js` |
| `pose(handle, matrix)` | Move it | same |
| `look(handle, row)` | The per-instance row `writeSurface` packs today (`instanceAppearance.js`). Never makes a material | same |
| `drawn(handle, out) -> boolean` | Is it on screen, and with which matrix | same |
| `hit(handle, ray, out) -> boolean` | Nearest drawn surface: point, normal, geometry and the matrix on screen, so a mark can lie on its triangles | same |
| `remove(handle)` | The one way to free. Safe twice. Shared data drops by count | same |

The core never reads entity ids: picking returns a handle for the caller to look up.

What the calls must carry:

- **Moving parts.** A handle is one rigid part; the loader refuses skins and morphs. Motion code
  keeps the joints and calls `pose` for each part that moved. Sockets stay record data.
- **Paint and damage.** The row holds paint colour, roughness, metalness, emissive, environment
  strength, accent, wear, lamp phase, flash colour, frost, rim, seam and strike. `writeSurface`
  reads the paint values from a source material; they become row numbers, so no material exists
  only to carry them. A part that borrows a private material to flash (`hullHitFlash.js`) gets a
  row before it moves over.
- **Glass.** Transparent draws are never pooled: one draw each, sorted, with the order set at
  `add`. The rock pool already refuses them.
- **Shadows.** Cast and receive belong to a mesh in three.js, so they are part of the pool key.
  The core reports caster changes; the existing bounded cadence decides when to redraw the map,
  never once per pose (`_syncAsteroidInstanceSubmission` says why).
- **Lost context.** Handles survive. `drawn` is false until the record is ready again, and the
  core rewrites the instance rows.
- **Effects** that rewrite their own buffers (particles, ribbons, beams, contact marks, sky)
  `add` their mesh once, keep writing its buffers and `remove` it.

### 5.2 What only the core may do

The core is `instanceLayer/`, `assetLoader.js`, `renderPackageLoader.js`,
`residencyManager.js`, `pipelineReadiness.js` and, until split, the add, load and free
parts of `renderer.js` and `partsLibrary.js`. Only it adds to the scene, frees GPU data,
makes or patches materials, loads or uploads textures, compiles, hides the unready and
records upload proof. Everything else asks.

- Never ask "is it drawn?" with `.visible` or a child walk. A pooled leaf is hidden and
  still on screen. Use `drawn` and `hit`.
- Never keep engine state in `userData`: `BufferGeometry.copy`, so `clone()`, shares the
  object. Upload proof belongs in a `WeakMap` the core holds.

These counts may fall and never rise. Each is `git grep -nE '<pattern>' -- src/render | wc -l`,
taken at d6744b53ea. Re-count at the commit that locks them.

```
161  scene\.add\(
513  new (THREE\.)?(Mesh(Standard|Physical|Basic|Lambert|Phong|Depth)Material|(Raw)?ShaderMaterial|SpriteMaterial|PointsMaterial|LineBasicMaterial)\(
 41  onBeforeCompile *=([^=]|$)
 16  new THREE\.TextureLoader\(
 16  \.initTexture\(
 11  \.(pipelinesPending|geometryPending) *=([^=]|$)
```

File lines too: `renderer.js` 23,411, `partsLibrary.js` 19,451, `vfx.js` 15,709,
`residencyManager.js` 9,833, `visualFactory.js` 8,413. The limit tool already exists:
`scripts/engine/check-arch.mjs` with `ratchets.json`, run on GitHub as `check:arch`. Its
`largeFiles` row already matches these line counts. Slice 2 adds the pattern counts above
as rows there. No second tool.

### 5.3 One loading state

A record moves `requested -> decoded -> uploaded -> linked -> ready`, or `failed` with
its cause, and carries `currentResidencyContextGeneration()`. A lost graphics context
moves it back: to `requested` where the CPU copy was released after upload
(`packageCpuDetach.js` re-reads `render.glb`), otherwise to `decoded`. Only the core advances it.

The only answer about a whole picture is the requirement verdict: `pending`, `ready`,
`retry` or `back`. Launch and Continue block on it. A sector jump asks in the background
and draws nothing unready. Do not add another flag. Slices retire `picture.ready`,
`picture.prepared`, `census.requiredPackageAdmission`, `sessionLiveSectorCookedId` and
`_firstPresentGpuReady`, and fold `pipelinesPending`, `geometryPending` and
`RESIDENCY_HELD` into one core hide flag.

### 5.4 Master materials

Families follow `sharedMaterialRoles.js` and the baked table
(`flightPrograms.generated.js`, 57 programs of `FLIGHT_PROGRAM_BUDGET` 64):

- Painted (hull, station): `illustrated*`, `body*`, `steel`, `tool`, `diffuse`.
- Rock: `triplanar*` and the common-rock geology patch.
- Glass (canopy, glass): physical glass and `prism`.
- Light (plume): the effect families in the table, plus `sprite`, `basic`, `parallax`.

A new look is a texture or number on a family. A new program is a `programTable.js` row plus
`world-stills.mjs programs --bake`. Shared materials come from `materials/registry.js`.

### 5.5 Slices, in order

Every slice deletes its old path as it lands, lowers net lines, adds no draw calls or
programs, matches stills recorded before it and shows any new look in motion. Speed claims
need a reading. LOAD-21, LOAD-27 and DRAW-9 have landed; these slices finish their work.

1. **Rocks**, in two landings.
   **1a** deletes the unreachable rock surface family (`rockFamilyLibrary.js`, its load,
   re-skin, test and textures) and gives each rock geometry its own upload record.
   **1b** lets pooled rocks take, draw and carry scars through `readAsteroidDraw`. It is a
   fix that adds lines, starts after 1a, and the net drop is counted across the pair.
2. **Dead loading code, plus the count rows.** Dead because the renderer always sets
   `prepareLiveSectorBeforeFlight` and `main.js` passes no `waitForGpuResources`: the Swarm
   `else` branch in `waitForOpeningFirstPicture` with `waitForOpeningGpuResources`,
   `settleOpeningCompositionTail` and `liveSceneCook.js` (keep `render.cookLiveSceneGpu`,
   which is `flightCook.cook`); `settleRequiredPackageAdmission`, the pending branch in
   `newGameStartTransition.js` and the two options `main.js` feeds it
   (`readPackageAdmission`, `awaitSettledPackageAdmission`);
   `commitRequiredPackageAdmission`; the `!required` branches of `openingGpuResources.js`;
   `createRevealAdmission`; `materialLibrary.js` with its import and
   `configureMaterialLibrary` call in `visualFactory.js`. Keep classify and remember package
   admission: `waitForOpeningFirstPicture` still calls both. Many tests drive these; edit
   the mixed ones rather than deleting them whole.
3. **One free path.** Move `disposeDetachedObject` out of `partsLibrary.js`; delete the
   eight `dispose*Visual` walkers in `characters/`. Keep Rubric's skin release.
4. **Rocks under one owner.** `add` and `remove` replace the four
   `registerAsteroidBaseLeaf` sites, `rekeyAsteroidInstanceEntity` and reads of
   `asteroidInstanceAdopted` outside the pool. Upload proof moves to the core's `WeakMap`.
   Needs 1a, 1b and 3.
5. **One seal and publish.** `prepareExactPicture` and `prepareMobileOpeningFirstPicture`
   (the desktop Adventure path despite its name) become one; Swarm stops sealing twice; the
   three hide flags become one. Needs a real launch of each door before and after.
6. **One sector preparation body**, blocking or background, with one owner of sector leases
   (LOAD-34 is nearest). Replaces the three bodies in `prepareLiveSectorBeforeFlight` and the
   copy in `sectorArrival.js`. First check at runtime that page-side arrival providers ever
   run; the simulation is in the worker, so they may be dead.
7. **Warm-up from the program table only.** Delete the stand-in groups
   (`createCanonicalShaderWarmupGroup`, `createLateCombatPipelineWarmupGroup`,
   `addOpticCellPipelineWarmup`, `addCommonRockPipelineWarmup`,
   `addCommonRockShadowDepthWarmups`, the rock leaf warm). These also upload geometry, so it
   needs a fight without them showing no new links (`linkWaitMs`, `offTable`) and no late
   uploads or held draws. `addCommonRockShadowDepthWarmups` needs no new row: a headless
   shadow pass draws an instanced caster with the declared depth program. It only runs when
   `addCommonRockPipelineWarmup` returns a mesh.

   The other stand-ins in `precompile.js` all go too. Decided 2026-12-25 by compiling each one
   headless against the 57 declared programs. That shows program links only, so the fight above
   still judges uploads and held draws.
   - **Delete, already in the table:** weapon projectiles; beams; authored opaque; the bomb
     and action meshes; ship aux (the shield bubble); late world's wormhole (with
     `retainedWormholePipeline` and its use in `flightCook.js`) and 47A spindle.
   - **Delete, no rows:** canopy. Twelve of its 22 layouts are in the table. The other ten are
     sheen, iridescence, anisotropy, clearcoat or specular maps and object-space normals. No
     code sets any of these on a material, and of 1,577 ship, place, works and VFX model files
     none the game loads carries them.
   - **Delete after rows:** the VFX salvo. The meshes of `createEmergentPrimitivePools` and
     `EmergentPayloadPresentation` are first made in flight and need five programs the table
     lacks. Its plain plow-rim specimen needs no row, since real rimmed rocks are in the table.
     The gas, density and plume-noise waits beside the salvo serve only it.
   - **Delete after rows:** the Adventure title probes (`precompileAdventureOpeningPipelines`).
     Only `GatePortal` and `GateLens` are missing from the table. The probes also vouch for
     hulls to the lean in-flight check (`feedManifestProofFromPrecompile`), so move that proof
     to the table link first.
   - With `SF_OpticFacet_Dead_v1` from the optic cell above, that is eight programs for seven
     free slots (`FLIGHT_PROGRAM_BUDGET` 64), so at least one must share an effect family. The
     canonical group's batched program needs no row: every live `BatchedMesh` draws a surface
     lease's material.
   - Then `precompileGlobalPipelines` and `titlePipelineWarm.js` go. Keep the mesh builders
     that `scripts/engine/flight-programs.mjs` bakes rows from.
8. **One texture cache.** Keep `textureBank.js`; delete the second sharing table and
   `dispose` wrapper in `imageSourceDedupe.js`; loose loads go through `load`. Needs 2.
9. **One material lease.** The caches in `visualResources.js`, `partsLibrary.js`,
   `visualOverrides.js` and `arenaFinish.js` become `createSurfaceMaterialLease`; the
   after-load key repair (`canonicalizeObjectSurfaceProgramKeys`) goes. Needs 7.
10. **Hull part pools**, last. Delete `allocateInstance`, `createInstanceChunk`,
    `releaseInstanceSlot` and `retireInstancePoolIfEmpty` once the crowd ranges seat every
    hull. Needs 3 and 4.
