# 08 — Render, rest — waste audit

**Scope:** `src/render/` outside the sibling's big-list render core: the 335 root JS files smaller
than the ten-file core list (renderer, partsLibrary, vfx, visualFactory, bloom, spaceBackground,
assetResidency, assetLoader, floorMarks, shipMicroMotion), plus `arenaSets/`, `ships/`,
`characters/`, `nocturne/`, `thruster/`, `instanceLayer/`, `runtime/`, `wreckCourt/`, `worker/`.
**432 files, ~162k source lines.** Read-first files honoured; none of the findings below repeats
00a (S1–S5, R1–R5, G1–G6, K*, U*, A*, E*) or 00b (W1–W22). Items in a file an open job names are
marked **Q** and are not re-proposed as work.

**Method.** Full-scope export census (3,218 exported names against every token in `src/`, `test/`,
`scripts/`, `tools/`), import graph over every `src` module, duplicate-body scanner, job file-set
cross-check, and targeted scans for `entityList`/`entities.values()` walks, `computeBoundingSphere`,
default-off switches, probe globals, and `String(id/kind)` on presentation paths. Every scope file's
header, exports and update/step/event entry points were read or scanned; ~70 files were read in
full or near-full; all >1,500-line files were identified and either read at their frame/update seam
or checked against the job that owns them. This is a static audit; no boot, no GPU timing.

## Coverage ledger

| Area | Files / lines | Depth | Result |
|---|---:|---|---|
| `src/render/*.js` (335) | ~125,200 | headers + exports for all; pattern scans; ~70 deep reads | F1–F11; dead exports; shims |
| `arenaSets/` | 20 / 6,856 | foundrySet, foundryStatic\*, occupancy, stageDeckUtils, arenaStageSet, cryo/lagrange heads | all 20 named by open jobs (arena-kit-merge, arena-events-not-scans, foundry-kit, precompile stubs) — **Q**, clean otherwise |
| `ships/` | 10 / 2,833 | shipKit, kestrelHero, kestrelDamage, shipDamage, concordPatrol heads | all named by `rc.flip-hulls` / `rc.look-table-b` / `rc.binding-b` — **Q**, clean otherwise |
| `characters/` | 9 / 2,826 | all model headers + builds; spawn caches checked | 00a G1/G2 own the waste; `rc.characters-glb`, `rc.glb-ruckus` — **Q** |
| `nocturne/` | 10 / 2,850 | registry, director, probes, headlightSources, content, atmosphere, shadeRegions, shadows | clean core; only Q (headlights) and one dead constant |
| `thruster/` | 39 / 16,137 | continuousPlume, flowFlipbook, allocator, geometry, recipes, recipes/schema/validate | live plume path is zero-allocation; most other files are in `rc.del-fx-thruster` / `rc.lines-trails` — **Q** |
| `instanceLayer/` | 5 / 3,047 | all five read in full | one finding (F4); off/unwired is catalog #6 — **Q** |
| `runtime/` | 4 / 2,608 | hiddenSubtreeLifecycle, residencyAdmissionQueries, openingAdmissionPlanning, sector\* heads | all job-named/landed — **Q**, clean |
| `wreckCourt/`, `worker/` | 0 | — | empty untracked dirs; stale job ref (F11) |
| save/load | — | `git grep` for serialize/deserialize/localStorage in render | render writes no saved shape; **clean** |

Scans: 432-file import graph → 5 unimported (3 worker entries, 1 job-in-flight feed, 1 build/test
helper — all explained); 30 exact duplicate function families inside render (the relevant ones are
named in F3/F4 and below); 84 declaration-only exports in 59 files; 12 copies of one visibility
helper; 9 copies of one entity hash; 5 compatibility shims; 2 empty dirs.

## Ranked findings

Ranked by player-felt benefit × confidence ÷ (removal risk + migration size).

### F1 — Quiet-wake predicates walk every entity every presented frame
**[Class 1/4]** `src/render/latchNineVisuals.js:33`, `src/render/ceresWorkfleetVisuals.js:242`.

