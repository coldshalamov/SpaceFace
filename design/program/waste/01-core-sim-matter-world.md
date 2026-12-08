# Waste audit 03 — core / sim / matter / world / crowd-core

**Scope:** `src/core/**` (incl. `core/crowdCore`, `core/fields`, `core/flight`), `src/sim/**`,
`src/matter/**`, `src/world/**`, `engine/crowd-core/src/**` (Rust).
**Method:** read of the working tree this session, callers traced with `git grep`/Grep over
`src test scripts tools`, plus a one-pass identifier census for declaration-only exports and an
import census for whole modules. Read-first: root `AGENTS.md`,
`.devshots/perf-audit-2026-12-07.md`, `.devshots/waste-audit-2026-12-08.md`,
`plans/first-hour/jobs-v2.json`, and `plans/first-hour/catalog/built-but-off.md` (the off-switch
catalogue that already owns several items in this area).

No game code was edited. No boots, builds, long suites or tree-wide git commands were run.

---

## 0. Coverage ledger

`R` = read this session (whole file, or every hot section plus header/exports for files >1,500
lines); `S` = scanned (export census + key-pattern grep + update/step/save sections); `X` =
skipped with reason. 226 area files / 97,374 lines.

| Group | Files | Status |
|---|---|---|
| core root — state/lifecycle | `gameState.js`, `entity.js`, `entityQuery.js`, `coreSystem.js`, `registry.js`, `simulationRunner.js`, `authoritativeSimStep.js`, `loop.js`, `dirtyJournal.js`, `combatTable.js`, `renderTable.js`, `transformTable.js`, `stableEntityIdentity.js`, `pickupAcceptance.js`, `pickupCustody.js`, `pickupKind.js` | R |
| core root — clock/time | `clock.js`, `periodicClock.js`, `catchupPolicy.js`, `timeEffects.js`, `activityScheduler.js`, `frameTaskScheduler.js` | R |
| core root — hosts/transport | `presentationRunner.js`, `wholeSimBrowserWorker.js`, `simLaneMain.js`, `leanTransport.js`, `leanTurnPublish.js`, `simLaneCommands.js`, `simLaneSharedCommands.js`, `simLaneJournal.js`, `simEventRing.js`, `simGameplayFactChannel.js`, `simPoseTable.js`, `simTransport.js`, `inputCommandSnapshot.js`, `inputRing.js`, `inputRingLayout.js`, `mainToSimEventSurface.js`, `simSnapshot.js` | R (hot sections) / S |
| core root — physics | `physics.js`, `physicsAuthority.js`, `sg02DynamicBodyOwner.js`, `spatialHash.js`, `spatialQuery.js`, `collisionProxySweep.js`, `convexHullQuery.js`, `convexPlanarFan.js`, `planarProxyGeometry.js`, `articulatedColliderBounds.js`, `rapierBodyIO.js`, `rapierBatchIO.js`, `rapierCollisionWorld.js`, `rapierCompatRuntime.js`, `physicsBodyTable.js`, `surfaceContact.js`, `physicalResponse.js`, `physicalObstacleQuery.js`, `projectileFlight.js`, `combatTable.js` | R (hot sections) / S |
| core — orchestration | `anvilOrchardNative.js`, `anvilOrchardCollarQuery.js`, `ceresWorkfleet*.js` (3), `latchNine*.js` (4), `runtimeWitness.js`, `presentationJournal.js`, `presentationFreeze.js`, `presentationAdmission.js`, `sectorEnterDefer.js`, `newGameStartTransition.js`, `loadSession.js`, `runState.js`, `runReset.js`, `runSeal.js`, `runTransitionGuard.js`, `newGameBoot.js`, `newGamePlus.js`, `runShareCode.js`, `gameStartRecovery.js`, `startupJournal.js`, `machineryPresentation.js`, `craftProportions.js`, `shipAppearance.js`, `dockAccess.js`, `dockIntent.js`, `dockRange.js`, `focusLossHold.js`, `fittedModules.js`, `playerCompass.js`, `playerVisualRevision.js`, `receiptPresenter.js`, `orchardPoseReader.js`, `runtimeAssetUrl.js`, `singleFlightEntry.js`, `sableDemo.js`, `onboardingReadModel.js`, `frameLiveness.js` | S |
| core — perf/probes | `perfRuntime.js`, `perfCounters.js`, `hitchRecorder.js`, `hitchClassifier.js`, `hitchTelemetry.js`, `frameTruth.js`, `frameRateLog.js`, `simStepProfiler.js`, `errorBoundary.js`, `warnDedup.js`, `bootTimeline.js`, `bootWork.js`, `bootScheduler.js`, `bootShellPacing.js`, `bootSystemInit.js`, `graphicsProfileBootstrap.js`, `videoSettingsDefaults.js`, `defaultSettings.js`, `backgroundPost.js`, `pacedSlice.js`, `deepSpaceAddress.js`, `atlasIndex.js` | S |
| core — fields | `fieldKernel.js`, `fieldStepAccelerator.js`, `fieldReadModel.js`, `thermalFields.js`, `clusterDetonate.js` | R (accelerator/kernel hot sections) / S |
| core — flight | `propulsionKernel.js`, `propulsionCatalog.js`, `orbitAssist.js`, `pursuitSlotAssist.js`, `flightTelemetry.js`, `driveAuthority.js`, `flightPresentationReads.js`, `saucerControl.js`, `flightDynamics.js` | R (catalog/kernel hot) / S |
| core — math/rng | `rng.js`, `math.js`, `detMath.js`, `statistics.js`, `coordinates.js`, `numberFormat.js` | R / S |
| core — crowdCore | `loader.js`, `coreFreeFlight.js`, `coreTransformTable.js` | R / S |
| `src/sim/` | `killcamTape.js`, `trailerClipTape.js`, `theaterTape.js`, `forceTape.js`, `blackBoxTape.js`, `titleAttract.js`, `titleAttractTape.js`, `uiPublications.js`, `sector/embodiment.js`, `budgets.json` | S (tape/kernel hot paths) |
| `src/matter/` | `reactive/step.js`, `reactive/world.js`, `reactive/liveSession.js`, `reactive/adhesive.js`, `reactive/inventory.js`, `reactive/index.js`, `collectorKnot.js`, `aggregateMass.js`, `aggregateCapture.js`, `aggregateEligibility.js`, `aggregateLifetime.js`, `aggregateTrajectory.js` | R (step/world/mass/knot) / S |
| `src/world/` — big kernels | `activityRuntime.js`, `worldRecords.js`, `farActorTable.js`, `asteroidField.js`, `presentationSources.js`, `resourceBodyRecords.js`, `worldCatchup.js`, `livingWorldViews.js`, `activityClassification.js` | R (hot sections) |
| `src/world/` — feature/world | `arranger.js`, `explorationJournal.js`, `motionFossil.js`, `encounterCausality.js`, `dressingTable.js`, `embodimentRecipes.js`, `solidDressing.js`, `auxRowJournal.js`, `cutIntakeCourtesy.js`, `charonSalvageSupply.js`, `charonSupplyReadout.js`, `vestaWinnowRecovery.js`, `spillVultures.js`, `gratitudeParcel.js`, `playerHullEcho.js`, `racingCorridor.js`, `racingGridArrival.js`, `tallyThreeIdentity.js`, `tethysTallyResidency.js`, `tritonResearchArrival.js`, `veilRayNursery.js`, `veilRayHabitat.js`, `nereidFreightAnnex.js`, `lanternWardActors.js`, `lanternWardDressing.js`, `ceresNinthMouthBodies.js`, `anvilOrchardEncounter.js`, `anvilOrchardHarvestEncounter.js`, `anvilOrchardShiftEncounter.js`, `anvilOrchardForecast.js`, `anvilOrchardTowAssist.js`, `anvilOrchardWorkWeather.js`, `anvilSpillRecovery.js`, `farEncounterOutcomes.js` | S |
| `engine/crowd-core/src/` | `lib.rs`, `flight.rs` | R |
| `engine/crowd-core/src/tests.rs` | Rust unit tests | X — no production surface |

