# BUILD BRIEF: rebuild.E-presentation — one table in, resident looks out: nothing is built, compiled, admitted or re-published while the player flies

Lane RENDER (the bodies seat: sole writer of `renderer.js`, `simLaneMain.js`, `instanceLayer/*`, `bloom.js`, as uf.unified-frame §4 assigns). Five stages, about 27 hours of one builder (6 + 6 + 4 + 6 + 5). movesSim false: no stage changes a simulation result. Stage 2 edits one publication predicate in `src/core/wholeSimBrowserWorker.js` (what the worker writes after a step, never what the step computes), so `npm run -s check:sim` and the 17 behaviour-lock replays must not move; a moved hash is a bug in the change. dependsOn: F3-MANIFEST (landed), render-frame.residency-plan-core (landed), render-frame.swarm-load (landed), uf.unified-frame R2-1 and R1-2 (landed: `src/render/presentedFrameRecord.js`, `src/render/frameView.js`), render-frame.program-cache (OPEN, cloud lane 2; stage 4 needs it, stages 1-3 compile through today's `precompilePipelines`), F1-WIRE-4A (worker steps to a target tick; stage 5 needs it). Invariants: I1, I2, I4, I14, I16, I17, I18, I39, R27.

Written 12-07 against HEAD `4f87cc7d18f`. Every file:line below is HEAD's committed text; read `git show HEAD:<path>` if the working tree disagrees (at writing, another agent had `src/render/loadSession.js` deleted and `residencyManager.js`/`contentManifest.js` line-ending-flipped in the working tree, uncommitted).

## QUESTIONS FOR THE LEAD (each has a default the builder takes if no answer comes)

1. **The hitch number has no measurement at HEAD.** `.devshots/smooth/` holds no history; the last Swarm frame traces are 11-22 and measure code that no longer exists. **Default: the lead runs the stage-0 command in section 1 once on the owner's laptop before stage 1 is dispatched, keeps each hitch's LoAF owner, and writes the four-run figure into section 9.** The builder boots nothing.
2. **"Double-buffered table" vs I4.** I4 keeps the existing 8-slot latest-wins seqlock ring (`src/core/renderTable.js`). A double buffer is its 2-slot case; 8 slots let the reader find a bracketing pair under worker jitter without a copy. **Default: keep the 8-slot ring; change nothing in its slot protocol.**
3. **No render worker (I1)**, though TARGET.md describes a render thread. **Default: the renderer stays on the main thread; the table stays in a SharedArrayBuffer so a render worker remains possible later.**
4. **The closed Object3D list (I16: player rig, skinned bosses, menus and previews) needs one more class**: authored set-piece actors whose parts are driven by JS every frame (the bespoke builds at `src/render/visualFactory.js:8075-8097`, the Iron Maw, the kraken, Adventure stations, fauna, Ceres machinery). **Default: yes, as "resident actors": built once at load, cloned at spawn sharing geometry and materials, posed from the same table at the same moment, listed in one exported constant (`RESIDENT_ACTOR_KINDS`) pinned by a test so the list cannot grow silently.** Any of them that can later be expressed as instance parts moves in its own job.
5. **This brief overlaps uf.unified-frame's after-show steps R2-5 to R2-10 and seventeen plan rows** (section 4). **Default: this brief is the plan of record for that territory; each row in section 4 is retired when its stage lands.** uf's DS-2 cook merge and R2-4 hull array material stay with uf: they raise how many bodies share one draw, they do not change this structure, and nothing here waits for them.
6. **PSE1, CDP1 and the committed combat frame are also scheduled for deletion on the SIM lane** (engine.wire4b-pse1-delete, engine.wire4b-cdp1-delete, engine.wire4b-combat-frame-delete). **Default: those three rows keep the producers.** This brief moves every render reader off them (stage 2: no body is drawn from CDP1; stage 5: nothing reads PSE1, the fence is gone), which is exactly those rows' stated precondition, so they become unblocked the day stage 5 lands. Until they land the producers write data no drawer reads; that window is the SIM lane's to close.
7. **Two lean tracks are second paths outside this brief**: `EFFECTS_LEAN_DEFAULT = false` (`src/render/vfx/gpuParticlePool.js:58`) and `PRESENTATION_LEAN_DEFAULT = false` (`src/ui/hudLeanInputs.js:30`). **Default: this brief deletes the BODIES track (stage 1) and the PASSES track (stage 4) and leaves `src/runtime/renderPath.js` holding the other two; the stage 4 report names them for their owners.**
8. **When it starts.** uf.unified-frame's cut line says no body flip and no guard delete before the 12-08 show. **Default: dispatch the morning after the show build is pinned.** Nothing in this brief waits on anything other than the dependencies in the header.

Stale orders found while reading (delete them when this lands; none of them binds this builder): render-frame.pose-bracket's intent allows "at most one tick of extrapolation" and draws the player ship at a different tick from the world (I2 forbids both: one presented moment, never extrapolate); `src/render/snapshotFence.js` extrapolates up to 0.1 s (`PRESENTATION_EXTRAPOLATION_S`) against I2; render-frame.del-rigid-batch's line numbers are about 1,300 lines off (uf.unified-frame §6 says the same).

## 1. What the player gets (plain words), and THE NUMBER

Every ship, rock, chip, wreck, mine and missile appears the frame it is spawned, fully dressed, never as a grey stand-in, a blank gap or a late swap to its real look, and its arrival never stutters the frame. A fight with forty bodies costs the frame about what a fight with four does, because a new body is a new row in a buffer the GPU already holds, not a new model. Every hull, its selection circle, its HUD bracket, its rope and its shots are drawn from one table at one moment, so they never disagree by a frame.

| Number | Today (HEAD) | Target | Multiple |
|---|---|---|---|
| **N1** frames over 50 ms per minute, Swarm rounds 1-4, owner's laptop (Core Ultra 7 155U) | **Unmeasured at HEAD** (question 1). The structure guarantees it is not zero: every spawn builds a model inside a flight frame (section 2.1). | **under 0.1 per minute** (under 1 per 10 minutes) | baseline ÷ 0.1; the lead writes it after stage 0. At any baseline of 1 per minute or more that is at least 10x. |
| **N2a** pop-ins in the first 10 s of Adventure flight | **4 at flight-ready**, from the 12-07 22:33 `check-electron-new-game-launch` report: render-relevant ships with no model (`ship_pelican` #303 and #304, `ship_hawser` #529, `ship_mule` #686), 11 of 22 ships meshless in all | **0** | to zero |
| **N2b** pop-ins in the first 10 s of Swarm round 1 | Count unmeasured; non-zero by construction (8 builds per frame, `renderer.js:1429`; held first-flight buffers; stand-in to authored swaps, section 2.1) | **0** | to zero |

**How N1 is measured (stage 0 by the lead; again after each stage).** Four runs, one per round, on the owner's laptop:

```
for N in 1 2 3 4; do node scripts/fleet/game-lock.mjs run -- node scripts/probe-smooth-electron.mjs --route=swarm --round=$N --seconds=60 --out=.devshots/rebuild-E/<label>-r$N; done
```

N1 = Σ over the four runs of (`report.modes.asis.all.over50` + `report.modes.lift.all.over50`) ÷ Σ (`asis.all.seconds` + `lift.all.seconds`) × 60. Use `all`, not `steady`: a round start or level-up pick that stutters is a hitch the player feels. Write `atLeast50` beside it but do not judge on it: at the game's 30 fps cap one missed vsync on a 60 Hz panel is exactly 50.0 ms. Keep the probe's LoAF owners per hitch with each run; the kill rule reads them. Four runs are needed because `PRESS_THROUGH_SCREENS` does not reliably advance rounds inside one run.

**How N2 is measured.**

```
node scripts/fleet/game-lock.mjs run -- node scripts/check-electron-new-game-launch.mjs
SPACEFACE_SMOOTH_MS=10000 node scripts/fleet/game-lock.mjs run -- node scripts/probe-smooth-flight.mjs
SPACEFACE_SMOOTH_MS=10000 node scripts/fleet/game-lock.mjs run -- node scripts/probe-smooth-flight.mjs --crucible --with-kill
```

Today a pop-in is any of: a render-relevant row with `hasMesh: false` at flight-ready (`check-electron-new-game-launch.mjs:152`, report `.devshots/electron-new-game-launch.json`), an in-flight `meshBuild` event in the first 10 s (`probe-smooth-flight.mjs:1154`), or an asteroid pop-out in that window. Those instruments read `entity.mesh`, so they go blind the moment a family becomes instances, and a "0" from them would be vacuous. **Stage 1 re-points all of them to one counter**, `state.render.drawMisses` (section 3E), before any family moves, and from then on N2 = `drawMisses.popIn` over the window (bodies, not frames).

## 2. Why the current structure cannot reach the number (verified at HEAD)

### 2.1 The renderer builds a body's model when the body appears, inside the flight frame

- `src/render/renderer.js:29512` `m = this.vf.build(e)` runs inside `_drainMeshBuildQueue` (29178-29757, 580 lines), during flight. The budget is `RUNTIME_MESH_BUILD_BUDGET = 8` per frame (1429), fed by `enqueueMeshBuildCandidate` (1492) from 8 call sites. For a ship, `visualFactory.js:8107` runs `buildShipMesh` and then `optimizeStaticBatches` (541): a leaf merge, per spawn. A build is geometry, cloned materials, a GPU upload and, on first draw, possibly a program link. That is a hitch whenever it is large and a pop-in whenever it is deferred.
- Deferral is built in: over budget, or behind the late-present gate `shouldStartHeavyAdmissionEventually` (~29277), the body has no model and is not drawn. Three failures latch `_noMesh` and it is never drawn. `holdFirstFlightBuffers` and `holdLiveBuildBuffers` set `data.geometryPending = true` (~29590-29620) and draw it later.
- Authored looks arrive in two steps, stand-in first, authored later: the `partsLibrary.js` boundary-upgrade queue (`enqueueBoundaryUpgrade` 6581, `holdAuthoredUpgradeQueueForFirstFlight` 6809, `processUpgradeQueue` 8626, `scheduleNextUpgradeFrame` 8649 capping active jobs at 3 in flight, `admitNextUpgradeJob` 8731, `authoredUpgradeConcurrencyLimit` 9100), with `residentWholeShipStandInRecord` (2820). Every upgrade is a visible swap. INVARIANTS' F3-READINESS note: the Iron Maw unsettled after 65 s, 18-22 asteroid upgrades queued behind the cap.
- Everything else in the readiness family exists to hide that one fact. In `renderer.js` alone: `_meshBuildQueue` 127 references, `upgrade` 111, `pipelinesPending` 36, `geometryPending` 35, `standIn` 34 plus `stand-in` 27, `admissionVisible` 17, `authoredPending` 17, `sfAdmittedOnce` 12. Eighteen modules (6,831 lines, stage 4's list) admit, hold, reconcile and receipt bodies, and three wrappers sit on every draw call: `bloom.js:2230` (`unreadyDrawGuard`, plus the `scene.add` hook at 2328), `renderer.js:9627-9639`, `openingGpuAdmission.js:233` (and an observer at 1220).

### 2.2 Four wires cross from the worker, and each body is copied about five times per frame on main

- Each step the worker writes the pose table PSE1 (`wholeSimBrowserWorker.js:90`, with a transfer-and-ack fallback 107-127), the render table RTB1 (198), and the combat draw packet CDP1 (`writeCommittedCombatFrame`, 1080), plus the event ring and presentation journal. Bodies the combat packet carries are omitted from both tables (`combatOmitPoseFor` 103-106, applied at 99 and in `renderTableInclude` 186-192), and `simLaneMain.js` keeps a second facade pose writer for them (`retainedLegacyActorPoses` 1200-1260, `leanFacadeRowOwnedElsewhere` 2601).
- On main: `leanTransport.js` copies table rows into facade entity objects (`copyTableToFacade` ~670-698 through `applyFacadeHotFields`, imported from `scripts/lib/simReadModel.mjs:34`) and mints journal records; `presentationPublisher` (`renderer.js:10879`, consumed at 33588) turns them into `PresentationWorld` transform copies (1,695 lines); `snapshotFence` (`renderer.js:10885`; 2,187 lines) packs up to 48 snapshots (`SNAPSHOT_FENCE_BUFFERS`) with an adaptive playout delay, a rate servo that catches up at up to 1.25x, re-seats, heal blends and up to 0.1 s of extrapolation; `syncEntityViewsSteps` (30687-31696, 1,010 lines) writes each body's Object3D; three.js then walks the scene graph and rebuilds world matrices. Combat actors take a different route with a different clock: `committedCombatFrame.js` (469 lines, its own drawn-clock window) handed back through `state.render.combatActors` (`render/representativeCombatActors.js`).
- Two presented clocks is the root of "the circle runs ahead of the drawn enemy" (uf.unified-frame §1); the servo and re-seat are a hitch source of their own.

### 2.3 Bodies are Object3D trees, and the existing pools copy them after the fact

- Each body is a tree of meshes with per-entity material clones (`hullHitFlash.js` clones for hit flash, per-entity appearance clones). The last census (11-22, Foundry round 2, older code, not HEAD): 190 draws, 143 material changes, 83 program changes, main thread busy 46-49 ms of every 50; the player ship alone 34 draws.
- The pools that exist build the Object3D anyway and copy it afterwards. `creditChipBatch.js`'s own header: the chip "keeps its own three.js group" and every pose writer "keeps writing that group exactly as before", then the pool copies the solved matrices. `asteroidInstancePool.js` (1,410 lines) does the same for rocks. They pay the build and the scene graph, then a copy.
- Five live body draw paths: `syncEntityViews`, the combat-actor handback, the rigid opaque batch cohort (`rigidOpaqueBatch.js` 2,100 lines plus policy, shadow gate, opaque material batch, material batch key), the asteroid pool, the chip pool. A sixth is built and off: the instance layer (`instanceLayer.js` 618 lines; `leanBodies.js` 893 lines, `BODIES_LEAN_DEFAULT = false` at :43, walked only in Swarm at `renderer.js:21900` and `23021`), whose archetype key is inferred by a recording proxy and whose unregistered keys silently fall back to the old path (`fallbackKeys`). `feedFromPoseTable.js` (276 lines) has no importer and both extrapolates and heals.

### 2.4 Why trimming cannot fix it

The cost is a spawn-time build plus per-body bookkeeping spread across forty modules, so every trim finds a few percent (the 12-04 trims of AI, fields and flight found exactly that). Raising the build budget turns pop-ins into hitches; lowering it turns hitches into pop-ins; the admission lanes, stand-ins and draw guards only choose which of the two the player sees. Deleting the guards without moving the build to load exposes pop-ins and first-draw compiles. The only structure that removes both is one where a spawn costs no build: every look the level can show is built, uploaded and compiled behind the load veil, and drawing a new body is writing one instance row. Draw-count savings from instancing are a bonus for frame rate; N1 and N2 come from "nothing is built in flight", which holds even for a key with one member.

## 3. The design call (made; do not reopen)

**How a shipping game does it.** A current console or PC engine (Destiny's included) knows a level's content set at load. Everything that set can draw is resident and every pipeline state is compiled before the loading screen drops (a PSO cache). Spawning an enemy allocates an entity and adds an instance to a batch that already exists; no asset is built and no shader compiles. The simulation hands the renderer one extracted frame packet; the renderer interpolates two simulation states at one presented time; draws are bucketed by mesh and material and instanced. Sized for this engine: WebGL2 and three.js, one main thread (I1), the simulation in a worker at a fixed 60 Hz.

**Nothing of this goes into the Rust crowd core.** The table is written by the worker's existing writer; the feed is a flat JS loop on main over `Float64Array` rows writing `Float32Array` instance buffers. Budget: the feed for 300 members under 1 ms of main-thread time per frame on the 155U.

### A. One wire, in every route

- The render table (8-slot seqlock ring, I4) carries every body, the player and combat actors included (stage 2 removes the omit and the second facade writer). The event ring is the only other channel the renderer reads. The feed reads the table, never the facade.
- The table exists in every route the game draws in. Worker route: the shared table `simLaneMain.js:760-763` already creates. Any route where the simulation steps in the same realm (the world-stills host `scripts/engine/world-stills/host.mjs`, node tests, any `workerClockMode` other than `worker-local`): stage 1 creates a plain-buffer table (`createRenderTable({ shared: false })` falls back to `ArrayBuffer`, `renderTable.js:112-116`) and runs the same `createRenderTableWriter` after each step. A worker with no shared memory is not a shipped route (Electron has it; `scripts/serve-web-release.mjs` requires `crossOriginIsolated`): it fails the boot with a message, never draws nothing.
- Beams, tether polylines and projectile groups stay on CDP1 until the SIM lane moves them to RTB2 sections (question 6); their render readers switch to the one clock in stage 5.

### B. One clock, one moment

Until stage 5 the feed draws at the moment the existing frame record already holds (`beginFrameRecord` in `src/render/presentedFrameRecord.js`, `presentedTimeS`): it finds the two table slots that bracket that time, interpolates with alpha clamped to [0, 1], holds at the newest slot, never extrapolates, never heals, and never interpolates across an epoch or generation change (I14). For moved members, the frame record's `presented(id, out)` and `presentedAnchor` answer from the feed's own presented pose (`tableFeed.presentedPose(id, out)`), so a ring, a rope end or a HUD bracket sits on the drawn body even while the fence extrapolates other bodies during a stall. Stage 5 replaces the fence: `worldFrame.js` becomes I2's FrameClock (`gameNow` in integer sub-ticks, advance `min(realDt, 50 ms) × timeScale`, clamp to newest published tick + D, present the pair at `t = gameNow − D`, never reverse), and `presented(id, out)` reads the table at that moment for every body.

### C. One look library, built at load

- New `src/render/instanceLayer/archetypeTable.js` (no three.js import; plain data and pure functions): `archetypeKeyOf(entity)` = manifest family + id + palette (+ variant), a pure function of fields set at spawn; `ARCHETYPE_FAMILIES` with per-key budgets taken from the manifest (the most a wave table can field at once, ×2); `archetypeKeysForLevel(levelStack, presetId)` from `levelStackFor` (`src/render/contentManifest.js:1171`); `RESIDENT_ACTOR_KINDS` (question 4). It replaces the recording-proxy inference in `leanBodies.js`.
- The load owner (`createLoadSession`, `src/render/loadSession.js:250` at HEAD, and the residency plan's `DEADLINE_CLASS.BLOCKING` step) gets one blocking step, `bodies`, for every level and both doors: for each key, build an exemplar through `visualFactory.build`, extract parts and roles (`bodyArchetypes.js`), `registerArchetype`, `freeze()`; then compile every program over the frozen group and prove it with one fenced touch draw (I18). Stages 1-3 compile through today's `precompilePipelines` (`src/render/precompile.js:397`, `compileAsync`); when render-frame.program-cache lands its ProgramCache takes the call, and stage 4 requires it. The veil waits for the step (R27: smooth play over a faster load).
- Key lookup is lazy and cached by (id, generation): first sight computes `archetypeKeyOf` from the facade entity once; a VISUAL journal record that bumps `rev` (`leanTransport.js` `lives` map) re-keys it. The RESERVED column (`RENDER_ROW` 23) stays reserved; moving the key into the table is a later job.
- **A key the load did not build is a bug, and it is drawn, never invisible.** `instanceLayer.js:147` throws on registration after `freeze()` today. Stage 1 changes that one branch: in a dev build it still throws; in a player build it appends the archetype's keys as new InstancedMeshes (existing keys, slots and buffers untouched), builds it through the same `visualFactory.build` that frame and counts `drawMisses.lateBuild` (and `lateCompile` if a program links). One code path at the wrong time, counted, so N1 and N2 see it; not a second path. A node closure test asserts zero unregistered keys for Swarm 1-30 and Helios across the four presets.

### D. One draw path for bodies

- **Instance layer, fed from the table** (`src/render/instanceLayer/tableFeed.js`, new; replaces `feedFromPoseTable.js`). Per frame it walks the presented slot's rows once (dense, in insertion order), pairs them with the previous slot by index when the slot `membership` stamps are equal and by id otherwise, and writes each member's matrix and per-instance appearance: tint (`instanceColor`), hit flash (a decaying per-member level driven by the event ring's IMPACT and DAMAGE records; replaces `hullHitFlash.js` clones), dissolve on `DYING`, alpha on `CLOAKED`, glow from `HULL`, hover and selection bits in `aInstParams.w`. Part visibility (`visibleMask`) carries damage smoke from `HULL` and plume parts from `THROTTLE`, `BOOST`, `REVERSE`. LOD is a per-member choice by projected radius with hysteresis; a LOD switch moves the member between resident keys, never builds. A full key is `drawMisses.overflow` and `popIn`, never silent.
- **Motion channels stay where the feel lives.** `shipMicroMotion.js` (`updateCraftMicroMotion` 1772, `updateDeathSpiral` 2617), `asteroidMotionPresentation.js`, `pickupMotionPresentation.js`, `ordnanceMotionPresentation.js` and `projectileMotionPresentation.js` stop writing Object3Ds and instead fill a plain pose-offset record (hull offset and bank, pitch, yaw; mount yaw per mount; bell heat per nozzle; scale); the feed composes it into the member matrix and part locals (`setMemberParts` overrides), and the player rig's adapter applies the same record to its Object3D. Mount part indices come from `scanMountPivots` run once at archetype build. Tumble, recoil, flinch, contact squash, line haul and death spiral survive for crowd ships.
- **Resident actors** (question 4): Object3D templates built in the same load step; spawn clones a template sharing geometry and materials (no upload, no compile), the same frame; the feed poses the clone's root from the same row at the same moment.
- **Coverage, every type in the swarm-r1 and adv-sector-traffic lock censuses:**

| Type (census) | Draw path | Stage |
|---|---|---|
| asteroid (entity rows and field dressing; 5 displacement variants and ore kinds) | instance; dressing registered as static members at sector load | 1 |
| debris, wreck, aftermath wreck | instance | 1 |
| pickup (credit chips, loot) | instance; bob and spin from a time uniform with an id phase | 1 |
| payload, container | instance | 1 |
| mine, vectormine | instance | 1 |
| beacon | instance; blink from a time uniform with an id phase | 1 |
| rigid prop | instance | 1 |
| ship (non-player, non-boss), drone, freighter | instance with craft channels | 2 |
| projectile with a factory mesh (missiles, heavy ordnance; `projectileSkipsVisualFactoryMesh` false, `weapons/recipes.js:943`) | instance with plume channel | 2 |
| ship:0 (player) | player rig Object3D, built at load | 3 |
| station (Adventure), planet, fauna, machine, non-rigid prop, bosses, `visualFactory.js:8075-8097` set pieces | resident actor | 4 |
| projectile, energy-card bolt | weapons presenter VFX pool, unchanged | — |
| fx | none (`visualFactory` returns null), VFX | — |
| station: Swarm hall pieces (299 in swarm-r1) | static merge, one instanced hall (79fe08a89ef), unchanged | — |

### E. One in-flight rule, one counter

In flight nothing builds, decodes, uploads, compiles, admits or holds a body. There is no stand-in, no upgrade, no ready flag and no per-draw wrapper. `state.render.drawMisses = { popIn, overflow, lateBuild, lateCompile }` is a plain always-on object (player builds too); the I39 hitch classifier, `frameTruth` popIn (`presentationRunner.js:1928-1986`, today fed by `renderResidency.visibleUnready`), the launch check, `probe-smooth-flight` and `src/testing/playerTruth/reader.js` all read it, and a `bodyDrawn(id)` predicate replaces every `!!entity.mesh` test of "is it on screen".

## 4. Files owned, and files not to touch

**Owned across the five stages:** `src/render/renderer.js`, `visualFactory.js`, `partsLibrary.js`, `bloom.js`, `precompile.js`, `instanceLayer/*`, the five motion files named in 3D, `worldObjectPicking.js`, `objectHoverFeedback.js`, `presentedAnchor.js`, `presentedFrameRecord.js`, `frameView.js`, `worldFrame.js`, `presentationQueries.js`, `loadSession.js` (its one new step), `src/core/presentationRunner.js`, `src/core/simLaneMain.js` (table creation for same-realm routes, the second facade pose writer, the fence imports), `src/core/wholeSimBrowserWorker.js` (`renderTableInclude` 186-192 only), `src/ui/worldObjectInteraction.js` (hover root 372-380), `src/ui/hud.js` (`presentedEntityAnchorPos` 1834-1860 only), `src/render/vfx/kit/shipMarkers.js:160`, `src/render/weapons/presenter.js` (`_mesh` at 1105 only), `scripts/engine/world-stills/host.mjs` (in-page table), every file the stages delete, their tests, `scripts/check-electron-new-game-launch.mjs`, `scripts/probe-smooth-flight.mjs`, `src/testing/playerTruth/reader.js`, and the generated `src/ui/gameGraphModules.js`, `src/ui/gameGraphWaves.js` and `index.html` modulepreload block (regenerate, never hand-edit).

**Import-and-call-site edits only** (a deleted module's import and the calls it fed, nothing else in the file): `src/render/shadowDepthAdmission.js` (imports `rigidOpaqueBatch`), `src/render/startupGpuResidency.js` (imports `leanDrawProof`), `src/render/foundryTapPreparation.js` (imports `openingAdmissionPlanning`), `src/render/cameraClearanceGuard.js` and `src/render/runtime/residencyAdmissionQueries.js` (import `entityMeshVisibility`; the latter also `authoredAdmissionPolicy`), `src/render/floorMarks.js`, `parallaxLayers.js`, `spaceBackground.js`, `vfx.js` (import `openingSubmissionPlan`; `vfx.js` also `hullHitFlash`), `src/render/openingEffectWarm.js` and `instanceLayer/instanceAppearance.js` (import `hullHitFlash`), `src/render/post/spaceRenderGraph.js` (imports `compiledWorldDrawCommands`), `src/ui/asteroid/asteroidRenderer3d.js` (imports `openingGpuAdmission`), `src/runtime/localCombatPublication.js` and `src/runtime/projectileDrawFrames.js` (import `snapshotFence`; they move to the FrameClock moment). `src/runtime/representativeCombatActors.js` (21 importers, the recipe parts camera and HUD read) is kept whole; its transport role goes with engine.wire4b-combat-frame-delete.

**Not this brief's, do not touch:** `src/core/combatTable.js` and `src/core/simSnapshot.js` (simulation-side, nine sim importers); `src/core/presentationJournal.js` (engine.wire4b-journal-delete); `src/core/simPoseTable.js`, `src/runtime/combatDrawPacket.js`, `combatPicturePublisher.js`, `committedCombatFrame.js` (producers, question 6); `src/render/asyncAdmission.js` (loader abort and deadline plumbing); the load-side residency modules `assetResidency.js`, `startupGpuResidency.js`, `packageCpuDetach.js`, `pipelineReadiness.js`, `shadowDepthAdmission.js`, `admissionSliceBudget.js`, `textureReadiness.js`, `liveSceneCook.js` beyond the import edits above (they act during load; the boot replacement owns them); anything under `src/systems`, `src/sim`, `src/ai`, `src/combat`; the Rust crowd core.

**Plan rows this brief absorbs** (retire each when its stage lands): render-frame.instance-feed-wire, render-frame.bodies-rocks, render-frame.bodies-pickups-bolts, render-frame.bodies-debris-wrecks (stage 1); render-frame.bodies-ships-crowd, render-frame.bodies-nav-shield-blob, render-frame.ship-micro-motion-channels (its output record; the split into channel modules and the seeded stream stay its own) (stage 2); render-frame.del-rigid-batch, render-frame.bodies-ships-object3d-delete, F4-INSTANCE (stage 3); render-frame.draw-guards-delete (in-flight half), render-frame.partslibrary-throttles, F3-READINESS (render half), render-frame.visibility-pass (LOD half) (stage 4); render-frame.pose-bracket, engine.presented-reader (stage 5). uf.unified-frame after-show R2-5, R2-6a/b, R2-7, R2-9, R2-10.

## 5. Stages

Every stage lands wired into the default game, deletes what it replaces in the same change, and ends with a commit or a revert. A test whose subject file is deleted is deleted with it; a player-visible behaviour such a test pinned is re-expressed once against the new structure (the hours include that). List a deleted path's importers before deleting it: `git grep -l -e "<name>.js" -- src test scripts`.

Why the hours are below the rows they absorb: the rows were priced one family at a time, each building its own registration, keeping a legacy fallback alive behind `SF_RENDER_PATH` and proving parity per family. Here one feed and one archetype table serve every family, there is no flag to keep, and the old path's tests are deleted with it rather than ported.

### Stage 1 — rigid crowd families drawn from the table, every look built at load (6 h; replaces rows priced at 15.5 h)

Families: asteroid (entity and field dressing), debris, wreck, pickup and credit chip, payload, mine, vectormine, beacon, rigid prop. In the swarm-r1 lock census these are 106 of the round's 153 spawns (51 loot drops, 45 collision debris, 10 aftermath wrecks).

1. Write `archetypeTable.js` and `tableFeed.js` (3C, 3D), the `drawMisses` counter and `bodyDrawn(id)`; change `instanceLayer.js:147` as 3C says.
2. Re-point the instruments first: `presentationRunner.js:1928-1986` popIn source, `check-electron-new-game-launch.mjs:152` `hasMesh` → `bodyDrawn`, `probe-smooth-flight.mjs` asteroid pop-outs and `meshBuild` (1154) → `drawMisses`, `src/testing/playerTruth/reader.js`.
3. Make the table exist in every route (3A): a plain-buffer table plus writer for same-realm simulation in `simLaneMain.js` and the world-stills host.
4. Add the `bodies` blocking load step for every level, both doors; `_beginLeanBodyArchetypes` (`renderer.js` ~22822-22945) becomes that step, and the Swarm-only gates at 21900 and 23021 go. Compile through `precompilePipelines`.
5. Move the families: `asteroidMotionPresentation.js` and `pickupMotionPresentation.js` fill pose-offset records; their Object3D build and sync branches in `renderer.js` go (the rock and pickup `enqueueMeshBuildCandidate` callers including 1734, `holdFirstFlightBuffers` for asteroid and payload, `_runRockFamilyDecodeRewarm` 32231, `_runKeyedAsteroidSpecimenWarm` 32500-32570, `_syncAsteroidInstanceSubmission` 32701), and the asteroid boundary-upgrade jobs in `partsLibrary.js`.
6. One pose source for moved members (3B): `presentedFrameRecord.js` and `presentedAnchor.js` answer them from `tableFeed.presentedPose`.
7. Picking and hover: `worldObjectPicking.js` (leaf raycast 201-530) gains a ray against presented rows (archetype bounding sphere, then the archetype's part boxes); `objectHoverFeedback.js` sets the member's hover bit instead of tinting leaves. Shift-Tab rock picks and the rope's target ring keep working.
8. A test asserts the worker's combat omit (`combatOmitPoseFor`) never covers a stage-1 family, so none of them is missing from the table.

Created: `src/render/instanceLayer/archetypeTable.js`, `src/render/instanceLayer/tableFeed.js`, `test/archetype-table-closure.test.mjs`, `test/table-feed.test.mjs` (includes the 300-member under-1-ms timing). Changed: `renderer.js`, `partsLibrary.js`, `loadSession.js`, `simLaneMain.js`, `instanceLayer.js`, `instanceAppearance.js`, `bodyArchetypes.js`, the two motion files, `presentedFrameRecord.js`, `presentedAnchor.js`, the picking and hover files, `presentationRunner.js`, the instruments, `scripts/engine/world-stills/host.mjs`, `src/runtime/renderPath.js` (bodies track lines). **Deleted: `asteroidInstancePool.js` (1,410), `leanBodies.js` (893), `creditChipBatch.js` (403), `feedFromPoseTable.js` (276), and the `BODIES_LEAN_DEFAULT` switch: 4 files, 2,982 lines.** 25 test files and 6 scripts import them.

Expected: `drawMisses.popIn` 0 and no in-flight build, upload or compile for these families in Swarm rounds 1-4 and the first 10 s of Adventure; asteroid pop-outs 0; draws for these families equal the number of live (geometry, material) keys, flat in body count; **N1 down at least 30% from stage 0** (see the kill rule for the exact test).

### Stage 2 — crowd craft on instances, one facade pose writer (6 h)

Families: ship (non-player, non-boss), drone, freighter, factory-mesh projectiles.

1. `shipMicroMotion.js`: `updateCraftMicroMotion` (1772) and `updateDeathSpiral` (2617) compute into the pose-offset record, with an Object3D adapter (the player keeps it until stage 3) and the feed adapter for members. `ordnanceMotionPresentation.js` and `projectileMotionPresentation.js` the same.
2. Archetype build records mount part indices (`scanMountPivots`), plume parts and nav-light parts; channels from `THROTTLE`, `BOOST`, `REVERSE`, `HULL`, `BANK`, `PITCH`, `ANG` and event-ring IMPACT and DAMAGE records. Hit flash becomes the per-member flash level everywhere.
3. Worker: `renderTableInclude` (`wholeSimBrowserWorker.js:186-192`) stops omitting combat-packet bodies, so every ship is a row. **The single facade pose writer is `leanTransport.js` `copyTableToFacade`**: delete `simLaneMain.js`'s CDP1 facade writer (`retainedLegacyActorPoses` 1200-1260, `leanFacadeRowOwnedElsewhere` 2601 and what feeds them). No body is drawn from CDP1: delete the `state.render.combatActors` handback (12 references in `renderer.js`) and `render/representativeCombatActors.js`; `presentedAnchor` answers hull anchors from the feed's presented member (archetype anchor local × member matrix), so beams and ropes stay on the hull that is drawn. CDP1 keeps carrying beams, attachments and cues.
4. Readers of a ship's Object3D move to `presented(id)` and `bodyDrawn(id)`: `hud.js` `presentedEntityAnchorPos` (1834-1860), `shipMarkers.js:160`, `weapons/presenter.js` muzzle `_mesh` (1105), `worldObjectInteraction.js` hover root (372-380). Main-side facade readers of `.mesh` (`ceresWorkfleetActuation.js:41,53`, `ceresWorkfleetLayoutAdmission.js:131`, `entity.js:136`, `machineryPresentation.js:124`, `world/farActorTable.js:197`) read `bodyDrawn`; none is simulation code, so no hash moves.
5. A crowd ship's VISUAL change re-keys the member to another resident archetype.

Changed: `shipMicroMotion.js`, the two projectile motion files, `renderer.js` (craft branches of `syncEntityViewsSteps`), `wholeSimBrowserWorker.js` (include predicate only), `simLaneMain.js`, `presentedAnchor.js`, the readers in step 4, `vfx.js`, `openingEffectWarm.js`, `instanceAppearance.js`. **Deleted: `hullHitFlash.js` (187), `src/render/representativeCombatActors.js` (179): 2 files, 366 lines, plus the second facade pose writer.** 26 test files import these and `shipMicroMotion.js`; the feel tests stay and assert on the pose-offset record.

Expected: no crowd ship, drone, freighter or missile builds, clones a material or pops in during flight; the 10 Swarm round-1 hostiles cost draws per hull type, not per ship; no N1 hitch owned by craft builds or per-entity clones.

### Stage 3 — the player rig resident, the rigid batch family out (4 h)

1. The player ship is a resident Object3D built in the `bodies` load step and posed through the stage-2 adapter; a loadout change rebuilds it while docked only. `_replaceShipAppearance` (`renderer.js` 29916-30232) and `rebuildShipMesh` (29758) keep only that docked rebuild.
2. Delete the rigid opaque batch cohort and its submit plumbing: the `renderer.js` region 32040-32230 (`_enableRigidOpaqueBatch`, the Ashline bench setters, `_syncRigidOpaqueBatchProbe`) and `_runRigidOpaqueBatchSpecimenWarm` (32314-32458); import edits in `shadowDepthAdmission.js`, `precompile.js`, `bloom.js`, `partsLibrary.js`, `openingGpuAdmission.js` (deleted whole in stage 4).

**Deleted: `rigidOpaqueBatch.js` (2,100), `opaqueMaterialBatch.js` (491), `rigidOpaqueBatchPolicy.js` (451), `instanceChunkSubmitPolicy.js` (233), `renderEntityFrame.js` (202), `persistentSubmitLanes.js` (151), `materialBatchKey.js` (104), `rigidBatchShadowGate.js` (74), `ashlineFactorPalette.js` (68; its only importers are `rigidOpaqueBatch.js` and the bench setter), `rendererPoolProducer.js` (26): 10 files, 3,900 lines.** 36 test files and 4 scripts import them.

Expected: one body draw path left for crowd bodies (the instance layer) and one Object3D for the player; the player ship's look unchanged in the stills; no hitch owned by the rigid batch's warm or cohort switch.

### Stage 4 — nothing builds in flight: resident actors in, the build queue, upgrade queue, admission lanes and draw wrappers out (6 h; replaces rows priced at 15.5 h)

Needs render-frame.program-cache landed (its ProgramCache compiles the `bodies` step).

1. `RESIDENT_ACTOR_KINDS` templates are built in the `bodies` load step; spawn clones the template the same frame.
2. Delete the in-flight build machinery in `renderer.js`: `RUNTIME_MESH_BUILD_BUDGET` (1429), `enqueueMeshBuildCandidate` (1492) and its callers, `_drainPendingMeshBuilds` (29057), `_drainProtectedFirstFlightBuilds` (29073), `_drainMeshBuildQueue` (29178-29757), the `_noMesh` latch, the `geometryPending`, `authoredPending`, `pipelinesPending`, `admissionVisible`, `sfAdmittedOnce` and stand-in flags, and the opening first-picture path (32734-33371, `prepareOpeningFirstPicture` 33034), which the load step replaces. `optimizeStaticBatches` (`visualFactory.js:541`) now runs only inside the load step; deleting it for cook-time merging is uf DS-2.
3. Delete the `partsLibrary.js` stand-in and boundary-upgrade machinery (`residentWholeShipStandInRecord` 2820, `enqueueBoundaryUpgrade` 6581 through `authoredUpgradeConcurrencyLimit` 9100 and its diagnostics ~9300-9349): an authored look is built once, at load.
4. Delete the draw wrappers: `bloom.js` `installUnreadyDrawGuard` (1783) through the `renderBufferDirect` swaps (2230, 2243, 2249) and the `scene.add` hook (2328); `renderer.js:9627-9639`; `openingGpuAdmission.js` whole. Remove the `stampOpeningSubmissionPackage` calls from `floorMarks.js`, `parallaxLayers.js`, `spaceBackground.js`, `vfx.js`, `precompile.js`, `partsLibrary.js` and `renderer.js`, and the import edits listed in section 4.
5. `drawMisses.lateBuild` and `lateCompile` throw in dev builds.

Changed: `renderer.js`, `partsLibrary.js`, `visualFactory.js`, `bloom.js`, `precompile.js`, the import-edit files, `src/runtime/renderPath.js` (passes track lines). **Deleted: `openingGpuAdmission.js` (1,832), `openingSubmissionPlan.js` (1,593), `leanDrawProof.js` (499), `liveGeometryAdmission.js` (488), `latePipelineAdmission.js` (448), `render/runtime/openingAdmissionPlanning.js` (350), `render/runtime/hiddenSubtreeLifecycle.js` (329), `authoredUpgradePolicy.js` (249), `authoredAdmissionPolicy.js` (165), `readyPackagedBodies.js` (162), `compiledWorldDrawCommands.js` (142), `flightReadySet.js` (138), `entityMeshVisibility.js` (120), `openingAdmission.js` (94), `bodyAdmissionFamilies.js` (87), `crucibleWarmPackageResidency.js` (52), `appearanceAdmissionReceipt.js` (42), `spawnReconcileGate.js` (41): 18 files, 6,831 lines, plus about 2,800 lines of `partsLibrary.js` and about 1,900 of `renderer.js`.** 65 test files and 7 scripts import them.

Expected: zero in-flight builds, uploads and compiles anywhere in Swarm rounds 1-4 and Adventure; no N1 hitch owned by `compile`, `upload`, `meshBuild` or `admission`; **N1 under 0.1 per minute**, or the residue is owned by `gc`, `sim`, `autosave` or `restore` and named for those owners.

### Stage 5 — one clock: FrameClock and presented(id) over the table; fence, snapshot and publisher out (5 h; replaces the render rows priced at 7.5 h)

Needs F1-WIRE-4A (worker steps to a target tick). Cheaper than the rows because the frame record and FrameView API already exist (uf R1-2) and the feed already reads the table.

1. `worldFrame.js` becomes the FrameClock (3B). `src/core/presentedWorld.js` (new; absorbs engine.presented-reader) answers `presented(id, out)` over the table with generation and epoch checks; `presentedFrameRecord.js`, `frameView.js` and `tableFeed.js` all present at its moment; `presentedAnchor.js` keeps its API (14 VFX importers unchanged) over the same reader.
2. The combat draw readers (`localCombatPublication.js`, `projectileDrawFrames.js`, and through them beams and ropes) take the FrameClock's moment instead of the fence's.
3. Delete the fence region of `renderer.js` (30400-30658, the fence pack in `prepareFrame` 33781-33905, `_presentationPublisher` 10879, `_snapshotFence` 10885, `_applySharedPoseFeed` 30419), the `snapshotFence` imports in `simLaneMain.js` and `presentationRunner.js` (9; its combat-picture host at 20 stays for the SIM rows), and `presentationQueries.js`'s world reads; `leanTransport.js` stops minting journal records for the publisher.

Changed: `worldFrame.js`, `presentedFrameRecord.js`, `frameView.js`, `presentedAnchor.js`, `tableFeed.js`, `renderer.js`, `simLaneMain.js`, `presentationRunner.js`, `presentationQueries.js`, `leanTransport.js` (publisher minting only), the two combat readers. **Deleted: `snapshotFence.js` (2,187), `presentationWorld.js` (1,695), `presentationPublisher.js` (565), `poseAgeRecorder.js` (354), `presentationSnapshot.js` (247), `presentationBindMemo.js` (125): 6 files, 5,173 lines.** 45 test files and 6 scripts import them. After this stage nothing reads PSE1, and engine.wire4b-pse1-delete is unblocked.

Expected: one presented moment for every hull, anchor, beam, rope and shot; no rate servo, re-seat or catch-up; no N1 hitch owned by `present` or `compose`; **N1 under 0.1 per minute**.

**Total: 40 files deleted (19,252 lines), plus about 7,000 lines inside surviving files (`renderer.js` about 3,700, `partsLibrary.js` about 2,800, `bloom.js` about 470). The biggest: `snapshotFence.js` (2,187), `rigidOpaqueBatch.js` (2,100), `openingGpuAdmission.js` (1,832), `presentationWorld.js` (1,695), `openingSubmissionPlan.js` (1,593), `asteroidInstancePool.js` (1,410).** New: four source files.

## 6. Kill rule (judged after stage 1, on the owner's laptop, by the lead)

**It is working** when all of these hold in the four Swarm runs (rounds 1-4) and the first 10 s of Adventure:
- `drawMisses.popIn` = 0 and `lateBuild` = `lateCompile` = 0 for the stage-1 families; asteroid pop-outs 0; draws for those families equal live keys, not bodies.
- No N1 hitch is owned (LoAF scripts and the hitch classifier) by a build, upload or compile of those families.
- **N1 falls by at least 30% from stage 0.** These families are 106 of swarm-r1's 153 spawns. If the stage-0 owners show those families' builds own less than 30% of stage-0 hitches, the bar is that share instead, and the lead writes it into section 9 before stage 1 is judged.
- `test/table-feed.test.mjs` measures the feed under 1 ms for 300 members.

**Stop and change approach** if any of these is true:
- A moved family still builds or pops in during flight. The manifest cannot close the set of looks a level shows, so the premise is wrong: change to a cook-time archetype table emitted with the content packages, not more runtime gates.
- The feed costs more than 1 ms per frame in Swarm round 4. JS on main is the wrong place for per-member work: move pose interpolation into the vertex shader (two slot matrices and alpha as attributes) before touching ships.
- N1 misses the bar above, or the world-stills check shows a moved family looking wrong and it is not fixed within the stage's budget: revert the stage and say why in two lines.

## 7. Risks

- **Determinism and replays.** No stage changes simulation behaviour. The one worker edit is a publication predicate (stage 2), applied after the step to state already computed. `npm run -s check:sim` and the 17 behaviour-lock replays must not move; a moved hash is a bug in the change, not a re-record. F1-WIRE-4A may re-record on the SIM lane; that is not this brief's.
- **Saves.** Nothing here is saved. No saved shape changes; no migration.
- **What the player could notice.**
  - The load veil holds longer by the archetype build and program compile (Swarm 1-30's files are already loaded during the Armory by render-frame.swarm-load; this adds CPU build and compile). R27 accepts that trade. Each stage's report gives the `bodies` step's time from the load session's step timing, so the boot replacement can take it.
  - Per-entity material tweaks become per-instance tint and flash: hit flash, hover glow and damage looks must match today's in the stills.
  - Tab and Shift-Tab selection, hover and the rope's target ring change path in stages 1 and 2 (the owner's live verbs): they must look and behave the same.
  - After stage 5, during a sim stall bodies hold at the newest tick instead of sliding up to 0.1 s ahead and snapping back.
- **The one thing most likely to sink it:** the crowd ship's driven parts. `updateCraftMicroMotion` is about 850 lines writing mount pivots, nozzles and bell heat skins straight into meshes. If its split into a pose-offset record does not fit stage 2's six hours, crowd ships would lose turret tracking and bell heat, and stage 2 does not land with half the look. The fallback is not a second path: land stage 2 with crowd craft as resident actors (template clones; still nothing built in flight, so N1 and N2 are still met) and move them to instances in a follow-up once the split is done.
- **Shared files.** `bloom.js` had uncommitted edits from another agent at writing; `loadSession.js`, `residencyManager.js` and `contentManifest.js` were being edited too. Edit by symbol, commit own hunks by path, check `git diff -- <path>` first. Several of the files above are CRLF blobs: check numstat before committing.

## 8. Checks (every stage)

Through `node scripts/test-kit/own-tree.mjs --own=<this stage's files> -- <command>` so other agents' edits are served at HEAD:
- `node --check <file>`, one file per call, for every changed and new file.
- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <up to 8 test files>`, repeated over the stage's new and rewritten tests and `test/instance-layer.test.mjs`, `test/frame-record.test.mjs`, `test/archetype-table-closure.test.mjs`, `test/table-feed.test.mjs`.
- `npm run -s check:sim`: prints the same hash as before the stage.
- `node scripts/engine/behaviour-lock.mjs check`: all 17 replays pass against the committed goldens in `design/program/engine/replays/` (nothing is re-recorded).
- `node scripts/check-src-imports.mjs`.
- `node scripts/gen-game-graph-waves.mjs` then `--check`; `node scripts/sync-modulepreload.mjs` then `--check` (a deleted module must leave both generated lists and `index.html`).
- Looks: before the stage, at HEAD, `node scripts/engine/world-stills.mjs record --only=<ids>`; after it, `node scripts/engine/world-stills.mjs check --only=<ids>`, and open every PNG. Ids: `foundry-r1-t100`, `foundry-r1-t900`, `foundry-r12-t300`, `foundry-r12-t700` (all stages); `boss-iron-maw-t800` (stage 4); `adv-helios-station-t500`, `adv-helios-traffic-t800` (stages 1, 2, 4). The stills host steps the simulation in-page, so it reads the plain-buffer table stage 1 gives it (3A) and runs the `bodies` step through the same load call; if a still shows a moved family missing, that is the table or the load step in that route, not the look.
- The lead, once per landed stage on the owner's laptop: the N1 four-run command and the N2 commands from section 1.

## 9. Done means (numbers)

| After | N1 frames > 50 ms per minute, Swarm r1-4 | N2 pop-ins, first 10 s (Adventure / Swarm r1) | In-flight builds + compiles |
|---|---|---|---|
| Stage 0 (lead fills in) | ____ (share owned by stage-1 family builds: ____) | 4+ / ____ | non-zero |
| Stage 1 | at least 30% below stage 0 (or the share above) | 0 for stage-1 families | 0 for stage-1 families |
| Stage 2 | no hitch owned by craft builds or clones | 0 for stage-1 and stage-2 families | 0 for those families |
| Stage 3 | no hitch owned by the rigid batch | same, plus the player ship | same |
| Stage 4 | **under 0.1 per minute**, or the residue owned by gc, sim, autosave or restore and named for those owners | **0 / 0** | **0** |
| Stage 5 | **under 0.1 per minute**; no hitch owned by present or compose | 0 / 0 | 0 |

## Critic review (Opus, 12-08): required fixes before a builder starts

VERDICT: UNSOUND

The target is right: every look resident before the veil lifts, bodies drawn as instances straight from the table, one clock, and the admission machinery deleted. The way the brief gets there does not work at HEAD. Its load step builds every look by calling `visualFactory.build`. For authored bodies, which are most of the cast, that call returns the procedural stand-in, and the real look is composed later by the very upgrade queue the brief deletes. Below are the defects, worst first, then the design to build instead.

HEAD is now `bdb2574d45c`. Nothing under `src/` changed since the brief's `4f87cc7d18f`, so its line numbers still apply.

**DEFECTS**

1. **The load step cannot make authored looks. This is the blocker.**
   - In release mode every ship goes through `visualOverrides.js:2204`, `wrapShipWithAuthoredParts` (`partsLibrary.js:3150`). That returns the procedural stand-in with `userData.requestAuthoredUpgrade` set. The same is true for cargo capsules (`partsLibrary.js:3371`), stations (4304) and place props (4532).
   - `bodyArchetypes.js:944-947` refuses such a root as `authored-pending`: "registering it would draw the stand-in for the whole run".
   - `test/lean-bodies-archetypes.test.mjs:291` pins a wreck as `authored-pending`.
   - So section 3C would register stand-ins for ships (stage 2) and for wreck, payload, container and rigid prop (stage 1). Meanwhile stage 1 deletes `fallbackKeys`, and stage 4 deletes the authored compose path (`enqueueBoundaryUpgrade` through `authoredUpgradeConcurrencyLimit`). Nothing in the brief makes the authored look at all.
   - Change: make the brief's own fallback the main design. A cook-time archetype table, emitted with the release packages (`10_ENGINE.md:135`), registers parts straight from the cooked GLB records. No `visualFactory.build` call, no stand-in.

2. **The kill rule cannot fail, and N1 cannot read its own target.**
   - Section 6 lowers the bar to "that share" when stage-1 builds own fewer hitches, so a wrong approach passes.
   - Stage 1 never touches the four measured pop-ins. They are ships (N2a: `ship_pelican`, `ship_hawser`, `ship_mule`). Stage 1 instead picks the cheapest builds: wrecks already clone through `readyPackagedWreck` (`visualFactory.js:8131`), and rocks and chips are already pooled.
   - Four 60 s runs is 4 minutes, so "under 0.1 per minute" means zero events. A true rate of 0.3 per minute still shows zero about 30% of the time (e^-1.2).
   - N1 counts gaps between main-thread submissions. It cannot see a 123 ms simulation step that shows up as a frozen picture.
   - Change: stage 0 is required before dispatch. Order the stages by measured hitch owner, ships first. Use a fixed bar with no share escape. Measure for at least 30 minutes per judgement. Add a second number: frames where presented sim time stood still, or the probe's worst-10 s world pace, or state plainly that sim stalls belong to rebuild.A-C.

3. **A sector jump meets a frozen instance layer, and the sector loader is not in the brief.**
   - `sectorArchetypeBank.js:1-13` is "the one place a sector's closed cast is made resident". It runs `prefetchSector` during the jump charge and `loadSector` at arrival.
   - `loadSession.js:1-10` only holds state ("no timers") and does not run steps. Its `SESSION_KINDS` include `'sector'` (line 18).
   - `instanceLayer.js:147` freezes registration. Under the brief, every Adventure jump to a sector with new looks becomes a counted `lateBuild` in flight, which is both a hitch and a pop-in.
   - Change: own `sectorArchetypeBank.js`. Register the destination's keys append-only during prefetch (RUNWAY) and the tunnel, release them on leave, make registration-after-freeze a first-class sector-load path rather than a miss, and add a jump to the N2 window.

4. **Stage 2 deletes the wrong `representativeCombatActors.js`, and misses 13 importers.**
   - `src/render/representativeCombatActors.js` is imported by:
     - `camera.js:8` (camera follow, used at 389 and 974)
     - `shipPitchPresentation.js:14`
     - `vfx.js:130`
     - `vfx/doctrineTellVfx.js:3`
     - `vfx/kit/powerFx.js:39`
     - `vfx/tetherCableEventMethods.js:6`
     - `ui/hud.js:17` (used at 1548, outside 1834-1860)
     - `ui/line/model.js:10`
     - `ui/masslineHud.js:27` (7 uses)
     - `ui/orrery/hudAdapter.js:38`
     - `partsLibrary.js:89`
     - `presentedAnchor.js:16`
     - `renderer.js:347`
   - Section 4's "21 importers, the recipe parts camera and HUD read" describes this render file, not `src/runtime/representativeCombatActors.js`. The runtime file has 8 src importers.
   - Change: list all 13 importers in stage 2 and move each to `presented(id)`, or keep `representativeActorForId` as a thin shim over the feed. Name the HUD and VFX lane owners whose files these are.

5. **Per-rock culling is removed, against I16.**
   - `instanceLayer.js:22-23`: "Frustum culling is therefore per draw key, not per body."
   - `asteroidInstancePool.js:11` and 621-634 / 763-775 cull each rock against the view and shadow frustum before compaction today.
   - I16 requires "compacted instancing ... from a visible list". The brief absorbs only the LOD half of `render-frame.visibility-pass`.
   - The GPU is the tight limit on this laptop: GPU tail averaged 32.08 ms (`10_ENGINE.md:236`).
   - Change: `tableFeed` culls every member against the view and shadow frustum and writes compacted per-key ranges (`mesh.count` = visible). Static field dressing goes into spatial cells, each with its own bounds. Absorb the whole visibility row.

6. **Hit flash and other readers of a body's model break.**
   - Stage 2 deletes `hullHitFlash.js`, but the flash feed (`vfx.js:539`, 4626, 11456) and `syncHullHitFlash` for models (`renderer.js:31390`) still serve the player rig, bosses and resident actors. A per-instance flash cannot reach them.
   - Readers of a body's model the brief does not list:
     - `statusMatterVfx.js:253` and 353-360: walks the hull subtree, and line 354 hides the effect when there is no model. Freeze, fire and shatter on rocks vanish in stage 1.
     - `combatContactVfx.js:84`
     - `powerPlow.js:122`, 136, 191
     - `threatHalo.js:1802`
     - `cameraWitness.js:32`, 194, 221
     - `salvageTender/presentation.js:188`
     - `ironMawFirebox.js`, `heroRig.js`
   - Change: keep `hullHitFlash` for the closed list of bodies that stay models, and move the flash feed into `instanceAppearance`. Give status matter and contact effects the archetype's part geometry and member matrix through `presented(id)`. List every reader of `state.render.meshes` per stage.

7. **Coverage comes from two lock censuses, not the factory switch.**
   - `charge`, `bomb`, `massSeed` and `masslineSnareAnchor` (`visualFactory.js:8124-8127`) are spawned by player verbs and are in no stage.
   - After stage 4 deletes the build queue, a model type missing from `RESIDENT_ACTOR_KINDS` has no draw path at all. The `lateBuild` escape only covers instance keys.
   - Change: the closure test enumerates the `visualFactory` type switch plus every spawn definition. Add these four types to stage 1.

8. **A live instancing path is missing from section 2.3, and stage 3 breaks it.**
   - `partsLibrary.js` runs its own pool for authored GLB parts: `allocateInstance` 18253, `createInstanceChunk` 18408, meshes named `GLTFKit_InstancePool_*`.
   - Stage 3 deletes `instanceChunkSubmitPolicy.js` and `materialBatchKey.js`. The pool calls the first at 18788 and 18827 for its shadow-caster radius policy, and imports the second at 155-158 (`stampGeometryBatchKey` 17035, `instancePoolIdentity` 19059). These are behaviour, not dead imports.
   - Change: list the pool as a body draw path. Delete it in the stage that moves authored parts onto the instance layer, and only then delete those two modules.

9. **An existing template cache is deleted and then rebuilt.**
   - `readyPackagedBodies.js` already keeps resident templates (32) that live bodies clone (`visualFactory.js:8031`, 8131). Stage 4 deletes it, then builds "resident actors" again.
   - Change: grow it into the resident-actor cache: capture at load, share materials, no per-body material clones.

10. **"Player rig rebuilds while docked only" breaks taking over another ship in flight.**
    - `shipControlTransfer.js:192` recomputes the player's hull in flight. `ships.js:2727` emits `ship:appearanceChanged` whenever a fit changes.
    - Change: build templates for every hull the player can take in the sector, and swap at the transfer.

11. **Stages 1-4 draw bodies on two clocks.**
    - The ring holds 8 ticks (`renderTable.js:35`), about 133 ms.
    - The fence can trail the newest tick by up to 0.5 s before it re-seats (`snapshotFence.js:29` and 33). When the fence's time falls outside the ring, the feed's behaviour is undefined.
    - A rope between a ship drawn on the fence's clock and a rock drawn by the feed splits apart.
    - Change: say what the feed does when the fence time is outside the ring. Better, land stage 5 together with F1-WIRE-4A before stage 2.

12. **The archetype key is declared by hand, with no proof it is complete.**
    - `leanBodies.js:15-25` records that the build reads appearance, `isPlayer`, team, `volatileClass`, vesper, radius, and fracture and hulk inputs.
    - The closure test only proves every key is registered, not that two bodies with one key look the same.
    - Change: the worker writes the archetype id into the column I4 reserves in the table (`RESERVED` 23) at spawn. Keep a twin-build equality check per key in dev.

13. **Boot time and job ownership clash with rebuild.D-boot.**
    - D's "Launch to round 1" GPU leg is ≤8 s cold (`rebuild.D-boot.md:114`). E adds the archetype build and compile there with no budget.
    - `render-frame.program-cache` is claimed by both briefs: E says cloud lane 2, D absorbs it into its stage 2.
    - Both briefs edit `renderer.js` and `precompile.js`, and stage 4 deletes `prepareOpeningFirstPicture`, which D's first picture relies on.
    - Change: give the archetype build and compile a budget (keys × ms per build + program count), name one owner for the program cache, and set the order between D and E.

14. **The hours do not fit the 90-minute rule.**
    - Stage 1 (6 h) covers 9 families, 4 instruments, the table in a new route, a load step, picking, and 25 tests.
    - Stage 4 (6 h) covers 18 files, about 4,700 lines inside surviving files, 65 tests, and every resident actor.
    - Change: split into commits of one family or one module each, every one wired in and deleting what it replaces.

15. **npm checks break with no stated fate.**
    - `check:assets:live` (imports `materialBatchKey` and `rigidOpaqueBatchPolicy`)
    - `check:visual-stability` (`entityMeshVisibility`)
    - `check:presentation-snapshot` and `check:sim-transport` (`presentationSnapshot`)
    - Change: say per stage whether each is deleted or re-pointed.

16. **Browsers without cross-origin isolation become a boot failure.**
    - Section 3A makes this a hard failure. `renderTable.js:31-32` and `simLaneMain.js:386-393` show a transfer fallback that works today.
    - Change: add it to the lead's questions as a product call.

17. **False or stale claims.**
    - `renderer.js:9627-9639` is a wrapper installed only when perf counters are requested (comment 9622-9626). Deleting it removes the per-draw attribution of shader links that the kill rule's hitch owners depend on.
    - The bloom guard is created with `disarmOnSettle: true` (`renderer.js:36591`, `bloom.js:3291`), so it is off once programs settle, not "on every draw".
    - `workerClockMode` is the constant `'worker-local'` (`simLaneMain.js:524`), so the "same-realm route" branch is dead code.
    - Bloom line numbers are off by about 5: `installUnreadyDrawGuard` is at 1778, the `scene.add` hook at 2323.
    - Not defects: replays only see a publication change (no replay hash reads the table), and nothing is saved (`sfStableEntityKey` readers are all render-side).

**WHAT I WOULD BUILD INSTEAD**

1. The release asset builder emits one cooked archetype table per level tier. Each record covers a key any spawn can produce (whole-ship files by def id and traffic role, cargo, props, wreck fragments, and the procedural rock, chip and mine variants baked offline): part geometry, material variant, local matrix, banking, roles (mount, plume, nav, driven), LOD set and budget. Nothing at runtime composes a look and no stand-in exists.
2. The worker writes the archetype id into the column I4 reserves in the render table, at spawn and on every visual change. The feed then needs neither the main-thread copy of the entities nor the journal to know what to draw.
3. The single loader (`sectorArchetypeBank` with `residencyManager`) decodes each record, registers it append-only in the instance layer, compiles through the one program cache and proves it with a fenced touch draw. That happens while the player waits behind the loading screen at the doors, and during the jump charge and tunnel for sector travel. Leaving a sector releases its keys.
4. One feed per frame reads the table at the one presented moment (FrameClock with F1-WIRE-4A, landed first so no body is ever on two clocks). It culls each member against the view and shadow frusta, picks LOD by projected size, and writes compacted per-key ranges. Model clones of the same cooked records exist only for the closed list: the player rig including takeover hulls, skinned bosses, and menus.
5. Stages run in measured-owner order: ship looks first, since they are the measured pop-ins, then rocks, debris and loot, then the deletions. Each stage deletes the path it replaces (the authored-part pool, rigid batch, rock and chip pools, upgrade queue, fence). Each is judged against a stage-0 baseline of at least 30 minutes, with a count of frames where presented sim time stood still so simulation stalls are visible too.
