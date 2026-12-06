# BUILD BRIEF: render-frame.load-session — One `LoadSession` replaces the 45-field reset

Lane RENDER | stage 2 | first hour | P1 | ~5–6 h (plan 3.5 h) | movesSim: no | dependsOn: `startup-ceilings-delete`, `program-trace-freeze` | I18, R27 | Liveness; Starvation

## QUESTIONS FOR THE LEAD (defaults apply; none block)

Q1. **8 cross-layer `state.render.*` keys (`movesSim: no`):** Eight per-load keys (§2.3) are read/written in `src/{systems,core,runtime}/` or `src/main.js` (I55 bans `core`/`systems`→`render`; Wave 7 owns `main.js`/`world.js`; `admissionRunGeneration` is a cross-session counter, captured not reset). **Default:** `LoadSession` is sole storage for all 70 fields; `src/{render,ui}/` uses `getLoadSession(state)`. ONLY those 8 keys get `Object.defineProperty` forwarding views on `state.render` via `bindLoadSessionBridge` (0 dup state, atomic swap reset); all 47 render-internal fields (§2.1–2.2) delete outright. Wave 7/F-TRAVEL drop the 8 bridge lines.
Q2. **Keep-GPU recook (F9 / Swarm Again):** Same-sector `recook` keeps the cooked picture receipt (avoids ~37-program recompile). **Default:** `replaceLoadSession` always aborts/drops `prev` whole; `keepGpu:true` passes `carryPictureFrom:prev` copying ONLY `picture` onto the fresh session.
Q3. **Excluded resets:** `_activityFrame`/`_activityFrameTick`/`activityFrame` is a per-frame cache (keep on `render`, 1-line `invalidateActivityFrame(this)` on swap). The 4 prewarm records (Wave 6 `jump-sector-load`) and 5 menu/Swarm warms in `run:ended` (Wave 10 `swarm-load`) stay out; expose `onAbort` + `sectorLoad` tokens for them.

## 1. What the player gets

Identical behaviour. Every launch, restore, retry or arrival runs in one disposable `LoadSession` (one cancellation token, one stall watch), dropped whole on mode change/teardown — no leaked flags/promises/gates, and the container for `swarm-load`, `adventure-opening-load`, `residency-plan-core`, `program-cache`, `precompile-stubs-delete` and `jump-sector-load`.

## 2. Today on HEAD (`196d6ec399b` + live `startup-ceilings-delete` Step 5; `renderer.js` by symbol)

**In flight (`startup-ceilings-delete`):** HEAD has `6739942fcd3` (`createLoadStallWatch`, `LOAD_STALL_MS=90000`), `9b092b469c5` (hard gates fail loud), `6091d07b764` (no 20 s cap), `a85e9a1eed9` (`createVeilReadiness`). Dirty Step 5 deletes `startupPacing.js`, `OPENING_PICTURE_HOLD_FAILSAFE_MS`, `_opening{Picture,Admission,Missing}HoldSinceMs`, `_openingMissingHoldFailOpen`. **Start after Step 5 commits.**
**Hand resets in `renderer.js`** (plan `24252-24440`, `22718-22729`, `23609-23612`): `onBus('mode:changed')` (`mode==='loading'`, `queueMicrotask`-deferred for `simLaneMain.replayLaneEvent`) zeroes 49 fields across `recook`/`!recook` + `clearFirstPlayablePaintSchedule`/`releaseOpeningGraphPublication`/`_resetOpeningAdmissionCohort`; `mode==='flight'` clears `_sessionRecookKeepGpu` + sets `deferNoncriticalMeshStreaming=true`; duplicates in `game:new`/`game:startFailed`/`save:restoring`/`run:ended`, `init`, `clearRendererStateReferences`, `disposeRendererOwnedResources`, `applyFirstPlayablePaintRelease`, `releaseOpeningMeshDefer`.