**Proof.** Both functions iterate `state.entities.values()` looking for a content ship with live
propulsion:
`latchNinePropulsionAwake(state)` and `ceresWorkfleetPropulsionAwake(state)`. They are called by
`vfx.js:13373` (`_energyQuietMaybeAwake`) and `vfx.js:13462` (`_energyPlumeRelevant`) — the checks
whose stated job is to decide the energy VFX may *stay asleep*. So the common idle frame pays a
full entity walk plus, for every candidate, `active(entity)` / `readCeresWorkfleetActuation`.

**Scale.** N entities per call per presented frame while energy is quiet (the ordinary case). At 300
bodies that is ~18k predicate passes/s per call site, and both sites can run in the same frame.
This is the render-side member of the S1/W16 family: a full-list scan used as a latch wake.

**Convergence.** Gate on the content's own place/sector first (Latch Nine and Ceres each exist in
one sector; O(1) elsewhere), or keep a presentation Set updated by the spawn/despawn events the
drivers already subscribe to. The renderer's existing `_trailCandidates` list or
`state.entityIndex` lanes are the alternatives; do not add a third census.

**Risk / guard.** A content ship outside its expected sector would never wake; test one ship present
and one absent in both sectors. No visual change when correct.

### F2 — The draw census keeps books every frame even when no probe armed it
**[Class 1/6]** `src/render/frameStats.js`; driven from `bloom.js:3838-3873` and
`post/spaceRenderGraph.js:424-426,438,943`.

**Proof.** `createDrawCensus` is built unconditionally in `renderer.js:10943`; the default bloom
composite calls `beginFrame()`, `lapStart()`, five `lap()` calls and `endFrame()` on every
presented frame. Only the scene walk is gated (`sampleScene` is reached via the `armed` return), so
unarmed play still clears `framePasses`, reads `renderer.info.render` per pass, does a Map get/set
with a string pass name per lap, and calls `activeRow()` (which `String()`s the preset label) per
frame. The data is only readable through `globalThis.__sfDrawCensus()`.

**Scale.** ~10-15 Map/string operations and several `renderer.info` reads per frame, for an
instrument the player never sees. Small in ms, but it is the W9/R4 pattern on the hottest loop.

**Convergence.** Early-out `beginFrame/lapStart/lap/endFrame` when `!walkArmed` (or add a separate
`passes` flag); probes call `.arm(true)` first, and `test/draw-census.test.mjs` constructs its census
with `armed: true`. Keep `sampleScene` where it is.

**Risk / guard.** A probe that expects pass numbers without arming would read empty; document the
arm. Guard: test that an unarmed census performs no Map writes and returns an empty snapshot.

### F3 — The same visible-ancestor predicate is copied into twelve content drivers
**[Class 3]** `anvilOrchardVisuals.js:24`, `towlineTableVisuals.js:15`, `tallyThreeVisuals.js:17`,
`borrowedVoiceVisuals.js:11`, `ceresWorkfleetVisuals.js:137`, `latchNineVisuals.js:9`,
`scissorwakeVisuals.js:17`, `sableVennVisuals.js:12`, `kilnbackVisuals.js:27`,
`mothlightVisuals.js:18`, `palletJackVisuals.js:12`, `redKiteVisuals.js:17`.

**Proof.** All twelve are the same four-line walk: `for (current = node; current;
current = current.parent) { if (current.visible === false) return false; if (current === root)
return true; }` (the `anvilOrchard` copy adds a `requireVisible` parameter). Each driver uses it to
decide whether a prop's root is still mounted and visible under its live entity mesh before posing
or lighting it.

**Scale.** Twelve copies of one ownership predicate on the content-presentation path; a divergence
(recycled id, hidden parent, a new `requireVisible` rule) makes one prop animate on a hidden/wrong
root while its siblings stop correctly. No current player symptom; pure drift risk and context.

**Convergence.** One leaf, e.g. `src/render/visualDriverVisibility.js`, exporting
`isVisibleUnderRoot(node, root, requireVisible = true)`; move all twelve. If a leaf is unwanted,
export it from the existing `entityMeshVisibility.js` (it already owns submit-side visibility) —
do not put it in `vfx.js`.

**Risk / guard.** Keep the `requireVisible` option; test hidden ancestor, detached root and
`node === root`.

### F4 — The rock-variant hash exists three times, held together by two “must match” comments
**[Class 3/4]** `visualFactory.js:202,3069,4782`; `partsLibrary.js:1342-1353,1361`;
`instanceLayer/leanBodies.js:74-83,395`.