Scanning used the API/export surface plus every update/step/emit/save section; the factory-pattern
feature files in `src/world/` were checked for state writes, clocks and emitters only.

---

## 1. Ranked findings

Budget order: player-felt benefit × confidence ÷ (risk + migration). IDs `C1…` are new to this
pass; `Q` marks work already named in `jobs-v2.json` or `built-but-off.md` and therefore not
re-proposed as new.

### C1 — [Class 1/4] One corpse pays a full entity-list pointer sweep + per-bucket indexOf splices; the batch path already exists

`src/core/coreSystem.js:744-774` (`_removeEntityAtIndex`), called by `removeEntity` (`:487-502`)
and by `lifetimeSweep` when exactly one corpse exists (`:975`). The removal path:
1. `clearRecycledEntityPointers(state, id)` (`:106-135`) walks **all of `state.entityList`** to
   null `ownerId`/`combat.targetId`/`lockTarget` (plus player/nav/bridle fields);
2. `removeEntityIndex` (`:1549-1634`) runs one `indexOf`+`splice` per lane bucket the entity was
   in (`removeFromIndexArray`, `:1666-1674`), not one filter pass;
3. an explicit `removeEntity(id, {immediate:true})` first pays `state.entityList.indexOf(e)`
   (`:496-499`), then the same two passes.

**Proof:** the path is unconditional and type-blind — a projectile, fx or pickup death walks
every ship/station/rock in the list, though only `ownerId`/`combat.targetId`/`lockTarget`,
player/nav/bridle can reference it. `_removeEntitiesAtIndices` (`:779-825`) is the same work done
once per bucket with `removeCorpsesFromIndexArray` (filter, no splice), i.e. the better existing
implementation, and it is only used when >1 corpse exists in the tick. The code comment at `:776`
states the batch path exists because per-corpse "re-scanning every bucket" is expensive.

**Scale:** ~O(N) pointer walk + 4-6 O(lane) scans per single death, N = entityList (hundreds in a
fight, thousands in a field); every single-shot/expiry tick. `removeEntitiesAtIndices` callers
already batch wave bursts (`systems/world.js:3086`, `asteroidField.js:1017`).