**All 70 per-load fields (`git grep -n`: `name W/R,T/S` = `src/` writes/reads, `test/`/`scripts/` files; `pr`=pipelineReadiness `lp`=loadingPresenter `pl`=partsLibrary `das`=deferredAdventureStock `raq`=residencyAdmissionQueries `diag`=diagnosticsReport `sj`=startupJournal `w`=world `vf`=visualFactory `vo`=visualOverrides `aup`=authoredUpgradePolicy):**
- **2.1 Private `this._*` (21; 0 external `src/`; delete all):** _openingLoadingAdmission 3/8,7/0; _openingLoadingMeshesReady 3/1,1/0; _sessionRecookKeepGpu 7/7,3/1; _pendingPostOpeningSector 6/1,1/0; _firstPlayablePaintTask 3/1,0/0; _firstPlayablePaintScheduled 3/1,1/2; _firstPlayablePaintScheduledAtMs 2/1,2/2; _firstPlayablePaintRearms 4/0,1/2; _firstFlightDeferredHold 3/1,3/2; _arrivalRosterIds 3/2,0/0; _arrivalRosterIter 6/6,0/0; _openingEnvFrozen 3/5,2/1; _openingGraphPublicationGate 3/2,2/0; _openingFirstPicturePrepared 7/4,7/1; _openingShadowAdmission 2/16,0/0; _openingPreSubmitRefusals 3/2,0/1; _openingFirstDrawDiagnosticsDeferred 3/2,1/0; _deferNoncriticalMeshStreaming 8/5,10/4; _openingPreSubmitDrain 4/2,0/0; _openingAdmissionWatch 1/1,0/0; _openingPreparedLeaves 2/1,1/0.
- **2.2 Render-only `state.render.*` (26; delete all):** openingFirstPictureReady 2/6,6/9(pr); openingFirstPictureOwner 2/4,1/2(pr); openingLiveSectorReady 3/8,2/0(pr); openingSubmissionPlan 5/21,9/6(pr); openingSubmissionReceipt 7/13,4/4; openingSubmissionReady 4/2,2/0(pr); openingSubmissionFirstDrawSubmittedAt 4/5,1/7; openingSubmissionPreSubmitValidation 4/4,4/8; openingSubmissionValidation 6/5,4/7; openingFirstVisibleGpuCounts 2/3,2/3; openingFirstDrawIdentityCensus 2/2,1/1; openingFirstDrawObservation 2/1,0/0; openingAdmission 2/1,1/4; openingAdmissionCohort 4/1,2/2; firstPlayableContentHashes 2/1,1/0; firstPlayableContentHashesVerified 2/1,0/0; firstPlayableGlobalProgramKeys 2/1,0/0; firstPlayableOpeningProgramKeys 2/1,0/0; firstPlayableResourceIdentitySets 2/1,1/0; firstFlightDeferredHoldUntil 3/1,4/3; firstFlightResidencyHoldUntil 4/2,8/3(raq); liveSectorFirstFlightIds 8/6,4/2; openingGraphPublicationFrozen 2/12,14/5(das,pl); waitForOpeningGraphPublicationRelease 2/15,6/1(pl,vf,vo); deferNoncriticalMeshStreaming 8/5,7/5(aup,pl,diag; dup); openingVfxFrozen 5/11,5/0(vfx 9,diag).
- **2.3 Cross-layer `state.render.*` (8 bridged + 1 counter; Q1):** firstPlayableFrameAt 6/77,72/68(presentationRunner,sj,lp,flightFootageCapture,6 ren); openingFirstPicturePhase 2/7,3/18(sj,pr); sectorShellAdmission 10/32,22/15(w,dockIntent,presentationFreeze,simLaneMain,laneSimulationService,4 ren); sectorShellAdmissionSerial 8/3,1/2(w); flightVeilHoldsSim 1/23,13/31(systems/input,core/*,ui/{input,lp},3 ren); pipelinePrecompileReady 6/4,5/5(main:612,diag,pr); openingCookLedger 1/4,5/25(main:1103,1416,pr); requiredPackageAdmission 3/16,7/5(main:1133,pr). Counter: admissionRunGeneration 4/115,66/13.
- **2.4 Un-reset promises, veil & owners (15 + 3):** 6 `OPENING_ADMISSION_HANDLE_KEYS`(pr): exactPipelineWarmupReady 4/1,2/4; postOpeningPipelinesReady 1/0,1/0; liveSceneCookReady 1/1,1/0; authoredGpuAdmissionReady 1/1,1/1; openingGpuResidencyReady 5/3,1/1; liveScenePresentReady 2/2,3/0. 9 veil(pr/lp/das): veilReadinessTerm 1/1,2/0; veilReadiness 1/0,2/1; veilDrain 1/0,2/1; veilResidentLift 2/1,2/0; veilLiftReason 2/0,2/8; veilLiftAt 1/2,2/3; veilPreroll 1/0,2/2; veilPollCost 2/1,0/1; veilStage 1/0,1/1. Owners: `hardGates`/`hardGateFailure`/`hardGateBestEffortFailures` (`pr:1580-1583`), `createVeilReadiness` (`renderer` `init`), `stallWatch` (`lp:797`). Excluded cache(Q3): _activityFrame 7/13, _activityFrameTick 8/4, activityFrame 10/15.

## 3. Design call (settled — do not reopen)

New `src/render/loadSession.js`: pure ES module (**0 Three.js, 0 DOM, 0 `setTimeout`/`setInterval`**), monomorphic shape (I6).

### 3.1 Session shape (defaults `null`; `F`=false `T`=true `0`=0)
| Group | Fields / methods | Owners |
|---|---|---|
| root | id, generation, kind(`boot\|launch\|restore\|sector`), keepGpu(F), publishSeq(0), signal, aborted(F), abortReason, disposed(F); `isActive()`, `abort(r)`, `onAbort(fn)`, `touchPublish()` | loadSession |
| picture | ready(F), owner, phase, prepared(F), preparedLeaves(WeakMap), envFrozen(F), admission, admissionCohort, plan, receipt, shadowAdmission, hashes, hashesVerified(F), globalProgramKeys, openingProgramKeys, resourceIdentitySets | ren, pr (ONLY group copied on `keepGpu:true`) |
| opening | loadingAdmission, loadingMeshesReady, pendingPostOpeningSector, preSubmitDrain, preSubmitRefusals(0), diagnosticsDeferred(F), admissionWatch(`{seen:WeakSet,pending:0}`) | ren |
| promises | pipelinePrecompile, exactPipelineWarmup, openingSubmission, postOpeningPipelines, liveSceneCook, authoredGpuAdmission, openingGpuResidency, liveScenePresent, openingLiveSector | ren, pr |
| holds | deferMeshStreaming(F), firstFlightDeferred(T), firstFlightDeferredUntil, firstFlightResidencyUntil, graphPublicationGate, graphPublicationFrozen(F), vfxFrozen(F), waitForGraphPublicationRelease, sectorShellAdmission(F), sectorShellAdmissionSerial | ren, pl, vfx, das, raq, w(bridge) |
| paint | firstPlayableFrameAt, task, scheduled(F), scheduledAtMs, rearms(0) | ren, lp |
| roster | liveSectorFirstFlightIds, arrivalIds, arrivalIter | ren |
| census | firstDrawSubmittedAt, firstVisibleGpuCounts, firstDrawIdentity, firstDrawObservation, preSubmitValidation, validation, cookLedger, requiredPackageAdmission | ren, pr, 24 scripts |
| gates | pending(Map), fatalFailure, bestEffortFailures(`[]`); `register(n,p,o)`, `pendingCount()`, `names()`, `takeFailure()` | pr, lp, ren, main |
| veil | holdsSim(F), readinessTerm(0), readiness, drain, residentLift(F), liftReason, liftAt, preroll, pollCost, stage, readinessFn | lp, pr, das |
| watch | stall; `attachWatch(w)`, `startWatch()`, `stopWatch()` | `loadStallWatch` (90 s) |
| sectorLoad | byOwner(Map); `begin(sectorId,{owner})`, `cancel({owner,reason})`, `promote(sectorId,fromOwners)`, `active(owner)` | `jump-sector-load` |
| slots | wallet, plans(Map), programs | Next 4 RENDER jobs |

### 3.2 Accessor, stall watch, cancellation & sector jumps
- **Accessor & lifecycle:** `getLoadSession(src)` → `src?.render?.loadSession ?? src?._loadSession ?? src?.loadSession ?? null` (0 alloc). `createLoadSession(opts)`; `ensureLoadSession(owner, state, opts)` installs session + idempotent `bindLoadSessionBridge` once per `state.render` (adopting pre-seeded bridged keys once for unit tests); `replaceLoadSession(owner, state, { reason, keepGpu, generation, kind })`; `dropLoadSession(owner, state, reason)`.
- **One deadline (0 new timers):** `session.watch` owns `loadStallWatch` (90 s watched visible no-progress) → `session.abort('stalled')` then Continue `fail()` / `game:startFailed LOADING_STALLED`; **never** lifts veil or releases half-loaded state.
- **Cancellation & in-flight promises ("dropped whole"):** `replaceLoadSession`/`dropLoadSession` runs `prev.abort(reason)` synchronously before atomic pointer swap (`owner._loadSession = state.render.loadSession = next`): sets `aborted = disposed = true`, stops `prev.watch`, aborts `prev._controller` (cascading to `sectorLoad` children), runs `onAbort(fn)` cleanups in `try/catch` (`graphPublicationGate.resolveRelease()`, `arrivalIter?.return?.()`, clears `paint.task` & `gates.pending`). Because JS cannot kill issued GL/worker promises, continuations capture `const s = getLoadSession(state)` and gate writes on `s.isActive()` (`!s.aborted && getLoadSession(state) === s`); late writes touch only detached `prev`, `AbortError`s are observed cleanly, decoded buffers stay cached/evictable.
- **Sector-load cancellation (`jump-sector-load` + `asset-index-build`):** Jumps run in `'flight'` (no mode change). `session.sectorLoad` maps lease owner (`charge|crossing|recovery|arrival`) to child `AbortController`s linked `{once:true}` to `session.signal`. `begin(dest,{owner})` aborts prior same-owner child (retarget T7) and passes `signal` to `prefetchSector`/`loadSector` (unstarted `lookupAsset` decodes stop; decoded files stay cached/evictable). `cancel({owner:'charge',reason})` on `jump:chargeAbort` cancels ONLY `'charge'` (never `'crossing'`/`'arrival'` or `sectorShellAdmission`, T6). `promote(sectorId,['charge','recovery'])` moves lease to `'arrival'` on `sector:enter`. Parent abort cascades to all children.

## 4. Files owned / NOT to touch

- **Create:** `src/render/loadSession.js`, `test/load-session.test.mjs`.
- **Edit:** `src/render/{renderer,pipelineReadiness,partsLibrary,vfx,deferredAdventureStock,runtime/residencyAdmissionQueries}.js`, `src/ui/{loadingPresenter,diagnosticsReport}.js`, `index.html` (`sync-modulepreload.mjs` only), §7 54 tests & 24 scripts (`source-slice-eval-allowlist.json` only if a VM-slice converts).
- **NOT to touch:** `src/{core,systems,sim,ai,combat,runtime}/`; `src/main.js`; `src/render/{sectorArchetypeBank,titleDwellRunner,contentManifest,slowFrameOffer}.js`; `src/ui/{veilPreroll,screens/flightFootageCapture}.js`; §Q3 warm handles.

## 5. Steps (each lands working)

1. Add `src/render/loadSession.js` + `test/load-session.test.mjs`; run it.
2. Wire `renderer.js`: `ensureLoadSession` in `init`; replace `onBus('mode:changed')` reset with `queueMicrotask`+`publishSeq` guard → `invalidateActivityFrame(this)` + `replaceLoadSession(this,state,{reason:'mode-loading',keepGpu:recook,generation})`; `game:startFailed`→`abort('start-failed')`; `disposeRendererOwnedResources`→`dropLoadSession`; move 21 `this._*`, 26 render-only `state.render.*`, `OPENING_ADMISSION_HANDLE_KEYS` onto `getLoadSession(this)`; delete old resets. Run `sync-modulepreload.mjs`.
3. Move `pipelineReadiness.js` (picture/plan/ledger/package/7 promises, `hardGates` keeping 5 exports delegating to active session + session-less fallback, `createVeilReadiness`) and `loadingPresenter.js` (`stallWatch`, `veil*`, `firstPlayableFrameAt`, gates) onto `ensureLoadSession`/`getLoadSession`.
4. Move `partsLibrary` (13 L), `vfx` (9 L), `deferredAdventureStock` (5 L), `residencyAdmissionQueries` (2 L), `diagnosticsReport` (2 L).
5. Rewrite §7 54 tests + 24 scripts; add §7 source pin; run §8 checks.

## 6. Traps

- **CRLF `renderer.js` (41,175 L, all `\r\n`):** Edit via Node script preserving `\r\n`; check `git diff --stat`.
- **Live `startup-ceilings-delete`:** Start after Step 5 commits; locate `renderer.js` hunks by symbol.
- **Worker replay & captured refs (`simLaneMain.js:replayLaneEvent`):** Stamps `state.mode=ev.m` transiently during sync `mode:changed` and restores in `finally`. Keep `queueMicrotask`+live-state+`publishSeq` guard before `replaceLoadSession` so stale `'loading'` echoes never wipe `'flight'`. Closures capturing `state.render` or promise handles must capture `const s = getLoadSession(state)` and check `s.isActive()`.
- **Keep-GPU recook (Q2):** Omitting `carryPictureFrom:prev` breaks `swarm-again-session-recook` and recompiles 37 programs.
- **Bridge & gate wake-up:** `bindLoadSessionBridge` defines own enumerable configurable properties (`hasOwnProperty(render,'firstPlayableFrameAt')`); `onAbort` MUST call `graphPublicationGate.resolveRelease()`.
- **5 VM-slice tests (`source-slice-eval-allowlist.json`):** Pass `getLoadSession`/`ensureLoadSession` into `new Function(...)` (or convert + drop rows). Run `sync-modulepreload.mjs`.

## 7. Tests & scripts

- **Add `test/load-session.test.mjs`:** monomorphic shape & 0 Three/DOM/timers; `getLoadSession` (`state`/`render`/`owner`/`null`); `replaceLoadSession` normal (aborts `signal`, runs `onAbort`, resolves `graphPublicationGate`, closes `arrivalIter`, clears `paint.task`, stops `watch`, detaches stale promises) & `keepGpu:true` (carries only `picture`); stall watch 90 s fake time → `abort('stalled')`+`LOADING_STALLED`, never lifts; `gates` fatal vs best-effort & drop clears; `sectorLoad` retarget/cancel-by-owner/promote/cascade; 8-key bridge zero-drift; source pin for 0 deleted names in `src/`.
- **Rewrite 54 pinned tests (`test/<name>.test.mjs`):**
  - *VM-slice (5):* live-sector-cook-owner-runtime, opening-{final-composition-window,gpu-admission,loading-admission,loading-entry-lifetime}.
  - *Regex (20):* continue-geometry-cohort, first-flight-{cook-coverage,gpu-hold,hold-exempt}, foundry-environment, no-runtime-quality-adaptation, opening-{first-picture-lifetime,soft-gpu-drain-skip,submission-plan}, perf-packet-live-wiring, post-opening-pipeline-admission, render-{residency-poll,target-pipeline-warmup}, shader-admission-slice, sim-lifecycle-receipts, startup-{contact-runway,geometry-residency,gpu-residency,loading-presentation}, wave-hull-decode-runway.
  - *Direct (29):* adventure-traffic-reserve, authored-{entity-plan-budget,upgrade-policy,upgrade-queue-lifecycle}, boot-and-fight-entry-repeat-work, charon-camera-diagnostic, context-recovery-electron-contract, d157-packaged-opening-boundary, decode-runway-residency, floor-marks, frame-solid-{delayed-readiness,glass-priority}, lantern-ward-opening-admission, lean-effects-pool, mobile-opening-warm, opening-{first-draw-observation,mesh-defer,plan-awaiting-authored-skip}, player-truth-fresh-target-chain, pq019-authored-cargo-capsule, renderer-owner-lifetime, rigid-opaque-batch, sector-arrival-{diagnostic,failure-diagnostics,publish-release}, space-background-opening-transition, startup-failure-diagnostics, survival-upgrade-hold-release, swarm-again-session-recook.
- **Update 24 scripts (`scripts/<name>.mjs` → `render.loadSession`):** capture-ordinary-life, check-{electron-new-game-launch,game-playable,mission-accept-handoff-runtime,mission-cargo-loading-runtime,shader-compile}, engine/world-stills/host, lib/{charonCameraDiagnostics,frameSolidDelayedReadiness,gpuFrameAdmissionProbe,playerBuildResolutionEvidence,releaseSoakProbe,startup-failure-diagnostics}, player-truth/{driver,routes}, probe-{automation-outpost-live,context-recovery-electron,flight-visual,frame-toggle,main-thread-profile,player-build,runtime-witness,sector-arrival-admission (skip if deleted by jump-sector-load)}, soak-runloop.

## 8. Checks (no boots/browsers/captures; <= 8 files/call)

- `node --check` on all new/edited `.js`/`.mjs`; `node scripts/sync-modulepreload.mjs --check`; `node scripts/check-src-imports.mjs`.
- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1`: Batch 1 `test/{load-session,load-stall-watch,hard-gate-failure,veil-readiness,veil-preroll,swarm-again-session-recook,opening-mesh-defer,opening-first-picture-lifetime}.test.mjs`, then the remaining 54 tests in <= 8-file batches.
- `npm run -s check:sim` exact `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
- Empty `git grep -n -E` over `src test scripts` for all 21 deleted `this._*` & 26 deleted render-only names; `git grep -n -E "setTimeout|setInterval|three|document|window" -- src/render/loadSession.js` empty.

## 9. Done means

- **Fields moved:** 70 per-load fields into `src/render/loadSession.js` (21 `this._*` + 26 render-only + 8 bridged + 15 promise/veil; `deferNoncriticalMeshStreaming` 2→1), + 3 owners (`loadStallWatch`, hard gates, `createVeilReadiness`) + `sectorLoad` cancellation.
- **Hand-reset lines deleted:** ~135 L from `renderer.js` (`mode:changed` ~105, `init` ~20, `dispose`/`clear` ~25) → `replaceLoadSession`/`dropLoadSession`.
- **Readers moved:** 6 `src/render/`, 2 `src/ui/`, 54 tests, 24 scripts; 0 edits in `src/{core,systems,sim,ai,combat,runtime}/` or `src/main.js`; 0 new wall timers; all §8 checks & `check:sim` exact.

## LEAD ANSWERS (2026-12-06 17:05, final)
- Q1: agreed. `LoadSession` is the only storage for every per-load field. The 8 keys that core, systems, runtime or `main.js` touch get the forwarding views in `bindLoadSessionBridge` (no copy of any value), and the job that moves those callers (F-TRAVEL / Wave 7) deletes the 8 bridge lines. List the 8 keys and their outside writers in the report.
- Q2: agreed. `replaceLoadSession` always drops the previous session whole; `keepGpu:true` carries only `picture` across.
- Q3: agreed. The per-frame activity cache stays on `render` with one `invalidateActivityFrame(this)` on swap; the jump prefetch records belong to render-frame.jump-sector-load (building now) and the Swarm warm handles to swarm-load. Expose `onAbort` and the `sectorLoad` token for them.
- Start: after render-frame.jump-sector-load lands. Both edit `renderer.js`, `deferredAdventureStock.js` and `residencyAdmissionQueries.js`; re-find every line by symbol then.