**Proof.** `visualFactory.hashId` is FNV-1a; `buildAsteroid` uses `hashId(e.id) % 5` at `:3069`
and the warm cook repeats it at `:4782`. `partsLibrary` has its own byte-identical
`asteroidVariantHash` and a comment at `:1342`: “Must match visualFactory.hashId(id) %
ASTEROID_INSTANCE_VARIANT_COUNT”. `leanBodies.bodyHashId` is a third byte-identical FNV copy with
`ASTEROID_VARIANTS = 5`, and its `idVisualTerm` (`:395`) builds the instance-layer archetype term
`v=${bodyHashId(id) % 5}`. The instance layer, the live build and the warm cook must all agree on
which of five displacement variants an id names.

**Scale.** Every asteroid in a crowd. Today the three agree; a change to the hash, the seed, or the
variant count in one place silently files rocks under the wrong archetype (falling back to the
per-entity path) or draws a different displacement variant than the warm cook built. This is the
contract the whole instance-layer rock family rests on, and only comments guard it.

**Convergence.** One leaf (e.g. `src/render/entityHash.js`) exporting `hashEntityId(id)` and
`ASTEROID_VARIANT_COUNT`; `visualFactory`, `partsLibrary` and `leanBodies` import it and delete
their copies. A leaf is required here because `partsLibrary`/`instanceLayer` cannot import
`visualFactory` without a cycle. The generic `hashId` copies in `asteroidMotionPresentation`,
`infrastructureMotion`, `pickupMotionPresentation` and `vfx` can move to the same leaf later (00b
W20 family), but the rock-variant one is the functional contract.

**Risk / guard.** Low: identical FNV today. Add a cross-path test over ~1,000 ids asserting
visualFactory, partsLibrary and leanBodies name the same variant, and a grep ratchet for `% 5`.

### F5 — Every projectile is classified by lowercasing its weapon id, every frame, for a result fixed at spawn
**[Class 1/5]** `src/render/projectileMotionPresentation.js:14,22-26`; caller
`renderer.js:31467`.

**Proof.** The file header says “zero allocations”, but `updateProjectileMotion` begins
`const weaponId = String(data.weaponId || '').toLowerCase();` and then `includes('missile')` /
`includes('torpedo')` before the early return for ordinary bolts. The renderer calls it for every
`typeName === 'projectile'` entity, every presented frame. Classification is a pure function of the
weapon definition, which does not change in flight.

**Scale.** Every bolt in a fight, every frame: with 40 projectiles that is ~2.4k string
lowercases/scans per second, plus the mislabelled allocation claim. Small beside K1, but it is a
free delete on the hottest render loop.

**Convergence.** Resolve `isMissile`/`isTorpedo` once when the bolt mesh is built or first seen and
stamp it on `mesh.userData` (re-resolve if the weapon id changes on a recycled mesh); or test
`data.kind === 'missile'` first and only fall back to the string. The open
`render-frame.bodies-pickups-bolts` job already owns this module for member registration — land it
there rather than adding a second per-id map.

**Risk / guard.** A recycled mesh with a different weapon would keep the old class; key the stamp
by weapon id/recipe. Guard: the existing projectile tests plus a counter asserting one
classification per spawn.

### F6 — Content drivers rebuild a full presentation snapshot every frame (kilnback / mothlight / borrowed voice)
**[Class 1]** `kilnbackVisuals.js:131` → `systems/kilnback.js:409-422`;
`mothlightVisuals.js:73` → `systems/mothlight.js:324-337`;
`borrowedVoiceVisuals.js:73` → `systems/borrowedVoice.js:197-209`.

**Proof.** `kilnbackPresentation` returns a fresh 15-field object and does
`structuredClone(row.casks)`, `_attached(row)` (a filter) and an `activeHeatLanes` filter on every
call; `mothlightPresentation` does two `MOTHLIGHT_LAMP_IDS.filter(...)` plus a `find`, plus
`{ ...acceptedAttack }` and `[...milestones]`; `borrowedVoicePresentation` maps five recorders. Each render driver calls its
`*Presentation(state, live)` once per presented frame and reads a handful of fields. Nine such
drivers follow the same shape; the data changes on a sim tick.

**Scale.** One live entity per content system, but every presented frame while that encounter is on
screen, and `structuredClone` is the expensive one. Correct today; pure frame churn.