**Convergence:** route the single-corpse case through `_removeEntitiesAtIndices([i], …)` too
(same order, one filter pass), and gate `clearRecycledEntityPointers` by a flag the remover passes
or by a registered "can be referenced" predicate (ships/drones/stations/wrecks/payloads) so
projectile/fx deaths skip the list walk. A deferred one-pass clear at end of sweep is the fallback
if per-type gating is judged risky.

**Risk:** medium — id recycling must stay safe. The batch helper is already trusted for that.
**Guard:** a test that kills a projectile while a ship targets its owner id, asserts the ship's
`ownerId`/`targetId` clear, reuses the id, and asserts no stale pointer; plus the batch/single
equivalence test (same final `entityList`/index).

### C2 — [Class 4] The recycled-id clear list is hand-enumerated; AI law target ids are never cleared

`clearRecycledEntityPointers` (`coreSystem.js:106-135`) clears exactly:
`player.targetId`, `miningTargetId`, `flybyFocus.targetId`, `nav.waypoint/autopilot
.targetEntityId`, `masslineBridle.source/targetId`, every `other.ownerId`,
`data.combat.targetId/lockTarget`. Entity ids that live elsewhere in the same state are not
cleared, e.g. `data.ai.securityTargetId` (`systems/aiPorts.js:1064,1719-1721`,
`systems/lawSecurity.js:2312`, `systems/lineHeads.js:349`,
`systems/encounterDirector.js:3484`), `data.ai.predationTargetId/retaliationTargetId`
(`render/vfx/npcJobSignatureMethods.js:579`), `data.towTargetId`
(`systems/npcJobsRuntime.js:3013,3358`).

**Proof:** the clear function is the only core recycle hook; those fields are entity-id fields
read later as `entities.get(id)`, and none is in its list. The existing better pattern is already
in the tree: generation-stamped refs (`data.attackSource = {id, life, team}`,
`core/entity.js:228-238`, compared by `occupantGenerationOf`, and `memberRef/refMatches` in
`matter/aggregateMass.js:316-328`).

**Scale:** any id recycling while an AI/law/tow field still holds the old id; the stale id then
names the *new* occupant, which is exactly the "recycled id proves the wrong body" class the
`occupantGeneration` token was added for (`entity.js:210-219`).

**Convergence:** move AI/law/tow target refs onto the `{id, life}` shape (the `attackSource` /
`memberRef` pattern) and check the generation at read; or add one registered clear hook per owner
(`registerRecycledIdClearer(fn)`) and migrate the hand list into it. Do not add more fields to the
hard-coded list.

**Risk:** medium; no behaviour change when the ids are fresh, which is almost always.
**Guard:** a recycle test per pointer family (law target, tow target) that kills and respawns the
target, then asserts the holder drops or re-resolves it.

### C3 — [Class 1] `stampNearWorkBudget` can walk the whole shipLike lane every tick

`src/core/activityScheduler.js:205-245`, called per fixed tick from `coreSystem.js:728`. The loop
scans from a rotating start and stops only when `granted >= limit` **and** the bench-only Set
insert is off. Always-awake entries (`_nearWorkAlwaysAwake === true`: player, combatants, activity
slot holders) `continue` without consuming a seat, so when fewer than 16 non-awake S1-near ships
exist — the normal fight state, where hostiles and the player are always awake — the loop visits
every `index.shipLike` entry each tick to discover there are no recipients.

**Proof:** line 228-231: `if (awake === true) { … continue; }`; the only early break is at line
237 and requires `granted >= limit`; `NEAR_WORK_TOKEN_BUDGET` is 16. The loop has no count-based
early-out and no use of the classifier's S1 count.

**Scale:** O(shipLike) per tick = 60×N/s; N is tens in Swarm, hundreds with traffic in Adventure.
It is a lane walk, not the fat `entityList` walk of audit-1 S1, so it was not covered there.

**Convergence:** track a non-always-awake near-candidate count on the runtime (maintained on
spawn/attach/classification change) or stop after `limit + awakeSeen` and break when the remaining
slots cannot be filled; at minimum early-out when the classify counts report `s1 === 0` (and in
Survival when all shipLike are always-awake). Keep the rotating start and Set identities exact.

**Risk:** low if the break condition only fires where the remaining scan provably cannot grant a
seat. **Guard:** `test/pq-204-advanced-perf.test.mjs` already pins the Set membership; extend it
with a bench counter asserting the loop visits ≤ `limit + alwaysAwake` entries on a
combatant-heavy fixture.

### C4 — [Class 2] 35+ declaration-only exports in this area (extends W6; some already named)

One-pass census over `src/test/scripts/tools` identifiers; `declaration-only` = the name occurs
exactly once, on its own `export`. 51 hits in area; 4 (`math.js` invLerp/easeInOutQuad/distSq2/
randInt), `timeEffects.readTimeEffectScale`, 3 `inputRingLayout` constants, 3 `flightDynamics`
integrators and the 2 `activityScheduler` bench hooks are already named by W6/W7/W8/W18. New
instances:

