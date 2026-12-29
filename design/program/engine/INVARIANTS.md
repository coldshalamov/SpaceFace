# SpaceFace engine invariants

Use these stable rule numbers to find the code responsible for a player-visible result.
The [engine map](TARGET.md) follows one action through the system.
The [owner's rulings](../../overhaul/00_RULINGS.md) govern play. Each **target** names a
foundation row in the [work list](../../../plans/first-hour/fh2-jobs.json).
Check [current ownership](../../../build_map.md#work-in-progress) and the live producer before treating a target as unfinished. The sections retain their numbers for incoming references.

## 1. Simulation, time and transport

| Rule | Current contract and source |
|---|---|
| I1 Threads | The simulation worker steps gameplay. The page owns input capture, WebGL2, DOM and audio. `scripts/check-worker-allowlist.mjs` lists worker construction sites for the simulation, asset loader, GLB prepass, save system and opt-in footage encoder. |
| I2 Clock | `FlightStepClock` in `src/core/flightPacing.js` extends `FixedStepClock` in `src/core/clock.js`. The worker accrues wall time through `PacingRamp` and advances fixed 60 Hz ticks. `MAX_CLOCK_STEPS` and `MAX_DEBT_TICKS` are four. `CLOCK_WORK_BUDGET_MS` is 14. A turn can defer steps and shed excess whole ticks while retaining fractional phase. The display never requests a target tick. See `test/fixed-step-clock.test.mjs` and `test/sim-clock-catchup.test.mjs`. |
| I3 Time domains | Gameplay uses state.simTime and state.rng. The worker publishes a mean rate and scheduled deadline per step. Main's `DisplayClock` still uses actual publication time and `easedPacingScale` from `src/core/timeEffects.js` to choose a moment up to one tick behind the newest snapshot. The clock resets on epoch, lifecycle or time discontinuity and never advances past that snapshot. Menu animation uses wall time. `src/core/wallNow.js` supplies `wallNowMs`. |
| I4 Transport | `src/core/renderTable.js` carries RTB2 poses, vitals and combat groups. `src/core/leanTurnPublish.js` and `src/core/leanTransport.js` pair ordered event records and durable messages with this replaceable picture. Preserve sequence across spills. Save results and command acknowledgements must survive a skipped picture. |
| I5 Shared memory | `src/main.js` calls `readBootCapability` from `src/core/bootCapability.js`. Missing isolation, SharedArrayBuffer or WebGL2 blocks player boot. The transport code still accepts a transfer configuration. Shared-only player transport is a separate change (target, LIFE-W2). |
| I6 Entity layout | `TransformTable` in `src/core/transformTable.js` stores position, previous position and velocity in columns. `ColumnVec3` supplies a vector view. Spawn order is independent of slot reuse. Plain bolt shells still exist (target, SIM-21). |
| I7 Identity | `src/core/entity.js` can reuse an id from freeIds. `stampOccupantGeneration` distinguishes successive occupants. Check lifetime and world before reusing a hit, selection, attachment or mesh. A matching slot or number alone is insufficient. |
| I8 Spatial queries | `src/core/spatialQuery.js` uses `src/core/csrGrid.js` and cached cover. `src/core/spatialStep.js` tracks additions. Preserve mid-step births, movement, candidate order and the caller's exact test. |
| I9 Physics | `src/core/sg02DynamicBodyOwner.js` owns Rapier bodies. `src/core/physics/sleepPolicy.js` and `src/core/physics/floorLaw.js` govern rest and the play plane. Preserve momentum, contact order and wake on force. `src/core/projectileFlight.js` integrates bullets in a per-world `ProjectileStore`. Restore in live order and release only that world's slots. `src/core/physics.js` sweeps for hits. |
| I10 Contact and damage | `src/core/physics/contactResponse.js` handles native contact response. The physics:impact event reaches `src/systems/collisionConsequences.js`. `src/combat/damage.js` handles damage. Preserve the causal actor, contact normal and pre-solve speed for a released body hitting a third ship. Captured bolt hits for all listeners are a separate change (target, SIM-18). |
| I11 Rope | `src/combat/attachments.js` handles attachment requests. `applyAttachmentSprings` in `src/core/physics/attachmentSprings.js` applies tension before the solve. A slack line cannot push. A heavy anchor can turn the pilot's path. |
| I12 Release | `src/systems/masslineInputGrammar.js` treats Rope as a toggle. A press latches a free line or cuts an attached one. Holding F adds no action. Reel controls change length. The released body carries its momentum into the next contact. See the [Rope guide](../../../docs/systems/massline.md). |
| I13 Schedule | `src/sim/schedule.js` derives `PRODUCTION_UPDATE_ORDER` from update declarations. Initialization uses its own ranks. `ORDER_CONSTRAINT` pins same-tick handoffs such as flight before weapons and physics before combat. `src/core/authoritativeSimStep.js` dispatches with an optional recorder. |
| I14 Presented world | `src/render/snapshotFence.js` selects a sample. `src/render/presentedFrameRecord.js` supplies `readPresentedXZ` and `readPresentedLinePose`. Use the pictured occupant, including for sockets. Cut continuity when a life or world changes. |

### Fight pace and frame time

`paceAssistTarget` in `src/core/flightPacing.js` checks live ship-like neighbours of the
player. At least fourteen hostiles within 420 world units request 0.88×, until ten are left (`src/data/paceCrowd.js`), through the
runtime:pace-assist effect. Attack and release ease over **440 ms**. Telekinesis and pause
can override the request. Every step still represents 1/60 second of game time.
`test/frame-clock-traces.test.mjs` exercises the clock and `test/render-table-history.test.mjs`
covers the published history.

## 2. Rendering and readiness

| Rule | Current contract and source |
|---|---|
| I15 Graphics API | The page renders with WebGL2. `index.html` and the test hook in `scripts/test-kit/resolveThree.mjs` map Three.js to `vendor/three.module.js`. `vendor/three.core.js` reports r184. The npm dependency in `package.json` is 0.186.1. Check which resolver a test uses before attributing its result to the browser renderer. |
| I16 Draws | `src/render/instanceLayer/instanceLayer.js` uses InstancedMesh for one geometry and BatchedMesh with a surface texture for several. It also owns the rock pool. `src/render/rigidOpaqueBatch.js` still handles separate batches (target, DRAW-10). Preserve joint poses, material appearance, picking and pass order. |
| I17 Frame | `src/core/presentationRunner.js` drives presentation. `src/core/simLaneMain.js` sets poseFeed.displayTimeS from DisplayClock. `src/render/renderer.js` samples the fence, opens the world and pose records, solves the camera and seals the pose record. HUD and audio have their own scheduling. The common frame record (target, TIME-9), one deferred-work queue (target, TIME-17) and UI animation clock migration (target, TIME-19) are distinct. |
| I18 Readiness | `OPENING_ADMISSION_HANDLES` in `src/core/loadSession.js` tracks several waits. `src/render/pipelineReadiness.js` guards draws and `src/render/residencyManager.js` stages resources. Check the actual fit, pass, program, geometry and textures in the current context. See the reveal condition below. |
| I19 Materials and light | `src/render/sharedMaterialRoles.js` names surface roles and `src/render/materials/registry.js` owns shared finishes. `src/render/nocturne/bridge.js` sets `NOCTURNE_GPU_POINTS` to **2**. `DYNAMIC_LIGHT_POOL_SIZE` in `src/render/dynamicLightPool.js` uses that count. Requests compete for seats. A common material family registry (target, DRAW-12) and routing all effect lights through the pool (target, FX-11) remain separate. |
| I20 Post | `src/render/post/spaceRenderGraph.js` takes its bloom shaders and presentation constants from `src/render/post/postPresentation.js`. Preserve exposure, colour and transparency across passes. Read the active preset before comparing GPU cost. |
| I21 Effects | `src/render/vfx/gpuParticlePool.js` records spawns and ages particles in the shader. Other emitters remain in `src/render/vfx.js`. Moving decorative sparks and sprites (target, FX-12) must preserve the distinct silhouettes of the Rope, beams and warning marks. |

**Reveal condition.** The single link gate (target, LOAD-20) collects pending programs by
graphics context, limits issue groups and handles a failed shared program before reveal.
The load session's required set must resolve and a **clean hidden frame** must match the
admission generation, seat and device epoch, with **zero new links and zero first uploads**
(target, LOAD-16). One successful touch draw cannot show that the whole fitted scene is ready.
The [rendering guide](../../../docs/systems/rendering.md) covers the current upload and draw owners.

## 3. Screens, input, audio and saves

| Rule | Current contract and source |
|---|---|
| I22 Screens | `src/ui/screenManager.js` manages screens. `src/ui/kit/focusLadder.js` handles Tab traversal for participating menus. Screen and global key handlers still coexist. Physical input and focus move to one owner (target, TIME-22). |
| I23 HUD | `src/ui/hud.js` and `src/ui/swarmHudLayer.js` both present flight information. Keep the reticle and attached marks on the displayed pose. A common presenter scheduler (target, FX-14) and one projection and paint per mark (target, FX-18) address different work. |
| I24 Input | `flightKeyDownDescriptor` and `flightMouseDownDescriptor` in `src/core/inputCapture.js` capture device events. `src/core/inputRing.js` preserves barriers while folding continuous samples. `src/systems/input.js` applies keyboard, pointer, gamepad and touch descriptors. Pilot is the default steering scheme, Classic remains selectable. A/D and the arrow keys steer in Pilot. The cursor aims independently. `src/combat/aimAssist.js` distinguishes mouse locks, pad and touch assistance. |
| I25 Audio | `src/audio/audioSystem.js` creates Web Audio effects and music buses and runs its own animation callback. Audio on the shared frame pump (target, TIME-16), listener pose from the sealed view (target, FX-21) and per-session audio state (target, FX-22) are planned. |
| I26 Saves | `CURRENT_VERSION` in `src/data/saveVersion.js` is **32**. `src/save/sectionTable.js` declares capture order and `src/save/migrations.js` upgrades old data. `src/save/saveBlobStore.js` compares IndexedDB and legacy generations. Racing uses `src/save/store/racingProfile.js`. Adventure slot migration (target, SAVE-S2) and Swarm and profile migration (target, SAVE-S3) are separate. Preserve old saves and never change the live world during capture. |

**Input handoff.** A short press and release must survive a slow frame. Discard held
controls on a canceled context. Keep the indicated life with the press if the pointer
has stayed on that mark. A move before the next picture carries the new aim point.
`test/input-ring.test.mjs` exercises ordering and folding. The remaining targets cover
one gamepad poll (target, TIME-23), overlay keys (target, TIME-24), menu and station keys
(target, TIME-25), shared touch actions (target, TIME-26), ordered edges before frame-cap
skips (target, TIME-27) and displayed-frame pointer ownership (target, TIME-28).

## 4. Gameplay architecture

| Rule | Current contract and source |
|---|---|
| I27 Content | `src/render/contentManifest.js` describes render content. Simulation definitions such as `src/data/weapons.js` also exist. One ship definition will feed package and spawn (target, CONTENT-1). |
| I28 Encounters | `src/systems/waveMaterialization.js` turns a Swarm plan into actors. Place and encounter definitions shared with preparation are planned (target, CONTENT-3). |
| I29 AI | `src/systems/tacticalAI.js` coordinates pilots and `src/ai/core/brain.js` handles squad decisions. Preserve per-observer reactions when gathering ranges by wing (target, SIM-23). Arbitration of helm requests per life belongs to the pilot resolver (target, SIM-24). |
| I30 Weapons and powers | `src/systems/weapons.js` drives weapon fire. `src/systems/telekinesis.js` handles telekinesis. The shared ability and modifier pipeline on hit facts is planned (target, CONTENT-2). |
| I31 Run and boss | `src/systems/runSession.js` owns the run record and Adventure pilot progression. `src/systems/capitalBossEncounters.js` handles capital fights. Results in `src/systems/survivalResults.js` must refer to the run that ended. |
| I32 Camera and feel | `src/render/camera.js` follows position without rotating with the ship. `src/render/cameraDirector.js` handles framing. Camera sampling from the common frame record is planned (target, TIME-13). |
| I33 Text | `src/localization/sourceText.js` handles source text. `src/localization/gameLocalization.js` also supports keyed lookups. The worker can publish authored strings. Locale selection belongs to presentation. |
| I34 Switches | `test/no-new-off-switches.test.mjs` guards against new default-off features. `src/core/videoSettingsDefaults.js` defines player presets. Balanced caps at 60 fps with dynamic resolution off. The separate Integrated GPU preset enables it. |
| I35 Replay | `scripts/sf-sim.mjs` drives the quick 47a check. `scripts/engine/behaviour-lock.mjs` checks the recorded scenarios. An unchanged gameplay contract keeps its hashes. An unexpected difference needs its replay name and hash. |
| I36 Structure | `scripts/engine/check-arch.mjs` checks architecture limits. Follow the live owner through its callers and remove the displaced implementation when they move. |
| I37 Phone | The Phone preset in `src/core/videoSettingsDefaults.js` caps at 30 fps. Device presentation limits must preserve the same fixed step and reachable controls. |
| I38 Boot | `src/ui/bootEntry.js` starts the loading presentation. The player capability check in I5 runs in the game boot. Keep a failed launch distinct from a saved world that failed validation. |
| I39 Timing | `src/core/hitchRecorder.js` records session proof and hitch samples. `scripts/engine/read-proof.mjs` prints those readings. See the [laptop pass line](../../../plans/first-hour/PERFORMANCE-PLAN.md#target) for their scope. |
| I40 Coordinates | `src/core/coordinates.js` converts global XZ positions to frame-local coordinates for physics and rendering. A change of frame origin leaves the simulation's global positions intact. |
| I41 Places | `src/data/arenaFloorLaw.js` defines gravity for loose bodies in arenas with a floor. Ships stay on the play plane. In open space there is no floor gravity. |
| I42 Law | `src/systems/lawSecurity.js` handles jurisdiction and response. `src/ai/engagementAuthority.js` decides whether an actor may engage. A scanner classification alone cannot authorize a shot. |
| I43 Direction | `src/systems/survivalWave.js` tracks the actors admitted to a wave. `src/systems/encounterDirector.js` plans campaign encounters by sector and day. A lingering wreck cannot hold its wave open. |
| I44 Economy | `src/economy/marketModel.js` handles market calculations. `src/systems/economy.js` handles transactions and `src/systems/missions.js` handles mission state. A displayed quote must lead to the same charge on acceptance. |
| I45 Opening | `src/systems/onboarding.js` handles Adventure onboarding. `src/systems/survivalDraft.js` handles Swarm picks. Keep each door's first decisions reachable across devices. |
| I46 Selection | Gun aim in `src/combat/aimAssist.js` and a Rope press in `src/core/inputCapture.js` have different eligibility rules. Towing a rock does not make it a hostile gun target. |
| I47 Conditions | `src/combat/statuses.js` tracks combat statuses such as burning. A tick-based effect must follow gameplay time through pauses and reloads. |
| I48 Objectives and relations | `src/ui/chart/chartObjective.js` resolves chart objectives. `isHostileToPlayer` in `src/systems/scannerReadModel.js` excludes passive AI and team 2. `authorizeAIEngagement` applies separate firing rules. |
| I49 Use actions | `src/systems/interactionDescriptors.js` queries component eligibility. `src/core/dockRange.js` checks docking geometry and relative motion. Station access and input focus can still prevent docking. |
| I50 Progress | `src/data/pilotTree.js` defines pilot nodes. `src/systems/ships.js` computes fitted stats. `src/systems/survivalRecords.js` keeps local Swarm records separate from Adventure slots. |
| I51 Facts and feeds | `src/story/storyFacts.js` and `src/systems/deedRecord.js` hold distinct story and deed records. `src/systems/provenanceLedger.js` tracks chains of events. Reading a deed must never pay its reward again. |
| I52 Named hostiles | `src/systems/nemesis.js` owns rival state and uses `src/nemesis/model.js`. Damage and spawn admission stay with their respective systems. |
| I53 Maps | `src/ui/chart/chartScreen.js` hosts the chart, `src/ui/chart/chartCamera.js` eases framing and `src/ui/chart/chartLabels.js` places labels. A map action must keep the identity of the plotted destination. |
| I54 Motion and marks | `src/sim/killcamTape.js` records stepped poses for Swarm results. `src/systems/killReplay.js` also records the Adventure tape. Replay presentation must leave the live fight unchanged. |
| I55 Travel | `src/systems/world.js` handles world:requestJump and staged sector entry. The drive checks mass lock. Gate travel has its own conditions. Keep travel distinct from starting a new run. |
| I56 Registration | `src/runtime/authoritativeSystemManifest.js` resolves profiles over the schedule. `src/runtime/nodeSystemFactoryTable.js` supplies factories and `src/runtime/presentationRegistry.js` resolves presentation. `src/core/runReset.js` still orders reset hooks. |
| I57 Primitives | `src/core/rng.js` supplies seeded draws. `src/core/math.js` supplies shared math helpers. `src/render/worldFrame.js` exposes `frameClock` for presentation. Simulation decisions must stay independent of wall time and drawing. |

## 5. Interfaces to preserve

- **Input.** Keep successive presses in order. Fold motion only between barriers.
  An old hold cannot become a fresh press on return to flight.
- **Picture.** `RENDER_TABLE_VERSION` is 10 and `RENDER_TABLE_SLOTS` is eight.
  The reader exposes four ticks for interpolation. Each carries its own scheduled
  deadline, actual publication time and rate. A frozen keepalive produces no new pose.
- **Outcomes.** `src/core/simEventRing.js` and the durable messages carry ordered work.
  A beam or tether group that exceeds its table capacity publishes an overflow flag
  and zero members. Projectile overflow retains the prefix. Whole-group recovery
  is planned (target, LIFE-28).
- **Save.** Section order affects the checksum. Preserve the versioned migration path
  and the distinction between the Adventure save and profile data. A detached snapshot
  at one end-of-step boundary for every save is planned (target, LIFE-29).

## 7. The quality bar

Play the same fight with the same fit and population. The pilot must see a charging
ship in time to act, release a load in the intended direction and receive credit once.
After Continue, a live tow must still be attached to the right body. See
[playable flight](../../overhaul/10_ENGINE.md) for what to measure on screen.

## 8. What the player keeps

Preserve both doors, authored encounters, equipment, existing saves, device bindings,
the heavy-fight slowdown and the difference between an attached swing and free flight.
Changing a renderer, transport or storage owner must preserve these outcomes.

## 8b. Current owners where paths overlap

| Concern | What runs today | Planned boundary |
|---|---|---|
| Publication | Shared flight writes RTB2. Transfer can carry RTB2 too. The pose-only writer in `src/core/simPoseTable.js` is selected without a render-table writer. | Retire PSE1 and move its remaining readers (target, LIFE-8). |
| Draw submission | Crowd ranges, the rock pool and rigid opaque batches coexist. `src/render/opaqueStateSort.js` measures material and program switches in opaque lists. | Keep crowd bindings across frames (target, DRAW-8) and move the player hull onto the crowd path (target, DRAW-9). |
| Readiness | Load session, residency manager and draw guards all participate. | A single required-set promise (target, LOAD-16) and retirement of per-draw checks (target, LOAD-23). |
| Time | The worker publishes time. DisplayClock selects a moment. The renderer opens world and pose records. | Move hulls and combat onto the common record (target, TIME-10) and remove main's pacing ramp (target, TIME-11). |

## 9. Boundaries that matter on restart

- **Worker and run.** A worker restart during launch and an ordinary new game are
  different operations. A new seeded worker for each run (target, LIFE-43) replaces
  in-place reset. A candidate worker for restoration (target, LIFE-45) must let a
  failed F9 return to the same fight.
- **Picture and control.** Accept the matching incarnation at a frame boundary
  (target, LIFE-35). A sector change stays within the worker (target, LIFE-49).
  A late message cannot move a recycled life into the new world.
- **Persistence.** The [save standard](../../../plans/first-hour/foundation/SAVE-STANDARD.md)
  describes the destination. One-time import of legacy stores (target, SAVE-S4) and
  straight-run equivalence across real workers (target, LIFE-W10) cover different risks.
  Protect the last good campaign even when a write or load fails.