**Convergence.** Memoize the frame per `(owner, entity, state.tick, phaseStartTick, occupantGeneration)`
inside the presentation function, or fill a driver-owned out record (the drivers already reuse
scratch elsewhere). Most consumers need only `phase`, `tick`, `nativeBodyReady` and one or two
ids.

**Risk / guard.** A phase that changes inside one tick must invalidate; key on the tick plus
`phaseStartTick`/revision. Add a test that two calls in one tick return the same record and a new
tick returns a new one.

### F7 — Ceres/Latch content drivers walk the whole entity list every frame
**[Class 1]** `ceresNinthMouthVisuals.js:89-115`, `ceresWorkfleetVisuals.js:267-273`,
`latchNineVisuals.js:36-37`.

**Proof.** `ceresNinthMouthVisuals.update` iterates `state.entityList` every call to fill 3 light
slots and the tracked-rock maps; `ceresWorkfleetPlumeBatch.update` and `latchNinePlumeBatch.update`
iterate `state.entities.values()` every call to find their actors. The same file family already has
the right pattern: `ceresJobActionVfx.js:220-232` takes `state.entityIndex.byActivityObjectSlotId` /
`byActivityActorSlotId` when the index is ready and only falls back to `entities.values()`.

**Scale.** N per frame per loaded content system; the Ceres fleet and plume run whenever that
sector is loaded, and the latch driver whenever the place is.

**Convergence.** Prefilter by `state.world.currentSectorId` / place id and use `entityIndex` lanes
or a Set maintained from the spawn/despawn events these drivers already bind. The warm-cook rows
already name the allowed ids.

**Risk / guard.** A late-spawned actor must still join; update on `entity:spawned` or keep a
stride-4 fallback. Guard: compare old/new membership in a test.

### F8 — 84 dead exports in 59 scope files; ~24 sit in files no open job names
**[Class 2]** Census: declaration-only identifiers (name count equals declaration sites) across
`src/`, `test/`, `scripts/`, `tools/`. Extends 00b W6; this is the render-rest slice with names.

**Unsupervised examples (file — symbols):**
`staticChildMatrices.js` — `freezeHiddenSubtreeMatrices` (sync twin; only the `*Steps` twin and the
sync *unfreeze* are imported); `vfxProfiles.js` — `primaryEnginePartId` (dead duplicate of the live
`resolveEngineProfileId`); `pickupShapeData.generated.js` — `PICKUP_SHAPE_NAMES`;
`openFaunaBatch2Geometry.js` — `createFinStrip`; `imageSourceDedupe.js` — `imageSourceKey` (sync
twin; async live); `textureBank.js` — `isCanonicalBankTexture`; `dynamicBufferRanges.js` —
`disposeDynamicBufferOwner` (alias), `resetDynamicComponentSpan`, `getDynamicBufferOwnerDiagnostics`;
`cameraOccluders.js` — `cameraOccluderFloorActive`; `nocturne/probes.js` —
`NOCTURNE_PROBE_SHADER_KEY`; `surveyorSurfaceLibrary.js` — `getSurveyorFallbackSurface`;
`rubricSkinLibrary.js` — `RUBRIC_SKIN_ROWS`, `getReadyRubricSkins`; `bolusCanal.js` —
`bolusIrisOpenAmountAt`; `apronFloodlights.js` — three layout constants; `arenaFinish.js` —
`arenaBox`; `kilnbackVisuals.js` — `KILNBACK_CASK_ASSET_ID`, `KILNBACK_CASK_FILE`;
`masslineLatchRim.js` — radius pad; `momentumSinkVfx.js` — colour table;
`ceresWorkfleetVisuals.js` — `CERES_WORKFLEET_SOURCE_SCALE`.