| File:line | Symbol |
|---|---|
| `core/entity.js:10` | `EntityTypes` (type list; every caller has its own literals) |
| `core/coordinates.js:9` | `COORDINATE_CONSTANTS` |
| `core/registry.js:330` | `updateMainLaneHudSystems` (main-lane HUD host that no host calls) |
| `core/catchupPolicy.js:26,404` | `CATCHUP_SKIP_CAPABILITIES`, `isLegacyCatchupPresentationCapability` — the comment says "kept for callers", there are none |
| `core/presentationFreeze.js:85` | `isHiddenKeepaliveSystem` |
| `core/physicsAuthority.js:504` | `wantsPhysicsTelemetry` |
| `core/rapierBodyIO.js:48` | `setBodyNextKinematicRotation` |
| `core/sg02DynamicBodyOwner.js:94,358` | `isNativeSolidContact`, `PLAYER_CONTACT_RESPONSE_FRACTION` |
| `core/fieldStepAccelerator.js:83,101` | `isCollectorFittedFast`, `anyShipCouldHaveOrbitFast` |
| `core/flight/flightTelemetry.js` | `FlightTelemetryBuffer` |
| `core/crowdCore/loader.js:12` | `FAMILY_BULLET` |
| `core/atlasIndex.js:39` | `ATLAS_EDGE_KINDS` |
| `core/fields/clusterDetonate.js:9` | `CLUSTER_SECONDARY_KINDS` |
| `core/bootTimeline.js:71,75,79` | `bootMarkAt`, `bootTimelineTable`, `bootTimelineLine` |
| `core/manifestRegistry.js:81` | `manifestRegistryFrozen` |
| `core/simStepProfiler.js:397,401` | `setSimStepProfilerEnabled`, `isSimStepProfilerEnabled` (probe scripts use the instance methods) |
| `core/newGameBoot.js:112` | `drift47aOpeningTowardMark` |
| `core/anvilOrchardNative.js` | `resolveOrchardRestoreBody`, `resetOrchardOwnerWorld`, `orchardReadyTransferEntryCurrent` |
| `core/activityScheduler.js:178` | `invalidateNearWorkAlwaysAwake` |
| `matter/collectorKnot.js:71` | `KNOT_LAUNCH_TUNING` |
| `matter/reactive/liveSession.js:209` | `listConfigurationIds` (file is a catalogued demo module) |
| `sim/theaterTape.js` | `THEATER_FRAME_RATE`, `THEATER_WIDTH`, `THEATER_HEIGHT` |
| `world/asteroidField.js:1227` | `makeReservedAsteroidEntity` |
| `world/livingWorldViews.js:11,358` | `isDressingEntity`, `findFarActor` |
| `world/worldRecords.js:1246` | `getWorldRecordRetentionReport` |

**Proof:** the census is declaration-only, not "no textual mention"; every symbol above is absent
from every other `src`, `test`, `scripts` and `tools` file. No dynamic string reference was found
for the top rows; the census would miss `globalThis[name]` indirection, and none is used by these
modules.

**Scale:** constant context and review cost; no runtime cost. `EntityTypes`/`ATLAS_EDGE_KINDS` are
the "second list of the same thing" case (type strings are written literally everywhere).
**Removal:** delete the declaration and any now-private helper; for `EntityTypes`, either export a
frozen `Set` and migrate the literal lists or delete it. `THEATER_*` are schema leftovers in live
tape code — keep only the fields the tape actually writes.
**Risk:** none for code; `anvilOrchardNative` helpers may be wanted for the Ceres restoration
job, so confirm with that file's owner before deleting (they are provably uncalled today).
**Guard:** add the census as `scripts/check-dead-exports.mjs` with a baseline that only shrinks
(also the guard W6 asks for).

### C5 — [Class 1, extends S3] A `JSON.stringify` per worker turn just to detect a time-effects change; the snapshot already has a revision

`src/core/leanTurnPublish.js:226-233` builds
`` `${lifecycleGeneration}|${JSON.stringify(reply.timeEffectsSnapshot)}` `` for a change key.
`simLaneMain.js:2001` (and `:3194`, `:3930`) put `readLocalTimeEffectsSnapshot(state)` on every
reply; `timeEffects.js:145` already freezes each snapshot with `generation` and a monotonically
increasing `revision`, and `publishLocal` bumps it only on change (`:192-197`). So the string is
60 JSON encodes/s on the sim worker for a key that is two integers.

**Proof:** `snapshot` shape at `timeEffects.js:145` (`{generation, revision, requests}`); every
reply carries it; `buildLeanDurable` is called per worker turn from the turn builder at
`wholeSimBrowserWorker.js:360-369`.
**Scale:** small object, but 60 encodes/s on the authoritative worker and a needless string per
turn (`lean.enabled` only; legacy path unaffected). It is exactly audit-1 S3's anti-pattern with
a version stamp available.
**Convergence:** key on `${snapshot.generation}|${snapshot.revision}` (plus lifecycleGeneration);
no stringify.
**Risk:** none; revision is bumped on every content change.
**Guard:** a unit test that changes a request and asserts the durable message is emitted, and an
unchanged tick asserts it is not.

### C6 — [Class 2/4, extends W13] Zero-consumer receipts in `matter/` and `world/`

Producers only; no `src` listener, and (except as noted) no test listener:

| Event | Emit sites | Consumers |
|---|---|---|
| `collector:snagged` | `matter/collectorKnot.js:154` | none (test asserts only) |
| `collector:absorbed` | `collectorKnot.js:174` | none (test asserts only) |
| `collector:freed` | `collectorKnot.js:114` | none (test asserts only) |
| `collector:lost` | `collectorKnot.js:123` | none |
| `world:criticalSpawnDeferred` | `systems/world.js:2756,5632` | none (3 tests assert emission; INFERENCE MACH-06 claims witness counters that do not exist) |
| `world:spawnLimited` | `systems/world.js:5385` | none |

`docs/EVENT_ROUTING.md` lists all of them with "—" consumers, which confirms the static result.
**Proof:** `git grep` for each name returns the emit sites and tests/docs only; no wildcard bus
listener exists (`eventBus.js` dispatch is name-keyed), and none is in
`mainToSimEventSurface`.
**Scale:** event-driven and cheap, but the contract is false: tests pass while the player sees
nothing. The collector already emits a separate `audio:cue`, so the receipt is not carrying the
sound either.
**Convergence:** either wire one real consumer (the collector readout/HUD; the runtime witness for
the two world events) or delete the emit and rewrite the test to assert the effect
(`knot.mass`, the shelf/retry state, the survivor). Prefer the effect assertion — it is the
thing that can regress.
**Risk:** low. **Guard:** the rewritten tests assert state, not the event name.

### C7 — [Class 2, extends W2] Two write-only quiet-latch fields

- `world.farActorsRuntime.quietLatched` — written `world/farActorTable.js:124-128`, no reader in
  `src`, `test`, `scripts` or `tools`.
- `world.opticFieldRuntime.quietLatched` — written `world/asteroidField.js:1105-1109`, no reader
  anywhere (the only occurrence of `opticFieldRuntime` in the repo is the writer).

**Proof:** identifier census returns one occurrence each; every other `state.*Runtime.quietLatched`
(tactical AI, fields, weapons, combat) has a reader, so this is not a generic probe dump.
**Scale:** one object allocation on first latch plus a boolean write on latch changes (per tick
only at transitions); the real cost is that `state` claims a debuggable latch that nobody can
observe.
**Convergence:** delete `publishFarQuiet`/`publishOpticQuiet` and their call sites, or point them
at the existing diagnostics surface (the `runtimeWitness`/`diagnostics` record) if a probe needs
them. Do not leave write-only state.
**Risk:** none. **Guard:** a `state.*Runtime` field can only be added with a named reader in the
same change; grep ratchet on `quietLatched` writers vs readers is overkill — code review plus the
census is enough.

### C8 — [Class 3/5] One day is six constants, and the queued job misses callers in this area

`META.day-clock-01` (open) lists 16 files, but the 600-second day is re-derived in at least:
`core/coreSystem.js:93` (`DAY_SECONDS`), `world/tritonResearchArrival.js:43` (`/600`),
`systems/crew.js:43,486,703`, `systems/encounterDirector.js:218,919,…`,
`systems/livingPoiBehaviors.js:20,213,…`, `systems/claims.js:124,1156`,
`systems/custodyConsequences.js:574`, `systems/coldburnRey.js:29`,
`systems/aftermathWrecks.js:75`, `systems/barkDirector.js:4105,4123`,
`characters/rubricRules.js:15` (`SIM_DAY_S`), `data/mail.js` (`MAIL_DAY_S`),
`data/worldCalendar.js` (`CAL_DAY_S`), and outside this area
`save/saveSystem.js:7930`, `economy/economy.js:189`, `systems/livedWorldDirector.js:233`,
`ui/wreckEcologyMarkers.js`, `ui/dockArrival.js`, `ui/worldNewsBeats.js`, `ui/marketNews.js`,
`ui/station/barContacts.js`, `ui/targetPanel.js`, `render/renderer.js:6121-6124`.

**Proof:** the queued job's `files[]` does not include `tritonResearchArrival`, `claims`,
`livingPoiBehaviors`, `custodyConsequences`, `coldburnRey`, `barkDirector`, `livedWorldDirector`
or `save/economy`; a builder following the brief literally leaves them behind. The tree already
has `data/worldCalendar.js:CAL_DAY_S` as the calendar authority.
**Scale:** ~20 copies; drift here shifts day buckets, mail ages, wreck ecology and UI news by
different amounts.
**Convergence:** export one `SIM_DAY_S` (re-export `CAL_DAY_S` from the calendar module) and
mechanically replace every `/600` day-math site; add the missing files to `meta.day-clock-01`
before anyone builds it. Do not merge unrelated 600s (`drill.js:93` is a recovery rate, not a
day).
**Risk:** low; arithmetic is identical. **Guard:** grep ratchet for `/ *600\b` in day contexts;
`check:sim` exact.