**Job-owned remainder (sweep with the owning job, do not add a job):** `opaqueMaterialBatch` (catalog
#11 / `render-frame.del-rigid-batch`), `persistentSubmitLanes` (catalog #10), `trailTexture` /
`masslineReleaseArc` (catalog #26), `engineTrailSurfaces` (precompile stubs), `gpuTimers` (dev-ring),
`programCanon` (program-cache), `materialAbi` (material-ratchet), `textureReadiness` (F3),
`wholeShipLodPolicy` (visibility-pass), `worldFrame` (frame-clock), `camera` (camera jobs),
`foundrySet` (foundry jobs), `npcJobSignatureVfx` (job-signatures), `renderCapabilityProfile`
(phone), `instanceChunkSubmitPolicy` (bodies-object3d), `renderEntityFrame` (visibility-pass), and
the `thruster` set (see suspicion 2).

**Convergence.** Delete the unsupervised symbols now; if a probe or tool wants one, move it to
`src/testing/` or `tools/` and name it `debug*`. Feed these names into the shrinking baseline
proposed in 00b W6 (`scripts/check-dead-exports.mjs`) as the first `render-rest` slice. Do not
delete `releaseDynamicBufferOwner` (live), the async image-key path, or the *Steps* twins.

**Risk / guard.** Low; `freezeHiddenSubtreeMatrices` sync/Steps parity must be checked before
deletion (sync unfreeze is live). Guard: the census ratchet, then `node --check` + the owning tests.

### F9 — Camera occluder duck shares `position.y` with the pose writer
**[Class 4]** `src/render/cameraOccluders.js:212-218,231-248`; renderer call at
`renderer.js:34064`.

**Proof.** `applyOccluderDip` writes `mesh.position.y = -dip` and `mesh.updateMatrix()` every frame
for a ducked body. The file's own comment says “The pose pass rewrites position.y = 0 every synced
frame, so an active duck must be re-written every frame.” Correctness therefore depends on the
occluder pass running after pose sync and on the pose pass running at all; a reorder or a pose path
that skips a frame leaves the body sunk or floating. The occluder already publishes `sinkByOwner` for
the instanced pools, so the offset is available to a single composing writer.

**Scale.** Per ducked body per frame near rocks/stations; visible the moment the order changes.
This is a one-writer violation (root y has two owners), not a measurement.

**Convergence.** Either make the pose/submit composition apply `sinkByOwner` as the only y write,
or declare the occluder the sole y writer for ducked roots and pin its phase after pose in the
render order manifest. Do not add a third writer.

**Risk / guard.** A test that toggles the two passes and asserts no body stays below the plane; a
visual check near a large rock during boost.

### F10 — Five half-finished module moves leave 2-4 line shims in `src/render/`
**[Class 5/2]** `brightness.js`, `adaptiveQuality.js`, `worldResolution.js` (all re-export
`../core/videoSettingsDefaults.js`), `titleDwellRunner.js` (`../core/titleDwellRunner.js`),
`focusPausePlate.js` (`../ui/focusPausePlate.js`).

**Proof.** Each header literally says “Kept only for renderer.js; delete when it imports the leaf.”
The only static importers are `renderer.js` (all five), plus `core/simLaneMain.js` and
`core/presentationRunner.js` for the render-side `focusPausePlate` shim; `presentationRunner`
already imports the core `titleDwellRunner` leaf. The UI chunk manifest
(`src/ui/gameGraphWaves.js`, `gameGraphModules.js`) also names the four render paths as bundle
boundaries, so it must move with them.

**Scale.** Five modules and five historical paths for zero behaviour; a reader cannot tell whether
the move is finished, and the chunk manifest keeps loading the shims.

**Convergence.** Point the static importers at the core/ui leaves, update the chunk manifest paths,
and delete the five shims. Import-only change, no refactor.

**Risk / guard.** `node --check` on the importers; no behaviour change.

### F11 — An open job names a file that was deleted; two render dirs are empty
**[Class 5]** `plans/first-hour/jobs-v2.json` `render-frame.bodies-debris-wrecks`;
`rc.del-looks-dead` (landed).

**Proof.** `rc.del-looks-dead` deleted `src/render/wreckCourt/present.js` (its test went too).
`render-frame.bodies-debris-wrecks` still lists that path in `files[]`. `src/render/wreckCourt/` and
`src/render/worker/` exist with no files (git does not track empty dirs). A builder following the
job will look for a module that no longer exists; the plan and the tree disagree.

**Scale.** Plan correctness only, but this is the W8 “brief points at the wrong tree” failure in a
small form. Fix the job path (or name the replacement owner) and remove the empty dirs from the
worktree.

**Risk / guard.** Low. Add a `jobs-v2` check that every `files[]` path exists or is marked `(new)`.

## Convergence shortlist

1. **One visible-under-root helper** (F3): 12 → 1, in a render leaf or `entityMeshVisibility.js`.
2. **One rock-variant hash/count** (F4): `visualFactory` + `partsLibrary` + `leanBodies` → one
   cycle-free leaf; a cross-path test.
3. **One presence signal for content propulsion** (F1/F7): sector gate + spawn/despawn Set or
   `entityIndex`; delete the per-frame entity walks.
4. **Arm the draw census** (F2): one `if (!armed) return` family; the probe pays, play does not.
5. **Delete the unsupervised dead exports** (F8): 24 symbols now, 60 with their owning jobs; start
   the W6 ratchet with this slice.
6. **Finish the five module moves** (F10): repoint static imports + chunk manifest, delete five shims.
7. **One y owner for ducked roots** (F9): submit-offset composition or a pinned pass order.
8. **Per-tick memo for content frames** (F6): nine drivers share one contract; do not add a second
   per-driver cache.

## Suspicions (unproven; do not build from these without a look)

1. **Two draw-census hosts.** The renderer passes its census into `createBloom` and
   `SpaceRenderGraph`, so the ordinary route uses one instance; `bloom.js:2726-2736` can still mint
   a second for another host and overwrite `__sfDrawCensus`. Check the title/UI-stage host before
   changing the probe contract.
2. **The thruster delete list is narrower than the folder's dead code.** `rc.del-fx-thruster` names
   systems, materials, textures and some recipes, but not `thruster/geometry/*`,
   `recipes/{registry,schema,validate,familyRecipes,kestrelRecipes,plasmaStreamRecipe}`,
   `thrusterAllocator.js`, `retro*`, `bodySockets`, `hullBanking` or `volume/`. Ten dead exports sit
   in those files (e.g. `FIELD_CONSTRAINTS`, `LIVE_SEAM_FIELDS`, `parseAndValidateRecipe`,
   `KESTREL_THRUSTER_ALIASES`, `extractAuthoredThrusterEmpties`, `envelopeSampleTable`,
   `createQualityGeometrySet`, `updateFlowFlipbookMaterial`). Verify the job's file list before it
   lands or half the cutover stays.
3. **Instance layer is built and unwired.** `leanBodies.js:8` says nothing feeds members;
   `feedFromPoseTable.js` has no importer; catalog #6 owns the wiring. Under the new 12-08 rule
   (“a feature lands ON and wired, or it does not land”) confirm `render-frame.instance-feed-wire`
   is in this batch; otherwise the load-time exemplar walk is off-by-default weight.
4. **Headlight scan.** `nocturne/headlightSources.js:74-84` walks the whole entity list every 0.25 s
   and does `_chosen.includes` / `rows.some` / `rows.find` (24 rows). Job `render-frame.pose-readers-render`
   / `light-pool-uniform` own the file; if they slip it is another S1 site.
5. **`phaseBlinkPresentation.sync` allocates while aiming.** Lines 944-967 build `meshAnchor()`
   objects and two paint descriptor literals per frame while Veil Step aim is live; the module
   already has scratch records. Small, player-facing only during the aim window.
6. **`String(id)` keys on presentation paths.** `masslinePresentation.js:23` per ship per frame
   (`readControlLossPresentation`), `infrastructureMotion.js:595-596` per station per frame,
   `projectileMotionPresentation.js:22` per projectile. Numeric ids work as object keys; remove the
   conversions where the bag is keyed by id.
7. **`nocturne/probes.sampleNocturneDiffuseProbe` allocates a `Color` per call** (`:197`) though its
   comment says tools/tests only. If any probe calls it in a loop, give it a caller-owned `out`;
   otherwise move it to `tools/`.
8. **`frameStats` and `probe-frame-solid` naming overlap.** The probe script has its own
   `drawCensus` object; confirm it reads the in-game channel and not a same-named local before
   using its numbers as evidence for F2.
9. **The dead `NOCTURNE_PROBE_SHADER_KEY` may be a missing program-cache key, not just dead
   context.** `installNocturneProbeShader` rewrites a physical material's shader; check every
   caller stamps `customProgramCacheKey` (or goes through `programCanon`) so a probe-patched
   material cannot share a compiled program with an unpatched one. If it is already keyed
   elsewhere, delete the constant; if not, that is a rendering bug, not waste.

## Clean bills

- **Instance layer core** (`instanceLayer.js`, `feedFromPoseTable.js`, `bodyArchetypes.js`,
  `instanceAppearance.js`, `leanBodies.js`): typed-array slots, dirty-range commits, stable
  member→slot map, no per-frame Object3D; the off/unwired state is catalogued, not re-found.
- **Thruster live plume path** (`continuousPlume.js`, `flowFlipbookMaterial.js`,
  `segmentedPlumeGeometry.js`, `throttleResponse.js`, `accessibility.js`): zero per-frame object
  allocation, shared drive scratch, one dynamic-buffer owner. The queued cutover owns the rest.
- **NOCTURNE core** (`registry.js`, `director.js`, `bridge.js`, `atmosphere.js`,
  `shadeRegions.js`): one logical-source registry, reused records/vectors, fixed GPU budgets; no
  new per-frame allocation found beyond the Q headlight scan.
- **Camera clearance** (`cameraClearanceGuard.js`, `clearanceQuery.js`): numeric stamp caches,
  sticky never-roof, mat-rounded keys; the comments document the past string-per-mesh fix. F9 is
  the one coupling exception.
- **Weapons presenter** (`weapons/presenter.js`): composite quiet latch, pooled bolts/ribbons/
  scorches, activity-gated wake; no new waste (sibling's folder).
- **Motion trackers** (`asteroidMotionPresentation`, `infrastructureMotion` except the key strings,
  `pickupMotionPresentation`, `ordnanceMotionPresentation`, `shipPitchPresentation`): per-id record
  Maps, caller-owned out records, scratch vectors; clean.
- **Characters / ships / arenaSets / runtime**: every file is under an open or landed job
  (`rc.characters-glb`, `rc.flip-hulls`, `arena-kit-merge`, `arena-events-not-scans`,
  `shadowDepthStage`, `residencyAdmissionQueries`); nothing new to add without stepping on those
  jobs.
- **Save/load**: render has no serializer, migration or saved field in scope; no class-7 waste.
- **`worldFrame.js`**: one clock, cached `frameClock` record, fixed 64-layer proof arrays; only the
  dead `worldFrameNumber` export (job-owned).

## Appendix — unsupervised dead exports (delete or move to tools)

| File | Symbols |
|---|---|
| `apronFloodlights.js` | `APRON_FLOOD_POOL_HEX`, `APRON_FLOOD_RIG_FLANK_FRAC`, `APRON_FLOOD_DECK_Y` |
| `arenaFinish.js` | `arenaBox` |
| `bolusCanal.js` | `bolusIrisOpenAmountAt` |
| `cameraOccluders.js` | `cameraOccluderFloorActive` |
| `ceresWorkfleetVisuals.js` | `CERES_WORKFLEET_SOURCE_SCALE` |
| `dynamicBufferRanges.js` | `disposeDynamicBufferOwner` (alias only), `resetDynamicComponentSpan`, `getDynamicBufferOwnerDiagnostics` |
| `kilnbackVisuals.js` | `KILNBACK_CASK_ASSET_ID`, `KILNBACK_CASK_FILE` |
| `masslineLatchRim.js` | `MASSLINE_LATCH_RIM_RADIUS_PAD` |
| `momentumSinkVfx.js` | `INERTIAL_SHUNT_VFX_COLORS` |
| `nocturne/probes.js` | `NOCTURNE_PROBE_SHADER_KEY` |
| `openFaunaBatch2Geometry.js` | `createFinStrip` |
| `pickupShapeData.generated.js` | `PICKUP_SHAPE_NAMES` |
| `rubricSkinLibrary.js` | `RUBRIC_SKIN_ROWS`, `getReadyRubricSkins` |
| `staticChildMatrices.js` | `freezeHiddenSubtreeMatrices` (sync twin only) |
| `surveyorSurfaceLibrary.js` | `getSurveyorFallbackSurface` |
| `vfxProfiles.js` | `primaryEnginePartId` (duplicate of `resolveEngineProfileId`) |
| `imageSourceDedupe.js` | `imageSourceKey` (sync twin; async live) — landed asset-job residue |
| `textureBank.js` | `isCanonicalBankTexture` — landed asset-job residue |

Counts: 84 dead symbols / 59 files total; 18 files / 24 symbols above are outside every open job's
file set; the other 60 are inside job-named files and should be swept with those jobs, not a new
one.