### C9 — [Class 1] The production input-command history allocates two containers per fixed tick

`src/core/inputCommandSnapshot.js:342-372`: each `record()` does
`slot.keys = Object.create(null)` (`:354`) and `slot.events = meta.events ? … : []` (`:360-362`).
The production sim lane calls it every tick with only `{sequence}`
(`runtime/laneSimulationService.js:3264`), so both branches allocate a fresh object/array per
tick even though the slot objects are retained for 30 s. That is ~120 retained-container
allocations/s per lane and the old containers become garbage on overwrite.

**Proof:** the call site passes no `keys`/`events`; the `else []` and `Object.create(null)` are
unconditional per record. The slot already exists (`slots` array of retained objects), so
`slot.keys` can be emptied in place and `slot.events` cleared when absent.
**Scale:** 60 Hz × 2 allocations per lane; small individually, pure nursery churn.
**Convergence:** keep one `keys` object per slot (`for (const k in slot.keys) delete slot.keys[k]`)
and `slot.events.length = 0` when there is no new list. Same shape, no allocation.
**Risk:** none; the queue/history contract is by value, and the retained slots are not shared.
**Guard:** a unit test that records 120 ticks and asserts the slot object identities are stable
(`newest().keys === previous.keys` policy), plus `toTape()` equality.

### C10 — [Class 5] `floorGravity` is ON in code while its comment and catalogue say DEFAULT OFF; the switch and zero-g arm still ship

`src/core/simCoreFlags.js:147-155`: the comment says "until then DEFAULT OFF and the Foundry runs
zero-g", the object sets `floorGravity: true`, and `built-but-off.md` row 16 says "Set
`floorGravity: true`, then delete the flag and the zero-g arm". The flag has now been flipped but
the deletion did not happen, so every floor-law read still branches and the comment actively lies
about shipped behaviour. The same file's `simCoreFlags` doc block (`:11-14`) still describes the
switchboard as a measurement layer only.

**Proof:** code value vs comment vs catalogue on the same 8 lines; `physics.js:4232-4246` and the
sg02 floor-law guards still contain the `simCoreFlag('floorGravity')` branch.
**Scale:** one branch per floor query; the real cost is context drift and a future agent reading
the comment and "restoring" zero-g.
**Convergence:** delete the key and both arms now (the feature is ON, the catalogue says the
replays move and are re-recorded in the same change as the flag flip; if that re-record has not
landed, that is the blocking step — name it in the job). Update the comment with the new truth.
**Risk:** medium only if the replay re-record is not already done; check
`design/program/engine/replays` before deleting. **Guard:** `test/no-new-off-switches.test.mjs`
already fails new off switches; add the floor replay row to the same batch.

### C11 — [Class 2] A diagnostics counter that is never incremented

`src/core/simulationRunner.js:227` declares `let completedFullRebuildsCoalesced = 0` and `:839`
returns it in `getDiagnostics()`. Nothing increments it in this file; the twin in
`simLaneMain.js:2755` does. Every main-lane consumer therefore reads a permanent 0, and a probe
(`scripts/probe-crucible-stress.mjs:203`) prints it as if it were a measurement.

**Proof:** identifier occurrences in the file are declaration + read only; the simLaneMain twin
has the `+= completedFullCount(record)` write.
**Scale:** none runtime; one false diagnostic that hides a real coalescing count on the main lane.
**Convergence:** increment it in the coalescing branch (`publishCompletedTick` overflow path) or
delete the field and the probe column. The main lane is scheduled for deletion
(`engine.ml1-main-lane-delete`), so deleting is acceptable if that lands first.
**Risk:** none. **Guard:** a diagnostics test that forces the ring to overflow and asserts the
counter moves (or is absent).

### C12 — [Class 3] Two clone helpers and two grid/row-table implementations in `world/` save paths

`worldRecords.js:298-302` `clonePlain` (JSON round-trip) and `farActorTable.js:167-173`
`cloneTree` (recursive) are two clone authorities used by save serialization
(`serializeRecordsBag:722`, `serializeFarActorTable:221`). `farActorTable.js:277-311` and
`asteroidField.js:120-153` are two `cellKey`/`gridAdd`/`gridRemove`/`rebuildGrid` copies (different
cell sizes, same shape), and `dressingTable.js:53+`/`worldRecords.js` repeat the
ensure/insert/remove/version/census shell without the grid.

**Proof:** exact-function comparison of the grid four; both clone helpers are declared in this
area and used on every save. `json` clone family is already W20's 239-site problem — this is the
save-side instance.
**Scale:** save/load only; two implementations drift on cycles, `undefined`, `Map`/`Set` (cloneTree
walks `for…in`, clonePlain drops them). The grids are ~40 lines each; the row-table shells are
~200-400 lines.
**Convergence:** use `core/plain.js` when `F-PRIMITIVES` creates it for both clones (or point
`cloneTree` at `structuredClone` semantics if allowed), and extract the grid four from
`asteroidField` into one `world/rowGrid.js` used by far actors (and any future table). Keep each
row schema local. The same one-read authority applies to `presentationSources.js:190-212`, where
`presentationCollectRadius` and `presentationGlassCorner` repeat the camera/fov/tilt/aspect chain.
**Risk:** low for the grid; medium for clone semantics (a `Map`/`Set` in a record would change
from dropped to cloned — that is the correct direction but needs a save parity test).
**Guard:** a save/restore round-trip fixture per table; a grid equivalence test comparing query
results old/new over random cells.

### C13 — [Class 6] A test-only staging function ships in a production core module

`src/core/loadSession.js:367-384` `stageLoadSession` is documented "Production code never calls
this", but it is exported from the live module and imported by ~60 test files (grep). It mutates
the caller's literal and writes into the live session.

**Proof:** comment at `:361-366`; every caller found is under `test/` (plus one design note).
**Scale:** no runtime cost (never called on the route); the cost is a test seam and a
mutation-shaped API a future caller can misuse.
**Convergence:** move it to `src/testing/loadSessionStage.js` (the `engine.testing-shipped-imports`
direction) and move the test imports, or gate it behind `__SPACEFACE_DEV__`.
**Risk:** low. **Guard:** `check-src-imports` (no `test/` import from `src`).

### C14 — [Class 5] Context sinks in this area

Files >1,500 lines (lines): `core/sg02DynamicBodyOwner.js` 7,327 · `core/physics.js` 4,247 ·
`core/simLaneMain.js` 4,195 · `world/activityRuntime.js` 3,487 · `core/wholeSimBrowserWorker.js`
2,496 · `core/coreSystem.js` 2,232 · `core/presentationRunner.js` 2,088 ·
`core/anvilOrchardNative.js` 1,884 · `core/flight/propulsionKernel.js` 1,758 ·
`core/fields/fieldStepAccelerator.js` 1,573 · `core/detMath.js` 1,531 (dead, catalogue #24) ·
`world/worldRecords.js` 1,524 · `core/perfRuntime.js` 1,380 · `world/farActorTable.js` 1,288 ·
`engine/crowd-core/src/lib.rs` 1,247 · `world/asteroidField.js` 1,232 · `core/eventBus.js` 1,139 ·
`core/runtimeWitness.js` 1,109 · `core/physicsAuthority.js` 1,084 · `core/spatialHash.js` 1,079 ·
`world/presentationSources.js` 1,040.

Functions >200 lines read this session: `sg02._stepFixed` (2014-2282, ~268),
`activityRuntime.classifyWorld` (2247-2576, ~330), `physics.sweepProjectiles` (2093-2297, ~205).
`coreSystem.prepareStagedPublication` is ~98 and is the only staged-spawn copy (keep it).

**Proof:** `wc -l` census + function ranges read; the named seams already exist inside each
function, and `classifyWorld`/`_stepFixed`/`sweepProjectiles` each have named phase comments.
**Convergence:** split along those existing seams into module-local functions (no behaviour
change; jobs `gameplay.flight-stages`, `gameplay.rope-solver`, `engine.phys-batched-pass`,
`engine.sim-host-split` already claim parts). One phase per job; no big-bang split.
**Risk:** low per move, high per big-bang. **Guard:** the file's own focused tests plus
`check:sim` exact after each move; `check:arch` large-file ratchet only shrinks.

---

## 2. Already queued in this area (do not re-propose; verify the brief's file list)

- **Q1 — Track A double pose publish.** `wholeSimBrowserWorker.js:219-223` calls `writePoseTable`
  and `writeRenderTable` every fixed step; the renderer reads only one feed and converts the
  other back into legacy poses (`simLaneMain.js:1196-1410`). `renderTable.js:39-40` still exports
  `TRANSPORT_LEAN_DEFAULT = true` with a comment saying lean is off until a cutover. Owned by
  `F1-WIRE-4A`, `engine.wire4b-*`, `built-but-off.md` row 1. This is the largest per-step waste in
  the area (~6,900 lines of second path in the catalogue).
- **Q2 — Crowd-core free flight (B3) flies nothing.** `coreFreeFlight.js` + `physics.js`
  `_coreFlight*` + `cc_free_*`; the admission check rejects every body Rapier accepts
  (`built-but-off.md` row 23; 8 reds at HEAD). `engine.phys-delete-custom-backend` deletes
  `SF_PHYS_CORE` and the JS twin. ~830 lines + kernel.
- **Q3 — Dead sim modules.** `core/detMath.js` (1,531, only bench/codemod/test importers),
  `matter/reactive/liveSession.js` + demo scenes, `core/simSnapshot.js` ring, `sim/titleAttract*`
  + its 292 KB JSON, `core/simTransport.js` (F1), `core/inputRing.js` (mid-build, do NOT delete).
  `built-but-off.md` row 24; catalogue row `mine-engine-audits.w3-det-math-land-or-delete`.
- **Q4 — Entity query half-ported.** `entityIndex` lanes + `queryTagged` exist and are good; the
  remaining hand walks are queued in `engine.tagged-census` (the `entityListOf` x4 family),
  `engine.bodies-hot-readers`, `engine.grid-delete-spatialhash`.
- **Q5 — Main-lane sim runner kept beside the worker.** `simulationRunner.js` and
  `simLaneMain.js:2690-2761` carry duplicate completed-tick record logic (`completedRecordCount`,
  `completedFullCount`, `mergeCompletedTickValues`, preallocated ring vs per-record objects);
  `engine.ml1-main-lane-delete` removes the main branch, so do not converge them separately.
- **Q6 — Survival gate.** The one authority now exists in `core/runState.js:355-374`
  (`isLiveSurvivalRun`, `liveSurvivalRun`, with its own per-tick memo); the eight duplicate
  validators named in W5 are the remaining migration — purely mechanical, priority per W5.
- **Q7 — Faction dormant walks / lamplighter.** Not in this folder except `core/entityQuery`
  consumers; owned by `engine.tagged-census` and `F-FACTIONS-DORMANCY`.
- **Q8 — `cc_step` unwired.** `loader.js:116` exposes it, no `src` caller; the grid/hits/deaths
  half of `lib.rs` (~450 lines) runs only in tests. `engine.kernel-step-api` plans to wire it;
  if that row is not built, delete that half rather than keep a second unused simulator.

---

## 3. Convergence shortlist for this area

1. **One recycled-id contract** — generation-stamped refs (`attackSource`/`memberRef` pattern) or
   registered clearers, replacing the hand list in `clearRecycledEntityPointers`; then gate the
   pointer sweep by "can be referenced". (C1/C2)
2. **One near-work budget scan** — count-based early-out in `stampNearWorkBudget`; keep the
   rotating Set contract. (C3)
3. **One dead-export ratchet** — area census baseline 51 → 0 (C4), plus the W6 script.
4. **One day constant** — `CAL_DAY_S` re-exported as `SIM_DAY_S`; complete the
   `meta.day-clock-01` file list. (C8)
5. **One time-effects key** — `generation|revision` instead of JSON. (C5)
6. **One event contract** — either a consumer or effect assertions for `collector:*`,
   `world:criticalSpawnDeferred`, `world:spawnLimited`. (C6)
7. **One row grid** — extract the four grid functions from `asteroidField` for far actors; keep
   row schemas local. (C12)
8. **One clone helper** — route both save clones at `core/plain.js` when F-PRIMITIVES lands. (C12)

---

## 4. Suspicions (unproven)

1. **C1 scale.** I did not profile how often a tick has exactly one corpse. In a steady
   single-shot fight it is common; in wave bursts the batch path takes over. The fix is still
   correct, but the win may be tens of microseconds, not a frame.
2. **C2 player impact.** Law reconcile (`lawSecurity.js:2469-2471,2847-2919`) clears
   `securityTargetId` on incident changes; a recycled attacker id may be caught there before it
   is read. The contract hole is real; a player-visible chase of the wrong ship is unproven.
3. **C3 counts.** I did not measure `shipLike.length` or the always-awake share in a real round;
   the loop cost is only large if the Adventure traffic roster is. The `tier1` counter can prove
   it in one bench run.
4. **C6 external readers.** A capture tool may listen to the bus generically and print every
   event name (`window.SF.state` style dumps). No such listener exists in `test/scripts/tools`;
   `docs/EVENT_ROUTING.md` agrees they are unconsumed.
5. **C7 probe reads.** `world.farActorsRuntime` could be read by a serialized state dump that
   greps by name; none found. Low stakes.
6. **Q8 wiring intent.** The decision memo says `cc_step` has no `src` caller, and the
   `engine.kernel-step-api` row exists, so this may be mid-build rather than dead. Confirm the
   row's status before deleting anything in `lib.rs`.
7. **`stageLoadSession` (C13) may be intentionally production-accessible** because `loadSession`
   is imported by render and the test seam writes the same session the route uses. Moving it is
   still correct hygiene, but it is not a bug.

---

## 5. Clean bills for this area

- **Determinism:** no `Math.random`, `Date.now` or `performance.now` on a sim state path in
  `core/sim/matter/world` beyond the sanctioned `perfRuntime.perfNow` instrumentation and the
  already-reported wall-clock helper copies (W14). `worldCatchup.js` and `reactive/world.js` are
  pure and use `state.simTime` only.
- **Save shape:** `worldRecords.js`/`resourceBodyRecords.js`/`farActorTable.js`/`reactive/world.js`
  each have one schema id + version, bounded row caps, normalize-on-restore and explicit
  migration/heal paths (Morrow shells, hull-echo twins). No second save format in this area.
- **Entity index:** lane upkeep, staged spawn publication and the batch removal path are
  internally consistent and well commented; the `byType`/`byTag` query API is the right authority
  (the remaining hand walks are Q4, outside the index).
- **Physics owner:** the per-body batch read/write, sleep gate, contact receipts and structural
  give paths are allocation-conscious and deterministic; nothing new found beyond audit-1 K/P
  items.
- **Reactive matter:** the step's remaining waste is exactly audit-1 S4/P1/P7; no new hot-path
  duplication found in `world.js`/`step.js` beyond those.
