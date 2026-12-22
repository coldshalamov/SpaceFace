// Boot sequence (ARCHITECTURE §1.3). Builds state + bus + registry, inits all systems, starts a
// flight scene, and runs the loop. The skeleton bootstraps a playable scene directly; once the
// save system is implemented it owns newGame() and this delegates to it.
import * as THREE from 'three';
import { getLoadSession, noteLoadTimerExpired, writeBootMark } from './core/loadSession.js';
import { resolveWorkerIntent } from './runtime/simWorkerChannel.js';
import { newGameDoor } from './core/newGameBoot.js';
import { listCampaignSlots } from './save/saveSlots.js';
import { adoptTitleState, createGameState } from './core/gameState.js';
import { clearEntityRuntime } from './core/entity.js';
import { resetEntityTransforms } from './core/transformTable.js';
import { applyFirstRunGraphicsPreset, bootstrapProfileSettingsBeforeRegistry, publishChosenGraphicsProfile } from './core/graphicsProfileBootstrap.js';
import { createBus } from './core/eventBus.js';
import { resolveSimLaneFlags, createSimLaneRuntime, prepareSimLaneHost } from './core/simLaneMain.js';

import { getPageSaveHost } from './save/pageSaveHost.js';
import { openPlayerProfile } from './save/store/playerProfile.js';
import { openRacingProfile } from './save/store/racingProfile.js';
import { createSaveFileStore, openPageProfile, pageProfile as activePageProfile } from './save/store/saveFileStore.js';
import { writeProfileSettingsToStorage } from './save/profileSettings.js';
import { CREDITS } from './data/credits.js';
import { startLoop } from './core/loop.js';

import { configureRacingCorridorSession } from './world/racingCorridor.js';
import { SWARM_RULESET } from './data/swarmRuleset.js';
import { createPresentationRuntimeCloser } from './core/presentationRunner.js';
import { createScreenAwake } from './core/screenAwake.js';
import { createLeaveGuard } from './core/leaveGuard.js';
import { createStorageHealth, isQuotaFailure, reportStorageQuotaFailure } from './save/storageHealth.js';
import { canonicalStringify } from './core/simSnapshot.js';
import { installLiveClipDirector, uninstallLiveClipDirector } from './ui/clipCaptureRuntime.js';

import { listUserMods, hasUserContent, userContentDirLabel } from './data/userContent.js';
import { createTelemetry } from './systems/telemetry.js';
import { installAchievements, mergeAchievementBags } from './systems/achievements.js';
import { mergeCrucibleProfiles } from './systems/survivalRecords.js';
import { applyDevSectorJump } from './systems/devSectorJump.js';
import { createDeterministicEventTrace } from './core/eventTrace.js';
import { afterPresent, PACED_FRAME_BUDGET_MS } from './core/pacedSlice.js';
import { createTimeEffects } from './core/timeEffects.js';
import { readBootCapability, probeBootEnvironment } from './core/bootCapability.js';
import { wallNowMs as nowMs } from './core/wallNow.js';

import { createRunTransitionGuard } from './core/runTransitionGuard.js';
import { createWorkerRestartSession, installGameStartRecovery, trackWorkerRecoverySlot } from './core/gameStartRecovery.js';
import { installWorkerContinueTransition } from './runtime/workerContinueTransition.js';
import { acquireSaveTabLock } from './runtime/tabLock.js';
import { installStartupJournal } from './core/startupJournal.js';
import { laneCommandSink, laneInputWrite, laneRemoveEntity, laneRpc, laneSetMode, laneWriteSetting } from './core/simLaneCommands.js';
import {
  resolveNewGamePlusOverlay,
  resetCombatInputMode,
  runNewGameSimBoot,
  resetRunUiState,
} from './core/newGameBoot.js';
import {
  GameStartReadinessError,
  describeGameStartFailure,
  launchHandOverError,
  requireLaunchPublication,
  runNewGameStartTransition,
} from './core/newGameStartTransition.js';
import {
  firstDrainFailure, observeSimLaneReady, simLaneQuitShortcut,
} from './core/simLaneLaunchWait.js';
import { requestQuit, canQuit } from './ui/quitGame.js';
import { applyAccessibility } from './ui/accessibility.js';
import { onUiFrame, startBrowserFrameHost } from './ui/uiFrameClock.js';
import { canvasDrainAllowed, canvasTextureStoreRunnablePending, drainStep as drainCanvasTextureStep, setCanvasTextureQueuedListener } from './render/canvasTextureStore.js';
import { getTitleDwellRunner, setTitleHandOverSink } from './core/titleDwellRunner.js';
import { registerHardAdmissionGate, failPendingHardAdmissionGates } from './render/pipelineReadiness.js';
import * as pipelineReadiness from './render/pipelineReadiness.js';
import { createCanvasDrainLane, createTaskIntakeLane } from './render/titleDwellLanes.js';
import { registerTitleWarmLanes } from './render/titlePipelineWarm.js';
import { setBackgroundIntake } from './render/compilePresentSlice.js';
import { setStarPrepIntake } from './render/spaceBackground.js';
import { setFloorMarksIdleIntake } from './render/floorMarks.js';
import { setHiddenBacklogIntake } from './ui/orrery/typeGovernor.js';
import { ensureStylesheet as ensureStationStylesheet } from './ui/station/stationStyles.js';
import { createLoadingPresenter, installLoadingReadiness, systemsOnlineDetail } from './ui/loadingPresenter.js';
import { mountStartupReportControl } from './ui/startupReportControl.js';
import { registerToastAction } from './ui/toastAction.js';
import { installSlowFrameOffer, SLOW_OFFER_ACTION_ID } from './render/slowFrameOffer.js';
import { createRuntimeFailurePresenter, describeBootFailure } from './ui/runtimeFailurePresenter.js';
import { presentWorkerRestartFailure } from './ui/bootStartupFailure.js';
import { installGlobalErrorBoundary, attachErrorBoundary, recordRuntimeError } from './core/errorBoundary.js';
import { authoredCriticalVisualReadiness, describeAuthoredUpgradeQueue, isAuthoredPartLibraryUsable } from './render/partsLibrary.js';
import { bootMark, bootMarkOnce } from './core/bootTimeline.js';
import { createSingleFlightEntry } from './core/singleFlightEntry.js';
import { requiresRuckusWarmForNewGame, warmRuckusModel } from './render/characters/ruckusModel.js';
import {
  raceDeadline,
  settleRequiredPackageAdmission,
  waitForOpeningFirstPictureWithSingleOwnerRetry,
  holdOpeningPresentationUntilPaint,
} from './render/pipelineReadiness.js';
import { releaseUiStage } from './render/uiStage.js';
import { SCENARIO_47A_CONTRACT_PATH } from './data/scenarios/47aLiveScene.js';
import { loadModelTruthCensusRelease } from './data/modelTruth.js';
import { fetchBootText } from './runtime/bootFetch.js';
import { ensureLocaleReady, setGameLocale, startupLocale } from './localization/sourceText.js';
import { runtimeAssetUrl } from './core/runtimeAssetUrl.js';

// Debug surfaces (the mutable window.SF handle + boot logs) are exposed outside production bundles.
// Launcher URLs stay identical for browser/Electron; release/debug behavior must not fork gameplay.
// SF_DEBUG is the one dev flag (src/core/devMode.js): SF_DEV is false in the player bundle,
// so the SF_DEBUG_ONLY labels below and every journal/recorder call site fold away there.
const SF_DEBUG = (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__);

// Global error boundary (src/core/errorBoundary.js). Uncaught exceptions and unhandled promise
// rejections are logged to the console, kept in a bounded ring for the diagnostics report, and
// surface as one rate-limited player toast over the bus captured right after createBus() below —
// never through `window.SF`, which the retail bundle strips (SF_DEBUG_ONLY).

// The live game state, once boot() has made it. The recovery pane's "Copy details" and the
// diagnostics report read it; null until then (a failure before the state exists still reports).
let diagnosticsState = null;


export function workerRecoveryCheckpoint(state, slot, startingSwarm) {
  const setup = startingSwarm?.survivalSetup;
  if (setup) {
    return {
      swarmSeed: setup.seed,
      arenaId: setup.arenaId,
      hullId: setup.hullId,
      stake: startingSwarm.swarmStake,
      swarmThreats: startingSwarm.swarmThreats,
      practice: startingSwarm.practice,
      dailyDateKey: startingSwarm.dailyDateKey,
      weeklyMutatorId: startingSwarm.weeklyMutatorId,
      ghostHash: startingSwarm.ghostHash,
    };
  }
  // No menu guard on the slot branch: the recovery tracker only yields a slot for a
  // load already in flight (Continue pressed, restore not yet committed) or a durable
  // save of the current run, and loading mode has not landed yet in that window.
  // A null slot still recovers nothing, exactly as at the idle title.
  const run = state.run;
  if (run?.kind !== 'survival' || run.ruleset !== SWARM_RULESET) return slot ? { slot } : null;
  return {
    swarmSeed: run.seed,
    arenaId: run.arenaId,
    hullId: state.player.ownedShips?.[state.player.activeShipIndex]?.defId,
    stake: run.telemetry?.swarmStake,
    swarmThreats: run.telemetry?.threats,
    practice: run.practice,
    dailyDateKey: run.telemetry?.dailyDateKey,
    ghostHash: run.telemetry?.ghostHash,
  };
}

export async function requestSwarmWorkerRestart(bus, checkpoint, isCurrent) {
  const { requestCrucibleRun, swarmPlaySetup } = await import('./ui/crucibleLaunch.js');
  if (!isCurrent()) return false;
  const { swarmSeed: seed, arenaId, hullId, stake, swarmThreats, practice, dailyDateKey, weeklyMutatorId, ghostHash } = checkpoint;
  const setup = swarmPlaySetup({ seed, arenaId, hullId, stake });
  if (!setup) return false;
  // Give the pilot a working armory before Round 1, even after a quick-start or Draftless run.
  delete setup.retryOpeningEquipment;
  return requestCrucibleRun(bus, {
    ...setup, swarmThreats: swarmThreats?.filter((id) => id !== 'draftless'), practice, dailyDateKey, weeklyMutatorId, ghostHash,
  }, SWARM_RULESET);
}

// A capture enabled during a fight starts with the next whole flight. Only the
// pending case needs a shell listener, and a second settings event cannot arm two.
export function bindFlightClipCapture(state, bus, {
  install = installLiveClipDirector, uninstall = uninstallLiveClipDirector,
} = {}) {
  let installed = false;
  let cancelPending = null;
  function installClipCapture() {
    if (installed) return;
    install(bus, {
      stateOf: () => state,
      seedOf: () => state.meta?.seed,
      tickOf: () => state.tick,
    });
    installed = true;
  }
  function sync() {
    const enabled = state.settings?.capture?.recordFlightClips === true;
    if (enabled && !installed && state.mode === 'flight') {
      cancelPending ??= onUiFrame(() => {
        if (state.mode !== 'flight') sync();
      });
      return;
    }
    cancelPending?.();
    cancelPending = null;
    if (enabled) installClipCapture();
    else if (installed) { uninstall(); installed = false; }
  }
  const off = bus.on('settings:changed', (payload) => {
    if (payload?.section === 'capture' && payload?.key === 'recordFlightClips') sync();
  });
  sync();
  return () => {
    off();
    cancelPending?.();
    if (installed) uninstall();
  };
}

async function bootBody(handoff = null) {
  bootMark('main-boot-begin');
  const frameHost = handoff?.frameHost ?? (globalThis.window && startBrowserFrameHost(window));
  if (handoff) bootFailurePresenterInstance = handoff.failurePresenter;
  const workerRestart = handoff?.workerRestart ?? createWorkerRestartSession(globalThis.window);
  const recoveryBoot = workerRestart.pending;
  if (recoveryBoot) bootRecoveryPresenter().setReconnecting('worker', true);
  // The title chunk imports no render code, so the loading presenter reads its readiness module
  // (gates, stall watch) from here, where the render graph is already loaded.
  installLoadingReadiness(pipelineReadiness);
  installGlobalErrorBoundary();
  try {
    // R27: the simulation lane is a worker over SharedArrayBuffer, so a machine without
    // cross-origin isolation, shared memory or WebGL2 cannot run the game at all. Say so before
    // launch or renderer initialization. The title worker already passed the shared-memory gate.
    // The catch below retires it and turns the throw into the one plain
    // recovery panel. Node-side imports (tests, tools) have no window and skip the gate.
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const capability = readBootCapability(probeBootEnvironment(window));
      if (capability.blocking.length) {
        const err = new Error('boot capability: ' + capability.blocking.join(','));
        err.name = 'BootCapabilityError';
        err.blocking = capability.blocking;
        throw err;
      }
      // One save owner per browser: the first tab holds the save lock for its page life, so a
      // second tab stops here with the second-tab pane instead of autosaving over the first.
      // No Lock API means no guard (older browsers), never a block; Electron never reaches
      // this. The throw lands in the catch below like every boot failure.
      await acquireSaveTabLock(window);
    }
    const runtimeDataReady = loadPageCensus();
    // Share the scenario fetch with worker init when the title started it.
    const contractPromise = simWorkerContractPromise ?? loadScenarioContract(
      new URL('./data/scenarios/47a.scenario.json', import.meta.url), SCENARIO_47A_CONTRACT_PATH);
    // Belt: a rejection surfacing before the real await below still counts as handled (a boot
    // error thrown earlier would otherwise leave it as an unhandled rejection).
    contractPromise.catch(() => {});
    let pageProfileStore = handoff?.pageProfile ?? activePageProfile();
    if (pageProfileStore && pageSaveHost) {
      pageProfileStore.bindHandle(pageSaveHost.profile(), CREDITS.version);
    } else if (!pageProfileStore && pageSaveHost) {
      let legacy = null;
      try { legacy = globalThis.localStorage; } catch { /* private browsing */ }
      pageProfileStore = openPageProfile(pageSaveHost.profile(), {
        gameVersion: CREDITS.version,
        legacyStorage: legacy,
      });
    }
    // Synchronous model measurements and localized copy are available before any system starts.
    const [census] = await Promise.all([runtimeDataReady, racingProfile?.ready, player?.ready, pageProfileStore?.ready]);
    bootMark('runtime-data');
    // The presentation mirror has no run entropy. Only the worker creates a world.
    // Under the title chunk the state object already exists and the title is showing from it: the
    // game's fields fill in around the title's ui/render/settings so there is still ONE state.
    const state = handoff ? adoptTitleState(handoff.state, createGameState(1)) : createGameState(1);
    diagnosticsState = state;
    // Renderer/VFX are initialized before the save system in registry order. Consume the persisted
    // profile first so their boot resources match the player's settings on the very first frame.
    // This is read-only and therefore leaves the raw profile byte-identical.
    if (!handoff) bootstrapProfileSettingsBeforeRegistry(state); // the title chunk already applied the profile
    bootMark('state-created');
    // English source copy needs no inventory. A saved language/URL choice is prepared before
    // registry initialization can mount its first interactive localized screen.
    await ensureLocaleReady(state.settings?.locale || startupLocale);
    setGameLocale(state.settings?.locale || startupLocale);
    bootMark('locale-ready', state.settings?.locale || startupLocale);
    // Phase 2: seed gameplay feature MAPS from the explicit production runtime profile (not
    // typeof window). createRegistry also re-applies from state.settings.gameplay.runtimeProfile.
    if (!state.settings.gameplay) state.settings.gameplay = {};
    if (!state.settings.gameplay.runtimeProfile) state.settings.gameplay.runtimeProfile = 'production';
    const timeEffects = handoff ? handoff.timeEffects : createTimeEffects(state);
    const runTransitionGuard = createRunTransitionGuard();
    timeEffects.set('runtime:boot-menu', { scale: 0 });
    const bus = handoff ? handoff.bus : createBus();
    const storageHealth = createStorageHealth({ nav: globalThis.navigator, bus, shell: window.spacefaceShell });
    const reportProfileWriteError = (source, fallbackText) => (error, info) => {
      if (isQuotaFailure(error) || info?.quota) {
        reportStorageQuotaFailure({ bus, health: storageHealth, error, source, slot: info?.slot ?? source });
        return;
      }
      bus.emit('toast', { text: fallbackText, kind: 'warn', ttl: 5000 });
    };
    if (player) {
      player.onWriteError = reportProfileWriteError('profile', 'Could not save your profile or Swarm progress.');
    }
    const priorPageError = pageProfileStore?.lastError ?? null;
    if (pageProfileStore) {
      pageProfileStore.onWriteError = reportProfileWriteError('page', 'Could not save your local preferences on this device.');
    }
    if (racingProfile) {
      racingProfile.onWriteError = reportProfileWriteError('racing', 'Could not save the latest circuit result on this device.');
    }
    // Arm the error boundary here, not via window.SF (stripped from retail bundles). Its line reaches
    // the player through the presentation-only receipt route, never a bus `toast` that sim listeners hear.
    attachErrorBoundary({ getState: () => state });
    // Startup journal (ephemeral tab-local boot milestones in sessionStorage): dev-only evidence,
    // never persisted to the profile or written by a player bundle.
    const startupJournal = SF_DEBUG ? installStartupJournal({ bus, state }) : null;
    // Boot progress only paints the loading veil when the player has raised it (a press before the
    // game was ready); under the title chunk the title is showing and nothing may cover it.
    const emitBootProgress = (payload) => { if (!handoff || handoff.veilUp()) bus.emit('game:loadingProgress', payload); };
    let retryPreparedOpeningRoom = null;
    const recoverySlot = trackWorkerRecoverySlot(bus);
    const trackWorkerContinue = installWorkerContinueTransition(bus, {
      workerActive: () => !!laneCommandSink(),
      currentChannel: () => pageSimHost.current,
      isCurrent: runTransitionGuard.isCurrent,
      finalize(payload, transitionToken) {
        // Local restores call the same finalizer directly from the save owner.
        Promise.resolve(helpers.finalizeLoadedGame({ ...payload, transitionToken }))
          .catch((error) => console.error('[SpaceFace] lane finalizeLoadedGame failed', error));
      },
    });
    const startRecovery = installGameStartRecovery(bus, {
      guard: runTransitionGuard, workerRestart,
      retryStartingWorker: () => simulation.retry(),
      workerContinue: trackWorkerContinue,
      currentGeneration: () => state.render?.admissionRunGeneration,
      retryPreparedRun: replayToken => retryPreparedOpeningRoom?.(replayToken) === true,
      flightCheckpoint: () => workerRecoveryCheckpoint(state, recoverySlot()),
      failRestore(payload, transitionToken) {
        const originalMessage = payload.originalMessage ?? payload.error ?? payload.message ?? payload.reason;
        const error = new Error(originalMessage || 'The saved flight could not be restored.');
        failGameStart(state, bus, error, payload.text || 'The saved flight could not be restored.',
          runTransitionGuard, transitionToken, {
            ...payload,
            error: error.message,
            originalMessage: error.message,
            code: payload.code || 'SAVE_LOAD_FAILED',
            stage: payload.stage || 'save-restore',
          });
      },
    });
    const disposeClips = bindFlightClipCapture(state, bus);

    const loadingPresenter = handoff ? handoff.loadingPresenter : createLoadingPresenter({ document, bus, state });
    const startupReportControl = handoff ? handoff.startupReportControl : mountStartupReportControl({ document, state, bus });
    // SFQ-B228: the same instance showBootError uses — one pane owner over #boot-overlay.
    let failurePresenter = bootRecoveryPresenter();
    emitBootProgress({ id: 'boot-contract', progress: .18, ceiling: .20,
      label: 'Preparing flight systems', detail: 'Reading the opening scenario' });
    const contract = await contractPromise;
    let videoBeforeFirstRunChoice = null;
    const files = handoff?.files ?? createSaveFileStore();
    const helpers = {
      titleFiles: files,
      listTitleSlots: () => listCampaignSlots(files),
      resolveLoadIntent: request => resolveRunIntent(state, request, true),
      drainSaveWriter: () => pageSaveHost.drain(),
      prepareLocale: ensureLocaleReady,
      chooseFirstRunGraphicsPreset(gpu) {
        const previousVideo = { ...state.settings.video };
        if (!applyFirstRunGraphicsPreset(state, gpu)) return;
        videoBeforeFirstRunChoice = previousVideo;
        laneWriteSetting(state, 'settings.video', { ...state.settings.video });
      },
      scenarioContract: contract.document,
      scenarioContractPath: contract.path,
      scenarioContractHash: contract.sha256,
    };
    // The renderer and UI live on the page. The worker owns the game registry.
    const simLaneFlags = resolveSimLaneFlags();
    bootMark('registry-eval-start', simLaneFlags.lane);
    const ctxFields = {
      state,
      bus,
      three: THREE,
      registry: null,
      helpers,
      timeEffects,
      simLane: 'worker',
      pageProfile: pageProfileStore,
    };
    // One ctx too: the title's screen manager and its screens already hold it.
    const ctx = handoff ? Object.assign(handoff.ctx, ctxFields) : ctxFields;

    const { createPresentationRegistry } = await import('./runtime/presentationRegistry.js');
    const registry = createPresentationRegistry(ctx);
    ctx.registry = registry;
    let restartPresentation;
    const restartSimWorker = () => {
      if (startRecovery.hasIntent()) bus.emit('game:retryStart', { source: 'worker-wait' });
      else if (!startRecovery.retryWorker()) window.location.reload();
    };
    const simulation = adoptPageSimulation({ state, registry, bus, flags: simLaneFlags, helpers, census }, {
      waiting(active) {
        loadingPresenter.setWorkerWait(active ? {
          onRetry: restartSimWorker,
          onQuit: canQuit() ? () => requestQuit() : null,
        } : null);
      },
      failed(error) {
        // A press already owns the Retry/Back pane through sim:laneFailed.
        if (startRecovery.hasIntent()) return;
        showBootError(error, workerRestart, () => {
          failurePresenter.destroy();
          bootFailurePresenterInstance = null;
          failurePresenter = bootRecoveryPresenter();
          restartSimWorker();
        });
      },
      replaced() { restartPresentation?.(); },
    });
    const simLaneRuntime = ctx.simLaneRuntime = simulation.lane;
    ctx.presentationJournal = simLaneRuntime.journal;
    ctx.storageHealth = storageHealth;
    const bootInitMetrics = await registry.initAsync({
      budgetMs: PACED_FRAME_BUDGET_MS,
      onProgress({ completed, total }) {
        emitBootProgress({
          id: 'boot-systems', progress: .20 + .72 * (total ? completed / total : 1), ceiling: .94,
          label: 'Starting flight systems', detail: systemsOnlineDetail(completed, total),
        });
      },
    });
    if (player?.failures.size) player.onWriteError(player.failures.values().next().value);
    if (priorPageError) pageProfileStore.onWriteError(priorPageError);
    bootMark('registry-init-done', `${bootInitMetrics?.initialized?.length ?? '?'} systems`);
    // The shell's normal close waits for the existing exit-save owner and player records.
    window.spacefaceShell?.onPrepareQuit?.(async () => {
      const noLane = simLaneQuitShortcut({
        hasLane: true,
        isClosed: simLaneRuntime.runner.isClosed,
        readyOk: simulation.readyOk,
      });
      if (noLane) {
        const profileResult = await player.flush();
        if (!profileResult.ok) return profileResult;
        const pageResult = await ctx.pageProfile?.flush();
        if (pageResult?.ok === false) return pageResult;
        const drainFailure = firstDrainFailure(await pageSaveHost.drain());
        // A racing result that still could not be written keeps the shell open on "Save not finished".
        const racingResult = await racingProfile?.flush();
        if (drainFailure) return drainFailure;
        return racingResult?.ok === false ? racingResult : noLane;
      }
      const owner = ctx.registry?.get?.('save');
      const result = owner?.prepareForQuit ? await owner.prepareForQuit() : { ok: false, reason: 'save-system-unavailable' };
      if (result?.ok !== true) return result;
      const racingResult = await racingProfile?.flush();
      if (racingResult?.ok === false) return racingResult;
      const pageResult = await ctx.pageProfile?.flush();
      if (pageResult?.ok === false) return pageResult;
      return ctx.achievements?.prepareForQuit?.() ?? player.flush();
    });
    SF_DEBUG_ONLY: if (SF_DEBUG) window.__SF_BOOT_INIT__ = bootInitMetrics;
    // Kick SG-02 backend bring-up the moment the saved envelope decodes: the whole chunked
    // restore then overlaps WASM boot instead of the D26 gate waiting on a cold start.
    // Boot-time only — a mid-flight restore keeps the finalize-time kick so the live
    // authority is never re-armed under the running sim. finalizeLoadedGame adopts the
    // promise below (and kicks itself if this lane never ran).
    let earlyContinuePhysicsPrep = null;
    let earlyContinueKickPending = false;
    const kickEarlyContinuePhysicsPrep = () => {
      // The worker restore owns native staging. The main facade's prepare RPC cannot warm it here.
      if (laneCommandSink()) return;
      // An emit landing while a doomed prep pends skips its re-mint; flag it so the
      // settle-clear re-kicks instead of waiting on the next emit or finalize.
      if (earlyContinuePhysicsPrep) { earlyContinueKickPending = true; return; }
      earlyContinueKickPending = false;
      if (state.mode === 'flight') return;
      const physicsSystem = registry.get('physics');
      if (!physicsSystem || typeof physicsSystem.prepareBackend !== 'function') return;
      // Only a cold authority may prep early: with an owner already resolved, prepareBackend
      // would sync+step the outgoing run's entities before the restore swaps them. Module
      // init is the whole point of the early kick, and it already runs whenever no owner
      // exists. The finalize-time non-reset prep then does the first real sync against the
      // restored world exactly as before.
      if (typeof physicsSystem.hasResolvedSg02Owner === 'function'
          && physicsSystem.hasResolvedSg02Owner()) return;
      const prep = Promise.resolve()
        .then(() => physicsSystem.prepareBackend(state));
      earlyContinuePhysicsPrep = prep;
      // A stale settle (the SG-02 token guard's false, or a rejection) must not
      // latch: clear it so the next envelope kick re-mints instead of the gate
      // inheriting a verdict from a dead authority. A skipped emit then re-kicks
      // immediately rather than serializing its fresh prepare inside the gate.
      const settleClear = () => {
        if (earlyContinuePhysicsPrep === prep) earlyContinuePhysicsPrep = null;
        if (earlyContinueKickPending && !earlyContinuePhysicsPrep) kickEarlyContinuePhysicsPrep();
      };
      prep.then((verdict) => {
        if (verdict !== true) settleClear();
      }, settleClear);
    };
    bus.on('save:envelopePrepared', kickEarlyContinuePhysicsPrep);
    helpers.deferLoadedGameRestore = (restore) => {
      const generation = runTransitionGuard.generation;
      const isCurrent = () => runTransitionGuard.generation === generation;
      bus.emit('game:loadingProgress', {
        id: 'restoring-save',
        progress: 0.05,
        label: 'Restoring flight state',
        detail: 'Opening your save',
        transition: 'continue',
      });
      // Keep the warm parallel, but a later launch can retire this request
      // before either the paint or the model arrives.
      let started = false;
      Promise.all([afterPresent({ required: true, isCurrent }), warmRuckusModel()]).then(() => {
        if (!isCurrent()) return;
        started = true;
        return restore();
      }).catch((error) => {
        if (!started && !isCurrent()) return;
        console.error('[SpaceFace] deferred save restore failed', error);
        // SFQ-B228: name the cause so the recovery toast can state it — the saveSystem's own
        // failure receipts already carry `error`; this outer catch was the bare one.
        bus.emit('save:error', {
          slot: 'latest',
          reason: 'load_failed',
          error: error && error.message ? error.message : String(error),
        });
      });
      return true;
    };
    let swarmLaunchCheckpoint = null;
    const reserveLoadedGameTransition = () => {
      retryPreparedOpeningRoom = null;
      swarmLaunchCheckpoint = null;
      // Reserve the load token BEFORE any reentrant lifecycle event. bus.emit is synchronous, so a
      // listener on game:loadingProgress that starts a new-game transition would otherwise take the
      // generation first and the save restore would proceed under a token it no longer owns.
      const token = runTransitionGuard.begin('load');
      // Continue runs the same admission-generation machinery as game:new — without a fresh
      // generation here, a New Game attempt that ended 'pending'/'rejected' stamps a record
      // whose generation never advances, and waitForOpeningGpuResources' owned-run bareStamp
      // short-circuits to false → the save throws unreachable until another New Game.
      if (state.render) {
        state.render.admissionRunGeneration = token.generation;
        state.render.continueRestoreLoadingGeneration = token.generation;
      }
      return token;
    };
    helpers.reserveWorkerContinueTransition = (identity, request) => {
      const token = reserveLoadedGameTransition();
      if (!pageSimHost.current?.acceptsNative(identity) || !pageSimHost.bindRun(runTransitionGuard, token, {
        kind: 'continue', source: request?.slot || 'latest', state, bus,
        readWorld() {
          const restore = state.render.continueAdmission;
          const committed = restore?.committed;
          if (!committed || restore.admission !== token.generation) return null;
          return { session: state.render.loadSession, slot: committed.slot, tick: committed.restoredMotion?.tick,
            loaded: restore.loaded, roster: restore.picture };
        },
      })) throw new Error('Continue worker retired');
      trackWorkerContinue.track(token, identity, request?.slot || 'latest');
      return token.generation;
    };
    helpers.beginLoadedGameTransition = () => {
      const token = reserveLoadedGameTransition();
      bus.emit('game:loadingProgress', {
        id: 'restoring-save',
        progress: 0.05,
        label: 'Restoring flight state',
        detail: 'Opening your save',
      });
      return token;
    };
    helpers.finalizeLoadedGame = (payload) => {
      const inherited = earlyContinuePhysicsPrep;
      earlyContinuePhysicsPrep = null;
      earlyContinueKickPending = false;
      return finalizeLoadedGame(
        state,
        bus,
        registry,
        runTransitionGuard,
        { ...(payload || {}), physicsPrep: inherited },
      );
    };
    let loopController = null;
    // Keep the display awake while the page is presented (a controller does not
    // reset the OS idle timer); released by stopPresentation below. Silent where
    // the Wake Lock API is missing or refused.
    const screenAwake = createScreenAwake();
    screenAwake.start();
    // Browser-only: a stray Back/swipe mid-Swarm-round stays in the round, and
    // closing the tab mid-round meets the browser's leave prompt. Inert in the
    // Electron build, which already blocks navigation in its main process.
    const leaveGuard = createLeaveGuard({ getState: () => state });
    const closeRuntime = createPresentationRuntimeCloser({
      stopPresentation() {
        retryPreparedOpeningRoom = null;
        state.render?.cancelOpeningPresentationHold?.();
        // Retire async Launch/Continue and GPU admissions before any teardown can settle their
        // gates. A late success must not publish flight into a runtime whose loop is stopped.
        const cancelledToken = runTransitionGuard.begin('runtime-closed');
        if (state.render) state.render.admissionRunGeneration = cancelledToken.generation;
        const errors = [];
        try { disposeClips(); } catch (error) { errors.push(error); }
        try { loadingPresenter.destroy(); } catch (error) { errors.push(error); }
        try { startupJournal?.dispose?.(); } catch (error) { errors.push(error); }
        try { startupReportControl?.destroy(); } catch (error) { errors.push(error); }
        try { loopController?.stop?.(); } catch (error) { errors.push(error); }
        try { screenAwake.stop(); } catch (error) { errors.push(error); }
        try { leaveGuard.dispose(); } catch (error) { errors.push(error); }
        try { ctx.storageHealth?.dispose(); } catch (error) { errors.push(error); }
        if (errors.length > 0) {
          throw new AggregateError(errors, 'Presentation listener teardown failed');
        }
      },
      detachProducers: () => registry.destroy(),
      // The worker lane owns its journal and drains committed writes on close.
      closeSimulation: () => loopController ? loopController.close() : simLaneRuntime.close(),
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => {
        // The leave guard is about to ask the browser "Leave this run?". Every
        // beforeunload handler runs before that prompt, so tearing the runtime
        // down here would strand a pilot who picks Stay on a dead page. When
        // the prompt will show, leave everything running; on a confirmed leave
        // the page dies anyway and the save/telemetry flush listeners (which
        // never consult the guard) still run.
        if (leaveGuard.willPromptOnUnload()) return;
        const receipt = closeRuntime();
        if (receipt.errorCount > 0) {
          console.error('[SpaceFace] runtime teardown completed with errors:', receipt.errors);
        }
        failurePresenter.destroy();
      });
    }

    // Local telemetry sink (privacy-safe, no network): onboarding funnel, balance/career stats,
    // death heatmap. Subscribes to the live bus; mirrored to window.__SF_TELEMETRY__ for dev.
    const telemetry = createTelemetry(bus, state);
    ctx.telemetry = telemetry;
    // PQ-033.03 achievements: a META ledger on the same live bus — never a registry system and never
    // a GameState write, so the deterministic sim cannot see it. It unlocks from real gameplay events
    // on the bus; this is deliberately independent of the environment drain.
    ctx.achievements = installAchievements({ bus, state, telemetry });
    let eventTrace;
    SF_DEBUG_ONLY: if (SF_DEBUG && typeof location !== 'undefined' && /[?&]trace=1(?:&|$)/.test(location.search || '')) {
      eventTrace = createDeterministicEventTrace(bus, state);
    }
    // Apply accessibility settings (colorblind palette, motion/flash, UI scale) on boot + on change/load.
    applyAccessibility(state.settings);
    bus.on('settings:changed', (payload) => {
      applyAccessibility(state.settings);
      if (player && (!payload || payload.persist !== false)) {
        try { writeProfileSettingsToStorage(player, state.settings); }
        catch (error) { player.onWriteError?.(error, { slot: 'settings', quota: isQuotaFailure(error) }); }
      }
    });
    bus.on('save:loaded', () => {
      configureRacingCorridorSession(state, false);
      applyAccessibility(state.settings);
    });
    bus.on('game:started', () => bootMark('game-started'));
    // Ledger D15: the station sheet set used to arrive at first dock, so every screen rendered
    // differently before vs after docking once. Loading it at boot keeps the cascade identical
    // regardless of dock history; stationStyles positions it after the Deckplate sheet, matching
    // the order dock-time injection produced.
    ensureStationStylesheet();
    // PQ-210.07 → ledger A2: the boot route never asks about motion. The old motionAsk screen
    // and firstBootScreenId ask are gone; uiRoot pushes the main menu directly, and the choice
    // (Follow system / Reduced / Full) lives in Settings > Access via recordMotionChoice.

    // If the save system implements newGame(), let it own world setup; else use the skeleton bootstrap.
    // Boot to the MAIN MENU. uiRoot shows it automatically because state.mode === 'menu' (the
    // gameState default). The world is created on New Game (game:new) and restored on Continue
    // (the save system handles game:load and emits save:loaded).
    bus.on('game:new', (opts) => {
      const replayToken = opts?.replayToken;
      if (replayToken != null) {
        // Keep replay authority out of the world boot RPC and later prepared-room claims.
        opts = { ...opts };
        delete opts.replayToken;
      }
      const pressedAt = runTransitionGuard.generation;
      const startNewGameTransition = (transitionToken, preparedOpeningRoom, tokenForLoading) => {
        if (!runTransitionGuard.isCurrent(transitionToken)) return;
        startNewGame(
          state, helpers, bus, registry, runTransitionGuard, transitionToken, opts || {},
          {
            loadingPresenter, preparedOpeningRoom, replayToken: tokenForLoading,
            workerIsUsable: () => !!laneCommandSink() && !simLaneRuntime.runner.isClosed(),
            onOpeningRoomFailure(readPreparedRoom) {
              retryPreparedOpeningRoom = (retryToken) => {
                retryPreparedOpeningRoom = null;
                const room = runTransitionGuard.isCurrent(transitionToken) && readPreparedRoom();
                if (!room) return false;
                const retry = runTransitionGuard.claimNewGame(opts || {});
                if (!retry) return false;
                if (state.render) state.render.admissionRunGeneration = retry.generation;
                startNewGameTransition(retry, room, retryToken);
                return true;
              };
            },
          },
        ).catch((error) => {
          if (!runTransitionGuard.isCurrent(transitionToken)) return;
          runTransitionGuard.releaseLaunch(transitionToken);
          console.error('[SpaceFace] new game startup failed', error);
          const failure = describeGameStartFailure(error);
          failGameStart(
            state, bus, error, failure.text,
            runTransitionGuard, transitionToken, failure,
          );
        }).finally(() => runTransitionGuard.releaseLaunch(transitionToken));
      };
      const startWhenSimLaneReady = () => {
        if (pressedAt !== runTransitionGuard.generation) return;
        const token = runTransitionGuard.claimNewGame(opts || {});
        if (!token) return;
        const intent = resolveRunIntent(state, opts);
        opts = { ...opts, seed: intent.seed };
        if (state.render) state.render.admissionRunGeneration = token.generation;
        simulation.accept(intent);
        retryPreparedOpeningRoom = null;
        bootMark('new-game-pressed');
        const crucible = opts?.crucibleSetup;
        // The intent can reach main before the worker publishes the new run.
        swarmLaunchCheckpoint = crucible?.survivalRuleset === SWARM_RULESET
          ? workerRecoveryCheckpoint(state, null, crucible)
          : null;

        bus.emit('game:loadingProgress', { id: 'sim-worker-ready', progress: .08, ceiling: .12,
          label: 'Waking the flight simulation', detail: 'Readying your ship' });
        if (!runTransitionGuard.isCurrent(token)) return;
        const cancelWait = observeSimLaneReady({
          readyPromise: simulation.readyPromise,
          isClosed: simLaneRuntime.runner.isClosed,
          onReady: () => startNewGameTransition(token, null, replayToken),
          onFail: () => runTransitionGuard.releaseLaunch(token),
        });
        runTransitionGuard.bindWorkerWait(token, cancelWait);
      };
      const saveSystem = registry.get('save');
      if (saveSystem && typeof saveSystem.deferRunTransition === 'function'
        && saveSystem.deferRunTransition(startWhenSimLaneReady)) return;
      startWhenSimLaneReady();
    });

    bus.on('mode:changed', ({ mode, previousMode } = {}) => {
      if (previousMode !== 'flight' || mode === 'flight') return;
      // Worker echoes temporarily replay the old mode during dispatch.
      const load = state.render?.loadSession;
      const requirement = load?.requirement;
      const attempt = requirement?.deferredAttempt();
      queueMicrotask(() => {
        if (state.mode !== 'flight' && state.render?.loadSession === load
            && requirement && load.requirement === requirement && requirement.deferredAttempt() === attempt) {
          requirement.cancelDeferredRelease();
        }
      });
    });
    bus.on('game:exitToMenu', () => {
      state.render?.loadSession?.requirement?.cancelDeferredRelease();
      retryPreparedOpeningRoom = null;
      swarmLaunchCheckpoint = null;
      state.render?.cancelOpeningPresentationHold?.();
      // Returning to the menu also owns outstanding readiness work. Without a new generation,
      // an old Launch/Continue can settle afterward and put the player straight back in flight.
      const cancelledToken = runTransitionGuard.begin('exit-to-menu');
      if (state.render) state.render.admissionRunGeneration = cancelledToken.generation;
      const previousMode = state.mode;
      laneSetMode(state, bus, 'menu');
      if (previousMode !== 'menu') bus.emit('mode:changed', { mode: 'menu', previousMode });
    });

    const closeFailedRuntime = () => {
      const receipt = closeRuntime();
      if (receipt.errorCount > 0) {
        console.error('[SpaceFace] runtime teardown completed with errors:', receipt.errors);
      }
    };
    let workerFailureHandled = false;
    let resumingCheckpoint = false;
    const finishWorkerRestart = () => {
      resumingCheckpoint = false;
      workerRestart.clear();
      failurePresenter.setReconnecting('worker', false);
    };
    const finishPresentedRecovery = () => {
      if (!resumingCheckpoint) return;
      const load = getLoadSession(state.render);
      const { veil, requirement } = load;
      if (state.mode === 'loading' && veil?.liftReason === 'opening-armory') {
        // The reconnect modal traps input. Hand it over as soon as the armory is visible,
        // but keep the retry budget until the replacement worker presents flight.
        failurePresenter.setReconnecting('worker', false);
      } else if (state.mode === 'flight' && veil.liftReason === 'first-draw' && !veil.opaque && !veil.holdsSim
          && requirement?.matchesKey({ generation: state.render.admissionRunGeneration,
            arrival: state.world?.currentSectorId, contextEpoch: state.contextRestoreSeq })
          && requirement.verdict().kind === 'ready') finishWorkerRestart();
    };
    bus.on('ui:loadingHidden', finishPresentedRecovery);
    bus.on('ui:loadingHoldReleased', finishPresentedRecovery);
    bus.on('game:exitToMenu', () => { resumingCheckpoint = false; });
    const recoverWorkerFailure = (failure) => {
      if (workerFailureHandled || workerRestart.reloading) return;
      workerFailureHandled = true;
      const checkpoint = workerRestart.pending?.checkpoint ?? swarmLaunchCheckpoint ?? workerRecoveryCheckpoint(state, recoverySlot());
      failurePresenter.setReconnecting('worker', true);
      closeFailedRuntime();
      presentWorkerRestartFailure({ presenter: failurePresenter, session: workerRestart, failure, checkpoint });
    };
    const recoverRuntimeFailure = (failure) => {
      if (workerRestart.pending) { recoverWorkerFailure(failure); return; }
      closeFailedRuntime();
      failurePresenter.show(failure);
    };
    bus.on('game:startFailed', () => {
      // Let Retry present the recovered flight before retiring its budget.
      if (resumingCheckpoint) failurePresenter.setReconnecting('worker', false);
      if (!simLaneRuntime.runner.isClosed()) swarmLaunchCheckpoint = null;
    });
    const slowFrameOffer = installSlowFrameOffer({ state, bus });
    if (slowFrameOffer) registerToastAction(SLOW_OFFER_ACTION_ID, () => slowFrameOffer.accept());
    // Route through the presenter, not a direct DOM toggle: it owns the overlay's lifecycle —
    // on hide it also stops and destroys the boot artwork's worker/WebGL2 context, which
    // otherwise kept rendering into the hidden canvas for the rest of the session.
    emitBootProgress({ id: 'boot-menu', progress: .96, ceiling: .997,
      label: 'Opening the command deck', detail: 'All systems online' });
    // Keep the boot loading overlay up until the title screen is actually on the stack when
    // booting into menu mode — lifting earlier exposes empty space / a blank HUD before mainMenu mounts.
    const uiSys = registry.get('ui');
    if (state.mode === 'menu' && uiSys?.screenManager && !uiSys.screenManager.isOpen?.()) {
      const waitDeadline = nowMs() + 5000;
      while (state.mode === 'menu' && !uiSys.screenManager.isOpen?.() && nowMs() < waitDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      if (state.mode === 'menu' && !uiSys.screenManager.isOpen?.()) {
        noteLoadTimerExpired('boot-menu', { wait: 'mount' }, 5000);
        throw new Error('The command deck did not open.');
      }
    }
    await afterPresent({ required: true });
    bootMark('title-paint');
    if (handoff) {
      // The title chunk already lifted the veil, marked the title visible and interactive and started
      // the dwell runner; a veil the player raised since belongs to the press that raised it.
      titleInteractive = true;
    } else if (state.mode === 'menu') {
      loadingPresenter.hide();
      bootMark('title-visible');
      // The first screen root actually on the page is the player's real "title usable"
      // point — the shell can lift a beat before uiRoot pushes it, so poll the DOM.
      markTitleInteractiveWhenScreenMounts();
    }
    // The title dwell runner (src/render/titleDwellRunner.js) is the one scheduler for title-time
    // warm work: 4 ms of measured main-thread work per presented frame, debited from the shared
    // paced-spend ledger. The canvas-texture store's PNG encodes are its first lane: one queued
    // texture per tick, and only where a player cannot feel it (canvasDrainAllowed: title after
    // it is interactive, a station/docked screen, or pause; never loading, never flight).
    const dwellRunner = getTitleDwellRunner();
    // Whatever the title had not finished when Play was pressed finishes behind the veil: each
    // handed-over item becomes a hard gate the reveal waits on, exempt from the drain caps.
    // A click at any moment of boot is legal, but no admission gate may wait on a dead lane:
    // when the sim lane fails, every pending hard gate rejects at once and the veil shows the
    // existing load-error screen with the reason instead of hanging behind the dead source.
    bus.on('sim:laneFailed', ({ error, site } = {}) => {
      const message = error || 'The flight simulation stopped responding.';
      if (simulation.readyOk && !startRecovery.hasIntent()) {
        queueMicrotask(() => recoverWorkerFailure({ message, site, tick: state.tick, simTime: state.simTime }));
      }
      failPendingHardAdmissionGates(state.render, new Error('simulation lane failed: ' + message));
    });
    setTitleHandOverSink((items) => {
      for (const item of items) {
        if (item && typeof item.finish === 'function') registerHardAdmissionGate(state.render, `title:${item.id || 'item'}`, Promise.resolve().then(() => item.finish()));
      }
    });
    dwellRunner.registerLane(createCanvasDrainLane({
      pending: canvasTextureStoreRunnablePending,
      drainOne: drainCanvasTextureStep,
      allowed: () => canvasDrainAllowed(state.mode, state.mode === 'loading', state.ui?.docked === true, titleInteractive),
    }));
    setCanvasTextureQueuedListener(() => dwellRunner.wake());
    // Every other self-scheduling title-time warmer hands its next slice to the runner while the
    // dwell runs (the shared background dispatcher, star prep, the floor-mark bake slicer, the type
    // governor's hidden backlog); outside the dwell each posts exactly as before.
    const dwellTasks = createTaskIntakeLane({ runner: dwellRunner, now: () => performance.now() });
    dwellRunner.registerLane(dwellTasks.lane);
    setBackgroundIntake(dwellTasks.intake);
    setStarPrepIntake(dwellTasks.intake);
    setFloorMarksIdleIntake(dwellTasks.intake);
    setHiddenBacklogIntake(dwellTasks.intake);
    for (const evt of ['mode:changed', 'ui:screenTop', 'dock:docked', 'dock:undocked']) bus.on(evt, () => dwellRunner.wake());

    // Claim the title's pending callback. The same host survives a worker replacement.
    const startPresentation = () => startLoop(state, registry, {
      bus,
      frameHost,
      presentationJournal: simLaneRuntime.journal,
      simulationRunner: simLaneRuntime.runner,
      onPresented() {
        slowFrameOffer?.onPresented();
        noteFlightFrameMarks(state);
        finishPresentedRecovery();
      },
      onGraphicsRecoveryChanged: (held) => failurePresenter.setReconnecting('graphics', held),
      // failLane already signalled recovery. The stopped loop must not
      // overwrite the player's Retry/Back choice with an automatic reload.
      onPresentationFailure: recoverRuntimeFailure,
    });
    loopController = startPresentation();
    // A frame on a failed lane stops its presentation runner. Reattach only
    // that stopped loop, keeping the same registry, controls and GPU context.
    restartPresentation = () => {
      if (loopController.getDiagnostics().destroyed) loopController = startPresentation();
    };
    ctx.simStep = () => loopController.stepOnce();
    bootMark('loop-started');
    const loopDebug = {
      getDiagnostics: () => loopController.getDiagnostics(),
      getPresentationFrame: () => loopController.getPresentationFrame?.(),
      getLifecycleState: () => loopController.getLifecycleState(),
      isSuspended: () => loopController.isSuspended(),
      simStep: () => loopController.stepOnce(),
    };
    SF_DEBUG_ONLY: if (SF_DEBUG) window.SF = Object.assign(window.SF || {}, {
      state, bus, registry, ctx, helpers, timeEffects, THREE, telemetry, eventTrace, loop: loopDebug,
      simLaneDiag: simLaneRuntime.runner.getDiagnostics,
      laneRpc,
    });
    // The title route must become usable promptly. Heavy shader/asset warmup is sector-scoped in
    // renderer.js once a run exists; running the all-archetype precompile here competes with the
    // New Game authored-visual queue and can strand Launch in loading on software WebGL.
    getLoadSession(state.render).promises.pipelinePrecompile = Promise.resolve({ skipped: true, reason: 'deferred until first sector' });
    // Title-dwell warm (LOAD-TIME-1): the opening sector cook pays a first-use
    // program compile for every pipeline the first scene draws (~460 ms each on
    // hardware GL; a full CPU shader build under SwiftShader, which is what the
    // headless probe and low-end machines actually run). A large share of that
    // set is sector-independent — authored canopy/opaque variants, rock PBR,
    // weapon + beam, and the VFX salvo families. Compile that global set during
    // menu dwell, off-scene, paced per pipeline family; the keepalive root
    // retains the programs so the cook's exact-scene compile hits the program
    // cache instead of re-linking under the loading veil. Never awaited and
    // never gates anything; the task-queue yield between bursts keeps input and
    // menu paint live on software GL, where a link is a synchronous CPU stretch.
    // Play hands unfinished work to the opening cook. Both use the graph target.
    if (state.render?.renderer && state.render.scene && state.render.camera) {
      const warmOwner = state.render;
      // Two dwell lanes share one job shape: the global program set, and the Adventure opening sector's
      // ship and station probes (src/render/titlePipelineWarm.js owns the lanes and their order).
      const warmLanes = registerTitleWarmLanes({
        runner: dwellRunner,
        now: () => performance.now(),
        isLive: () => state.mode === 'menu' && state.render === warmOwner,
        gpu: warmOwner,
        registry,
        loadPrecompile: () => import('./render/precompile.js'),
        bootMark,
      });
      bus.on('mode:changed', ({ mode } = {}) => {
        if (mode === 'menu') warmLanes.reoffer();
        else if (mode === 'flight') warmLanes.release();
      });
      bus.on('game:startFailed', () => warmLanes.reoffer());
    }
    // A player who dives into a route and returns still earns the warm: every menu re-entry
    // re-offers it (the module dedupes a compiled set and a rejected run clears its cache entry).
    bus.on('mode:changed', ({ mode } = {}) => {
      if (mode === 'menu' && titleInteractive) { dwellRunner.reset(); dwellRunner.start(); }
      // Leaving the title (Play) stops the dwell lanes; what they did not finish goes to the veil.
      else if (mode && mode !== 'menu') dwellRunner.abortAndHandOver();
    });
    // Door intent from the title (focus, debounced hover, Setup) re-aims what is prepared first.
    bus.on('ui:titleDoorIntent', ({ door, source } = {}) => dwellRunner.focusDoor(door, { source }));
    // Continue (and a load from the Load screen) starts a run: the dwell stops, unfinished work goes to the veil.
    bus.on('game:load', () => { dwellRunner.abortAndHandOver(); });
    // A run that failed to start leaves the player on the title: the dwell begins again.
    bus.on('game:startFailed', () => {
      dwellRunner.reset();
      if (titleInteractive && state.mode === 'menu') dwellRunner.start();
    });

    // expose for debugging and the dev observe loop (dev/browser only — stripped from packaged builds)
    SF_DEBUG_ONLY: if (SF_DEBUG) {
      window.SF = Object.assign(window.SF || {}, {
        state, bus, registry, ctx, helpers, timeEffects, THREE, telemetry, eventTrace, loop: loopDebug,
      });
      // Expose the game's OWN authored-visual readiness contract to acceptance harnesses.
      // Without this a harness cannot ask "are the visuals that matter ready?" and is forced to
      // reinvent the check from entity internals — which is exactly how the professional-travel
      // route came to demand `ships.every(authoredAssetState === 'authored')`, a condition the
      // engine deliberately never satisfies (distant NPCs stay dormant by design, pinned by
      // test/asset-npc-authored-binding.test.mjs). Publishing the real contract is what stops
      // that divergence recurring: harnesses consume this, they do not re-derive it.
      window.SF.authoredVisualReadiness = () => authoredVisualReadiness(state);
      // PQ-172.00: user content packs validated+merged at module-eval time — the settings
      // Gameplay tab is the player-facing list; this is the probe/diagnostic surface.
      window.SF.userMods = { list: listUserMods, dir: userContentDirLabel() };
      // Phase 4 test-only live-route stepping bridge. Dynamic import lives inside SF_DEBUG_ONLY so
      // production dropLabels strips the call and the bridge module never enters build/web.
      import('./testing/lab/liveRouteBridge.js').then((mod) => {
        try {
          window.SF.labBridge = mod.installLiveRouteBridge(window.SF);
        } catch (err) {
          console.error('[SpaceFace] labBridge install failed', err);
        }
      }).catch((err) => console.error('[SpaceFace] labBridge import failed', err));
      // Comprehensive performance tools bootstrap (stats-gl, spector.js, renderer.info).
      import('./testing/perf/perfToolsBootstrap.js').then((mod) => {
        try {
          mod.bootstrapPerfTools(window.SF);
        } catch (err) {
          console.error('[SpaceFace] perfToolsBootstrap install failed', err);
        }
      }).catch((err) => console.error('[SpaceFace] perfToolsBootstrap import failed', err));
      console.log('[SpaceFace] booted -> main menu.');
      if (hasUserContent()) {
        const mods = listUserMods();
        const loaded = mods.filter((m) => m.status !== 'rejected' && m.status !== 'invalid').length;
        const refused = mods.length - loaded;
        console.log('[SpaceFace] user content: %d pack(s) from %s%s', mods.length,
          userContentDirLabel() || '(mounted dir)', refused ? ` (${refused} with refusals)` : '');
      }
    }

    // Dev-only ship turntable preview: ?dev=shippreview renders every hull × tier into .devshots/
    // for visual verification. Requires the render system to be initialized, so we wait a frame.
    SF_DEBUG_ONLY: if (SF_DEBUG && typeof location !== 'undefined' && new URLSearchParams(location.search).get('dev') === 'shippreview') {
      const { runShipPreview } = await import('./render/shipPreview.js');
      // ensure the render system has registered its scene/renderer handles on state.render
      setTimeout(() => { runShipPreview({ state, registry, THREE }).catch((e) => console.error('[shipPreview]', e)); }, 500);
    }
    // Dev-only fleet look harness: ?dev=fleetlook exposes window.SF_fleetLook (scripts/fleet-look.mjs).
    SF_DEBUG_ONLY: if (SF_DEBUG && typeof location !== 'undefined' && new URLSearchParams(location.search).get('dev') === 'fleetlook') {
      const { installFleetLook } = await import('./render/fleetLook.js');
      setTimeout(() => { try { installFleetLook({ state, registry, THREE }); } catch (e) { console.error('[fleetLook]', e); } }, 500);
    }
    // Dev-only single-frame Kestrel hero capture: ?dev=shipshot renders the player Kestrel once (no
    // rAF loop, so it's robust under headless Chrome) and POSTs kestrel_hero_live.jpg to /__shot.
    SF_DEBUG_ONLY: if (SF_DEBUG && typeof location !== 'undefined' && new URLSearchParams(location.search).get('dev') === 'shipshot') {
      const { runShipShot } = await import('./render/shipShot.js');
      setTimeout(() => { runShipShot({ state, registry, THREE }).catch((e) => console.error('[shipShot]', e)); }, 500);
    }
    // Dev-only asteroid-interior LOOK LAB: renders the drill/works cutaway in the real 3D engine to
    // judge congruence vs the flat Canvas2D playfield. Exposed as a callable so a capture harness can
    // start a run first (for the baked nebula env), and auto-run on ?dev=astlab for hand inspection.
    SF_DEBUG_ONLY: if (SF_DEBUG) {
      window.SF = Object.assign(window.SF || {}, {
        runAsteroidLab: () => import('./render/asteroidInteriorPreview.js')
          .then((m) => m.runAsteroidInteriorLab({ state })).catch((e) => { console.error('[astlab]', e); return null; }),
      });
      if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('dev') === 'astlab') {
        setTimeout(() => { window.SF.runAsteroidLab(); }, 800);
      }
    }
    // Dev-only DIRECT SCREEN ROUTE, for the look-first UI loop (docs/UI_VISUAL_ITERATION.md):
    //   ?dev=screen:pause              boot a deterministic session, open the pause screen
    //   ?dev=screen:settings,saveLoad  open a stack, in order
    //   ?dev=screen:pause&devseed=47   pin the run seed (the repo's canonical fixture seed)
    //   ?dev=screen:mainMenu           no session at all; just raise the meta screen
    // Reloading re-runs it, so "open it, click every control, look, fix, reload" costs one page
    // load instead of a scripted capture boot. That cheapness is the point: a screen should be as
    // easy to look at as a web page, because the failure this route exists to prevent is an agent
    // restyling a screen it never actually looked at.
    SF_DEBUG_ONLY: if (SF_DEBUG && typeof location !== 'undefined') {
      const devQuery = new URLSearchParams(location.search);
      const devRoute = devQuery.get('dev') || '';
      if (devRoute.startsWith('screen:')) {
        console.log('[SpaceFace] dev screen route armed:', devRoute);
        const wantedScreens = devRoute.slice('screen:'.length)
          .split(',').map((value) => value.trim()).filter(Boolean);
        const devSeed = Number(devQuery.get('devseed'));
        const wantsWorld = wantedScreens.some((id) => id !== 'mainMenu' && id !== 'title');
        const opened = new Set();
        const logFailure = () => {
          const ui = registry.get('ui');
          console.error('[SpaceFace] dev screen route could not open:',
            wantedScreens.filter((id) => !opened.has(id)).join(', '),
            '| ui entry keys:', ui ? Object.keys(ui).slice(0, 12).join(',') : 'none');
        };
        // uiRoot owns screen navigation (`ui:pushScreen` → screenManager.pushScreen), and the
        // fixtures use exactly this event. The manager is only a fallback for a boot that lands
        // before uiRoot has bound its listeners.
        const attemptOpen = (attempt = 0) => {
          if (attempt === 0) console.log('[SpaceFace] dev screen route: opening', wantedScreens.join(', '));
          for (const id of wantedScreens) {
            if (!opened.has(id)) bus.emit('ui:pushScreen', { id, source: 'dev-screen-route' });
          }
          setTimeout(() => {
            for (const id of wantedScreens) {
              if (document.querySelector(`[data-screen="${id}"]`)) opened.add(id);
            }
            if (wantedScreens.every((id) => opened.has(id))) { console.log('[SpaceFace] dev screen route: open', [...opened].join(', ')); return; }
            if (attempt === 0) {
              const ui = registry.get('ui');
              const manager = ui && (ui.screenManager || ui.manager);
              if (manager && typeof manager.pushScreen === 'function') {
                for (const id of wantedScreens) {
                  if (opened.has(id)) continue;
                  try { manager.pushScreen(id); } catch (error) { console.error('[SpaceFace] dev screen open failed:', id, error); }
                }
              }
            }
            if (attempt >= 3) { logFailure(); return; }
            attemptOpen(attempt + 1);
          }, 1100);
        };
        let devTicks = 0;
        const reachWantedScreen = () => {
          devTicks += 1;
          if (!wantsWorld) { attemptOpen(); return; }
          if (state.mode === 'flight' || state.mode === 'paused') {
            // One presented frame of the held world before the screen stands on it.
            setTimeout(() => attemptOpen(), 700);
            return;
          }
          if (devTicks < 2400) setTimeout(reachWantedScreen, 100); // ~4 min, then the log speaks
          else console.error('[SpaceFace] dev screen route gave up waiting for a run: mode =', state.mode);
        };
        setTimeout(async () => {
          // Startup has no wall budgets: an inspection route on a slow or software-GL host simply
          // waits for its work, and the load stall watch fails a launch that stops moving.
          // &devsetup=<sandbox preset id> launches through the harness's own pipeline instead of
          // a bare game:new — so `?dev=screen:drill&devsetup=drill` boots a real drill session
          // (asteroid + session + screen open) rather than a screen that pops for lack of one.
          const devSetupId = devQuery.get('devsetup') || '';
          let launched = false;
          if (wantsWorld && devSetupId) {
            try {
              const { SCENARIO_PRESETS, requestSandboxGame } = await import('./ui/sandbox/sandboxSetup.js');
              const preset = SCENARIO_PRESETS.find((p) => p.id === devSetupId);
              if (preset) { requestSandboxGame(bus, preset.config); launched = true; }
              else console.error('[SpaceFace] dev screen route: unknown devsetup', devSetupId);
            } catch (err) { console.error('[SpaceFace] devsetup launch failed:', err); }
          }
          if (wantsWorld && !launched) {
            bus.emit('game:new', Number.isFinite(devSeed) && devSeed > 0 ? { seed: devSeed } : {});
          }
          reachWantedScreen();
        }, 300);
      }
    }
    // Dev-only Swarm round jump (G17-01): `?swarmRound=N` skips the title and launches a
    // Swarm run whose first wave is round N — the workbench route builders use to see round
    // 20+ without playing twenty rounds. `?swarmArena=<id or door name>` picks the room; the
    // run rides the real SWARM-04 checkpoint seam, so the opening armory is funded by the
    // checkpoint purse a player-earned mid-ladder start would pay. Absent: nothing happens.
    SF_DEBUG_ONLY: if (SF_DEBUG && !recoveryBoot && typeof location !== 'undefined'
      && new URLSearchParams(location.search).has('swarmRound')) {
      const devSwarmQuery = new URLSearchParams(location.search);
      const { swarmStartAtRound, swarmArcadeSeedFor } = await import('./data/swarmLadder.js');
      const {
        crucibleSetupFor, crucibleHullSetupFor, requestCrucibleRun, crucibleArenaIdForName, freshSeed,
        CRUCIBLE_DEFAULT_STARTER_ID, CRUCIBLE_ARENA_ID,
      } = await import('./ui/crucibleLaunch.js');
      const { SWARM_RULESET } = await import('./data/swarmMode.js');
      const start = swarmStartAtRound(devSwarmQuery.get('swarmRound'));
      const arenaId = crucibleArenaIdForName(devSwarmQuery.get('swarmArena')) || CRUCIBLE_ARENA_ID;
      // `?swarmHull=<ship id>` flies that hull (bare, armory kit) so a probe can reproduce a
      // report made in a specific ship; absent, the default starter flies.
      const devSwarmHull = devSwarmQuery.get('swarmHull');
      const devSwarmArgs = {
        seed: swarmArcadeSeedFor(arenaId) || freshSeed(),
        arenaId,
        ruleset: SWARM_RULESET,
        startWave: start.startWave,
      };
      const setup = devSwarmHull
        ? crucibleHullSetupFor({ hullId: devSwarmHull, ...devSwarmArgs })
        : crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, ...devSwarmArgs });
      if (!setup.ok) {
        console.error('[SpaceFace] dev swarm route: setup invalid',
          (setup.issues || []).map((issue) => `${issue.path}: ${issue.message}`).join('; '));
      } else {
        console.log(`[SpaceFace] dev swarm route armed: round ${start.startWave} in ${arenaId} (checkpoint purse ${start.purse})`);
        // The checkpoint start lands in the opening armory, but crucibleDraft is a deferred-wave
        // screen: launching before registration settles strands the draft phase on an "unknown
        // screen" warning. Wait for the same uiRoot registry the ordinary door rides, then fire.
        let waited = 0;
        const launchWhenArmoryKnown = () => {
          const ui = registry.get('ui');
          const manager = ui && (ui.screenManager || ui.manager);
          if (manager && typeof manager.hasScreen === 'function' && manager.hasScreen('crucibleDraft')) {
            requestCrucibleRun(bus, setup, SWARM_RULESET);
            return;
          }
          waited += 1;
          if (waited < 1200) setTimeout(launchWhenArmoryKnown, 100); // ~2 min, then the log speaks
          else console.error('[SpaceFace] dev swarm route gave up waiting for the crucibleDraft screen to register');
        };
        setTimeout(launchWhenArmoryKnown, 300);
      }
    }
    // Dev-only Adventure sector jump (G17-02): `?sector=<id>` skips the title and launches a
    // fresh Adventure game with the default seed (or `?seed=N`), placing the player in sector `<id>`
    // at that sector's normal arrival point, in flight. `?shot=1` sets window.__sfShotReady = true
    // after the sector finishes loading and 3 s of simulation have passed.
    SF_DEBUG_ONLY: if (SF_DEBUG && typeof location !== 'undefined'
      && new URLSearchParams(location.search).has('sector')) {
      await applyDevSectorJump({
        searchParams: new URLSearchParams(location.search),
        state,
        bus,
        registry,
      });
    }
    // A press made before the game could answer (Continue, New Game) is answered now that every
    // listener exists; screen presses were never lost: mainMenu waits for the screen to register.
    if (handoff) handoff.replaySettingsEdits(handoff.takeSettingsEdits(), laneWriteSetting);
    publishChosenGraphicsProfile(state, bus, {
      videoBeforeFirstRunChoice,
      onProfileRestored(settings) {
        for (const [key, value] of Object.entries(settings)) laneWriteSetting(state, 'settings.' + key, value);
        for (const section of ['audio', 'video']) {
          bus.emit('settings:changed', { section, key: null, persist: false, source: 'profile-sync' });
        }
      },
    });
    if (recoveryBoot) {
      handoff?.takeIntents();
      if (workerFailureHandled) return;
      const checkpoint = recoveryBoot.checkpoint;
      if (checkpoint?.load || checkpoint?.slot) {
        resumingCheckpoint = true;
        bus.emit('game:load', checkpoint.load ?? { slot: checkpoint.slot });
      } else if (checkpoint?.newGame && typeof checkpoint.newGame === 'object') {
        if (checkpoint.newGame.crucibleSetup && !uiSys?.screenManager?.hasScreen('crucibleDraft')) {
          await uiSys?._screenRegistrationPromise;
        }
        if (workerFailureHandled) return;
        resumingCheckpoint = true;
        bus.emit('game:new', checkpoint.newGame);
      } else if (Number.isFinite(checkpoint?.swarmSeed)) {
        // Unlike a title click, recovery can launch before the deferred armory registers.
        if (!uiSys?.screenManager?.hasScreen('crucibleDraft')) await uiSys?._screenRegistrationPromise;
        if (workerFailureHandled) return;
        resumingCheckpoint = true;
        if (!uiSys?.screenManager?.hasScreen('crucibleDraft')
          || !await requestSwarmWorkerRestart(bus, checkpoint, () => !workerFailureHandled)) {
          recoverWorkerFailure(new Error('Swarm could not restart at the opening armory.'));
        }
      } else finishWorkerRestart();
    } else if (handoff) handoff.replayIntents(handoff.takeIntents());
  } catch (err) {
    frameHost?.stop();
    pageSimHost.dispose();
    showBootError(err, workerRestart);
  }
}

// The paced work queue has a timer fallback. Publication needs an actual
// frame and must recheck ownership after the wait, even on a hidden tab.
function nextRunFrame({ isCurrent, signal }) {
  if (!isCurrent() || signal?.aborted) return Promise.resolve(null);
  return new Promise(resolve => {
    const abort = () => { cancelAnimationFrame(ticket); resolve(null); };
    const ticket = requestAnimationFrame(() => {
      signal?.removeEventListener('abort', abort);
      resolve(isCurrent() && !signal?.aborted ? true : null);
    });
    signal?.addEventListener('abort', abort, { once: true });
  });
}

async function startNewGame(state, helpers, bus, registry, runTransitionGuard, transitionToken, opts, {
  loadingPresenter, preparedOpeningRoom, replayToken, workerIsUsable, onOpeningRoomFailure,
}) {
  // The dynamic authority's world construction (the channel already compiled Rapier) is CPU
  // work with no dependency on authored assets or the GPU cook. Kicked at scenePrepared it
  // overlaps the whole readiness chain instead of sitting as a serial stage at the end;
  // waitForPhysics below still gates flight on the same promise.
  let physicsPrep = null;
  let ruckusWarmPrep = null;
  let newGamePlus = null;
  let acceptedOpeningRoom = preparedOpeningRoom;
  let roomAdmitted = false;
  // A prepared armory Retry reuses its previously admitted turn. The
  // subsequent correlated physicsPrep confirms the new loading generation.
  let launchRoster = preparedOpeningRoom?.publication;
  if (laneCommandSink() && !pageSimHost.bindRun(runTransitionGuard, transitionToken, {
    state, bus, kind: 'new-game', source: opts.crucibleLaunch ? 'crucible' : 'adventure',
    readWorld: () => ({
      roster: launchRoster, session: state.render.loadSession,
      preparedRetry: !!preparedOpeningRoom && !!liveOpeningRoom(),
    }),
  })) throw new Error('Launch worker retired');
  const isCurrent = () => runTransitionGuard.isCurrent(transitionToken);
  let enteringFlight = false;
  const yieldForPresentation = () => {
    const wait = { required: true, isCurrent, signal: state.render?.loadSession?.signal };
    return enteringFlight ? nextRunFrame(wait) : afterPresent(wait);
  };
  const liveOpeningRoom = () => {
    const room = acceptedOpeningRoom;
    const player = state.entities.get(state.playerId);
    const run = state.run;
    return !roomAdmitted && room && workerIsUsable() && player?.alive && player.id === room.playerId
      && player.occupantGeneration === room.occupantGeneration && state.simTime === room.simTime
      && run?.kind === 'survival' && run.ruleset === SWARM_RULESET && run.phase === 'draft'
      && run.seed === room.seed && run.wave === room.wave ? room : null;
  };
  const result = await runNewGameStartTransition({
    guard: runTransitionGuard,
    token: transitionToken,
    async prepareRun() {
      // The veil goes up before the roster clear: a populated sector's entity:destroyed fan-out
      // is a multi-hundred-ms stretch, and it must not brick on the previous screen.
      enterLoadingMode(state, bus, replayToken);
      if (preparedOpeningRoom) {
        // A graphics Retry gets a new admission generation over the same fitted player.
        // Await the queued loading mode on its owning lane before invoking any room gates.
        physicsPrep = laneRpc('physicsPrep', {
          launchGeneration: transitionToken.generation,
          playerGeneration: preparedOpeningRoom.occupantGeneration,
        });
        await physicsPrep;
        if (!isCurrent()) return;
        if (!liveOpeningRoom() || state.mode !== 'loading') {
          throw new GameStartReadinessError('OPENING_ROOM_UNAVAILABLE', 'preparing-run',
            'The prepared Swarm room no longer has its original flight authority.');
        }
        return;
      }
      newGamePlus = await resolveNewGamePlusOverlay(registry, opts);
      // Adventure keeps the authored Ceres actor ready for hard and continuous sector entry.
      // A standalone Crucible run cannot enter Ceres and does not request RU-7's four payloads.
      // The New Game screen already kicked this warm when it opened; the kick here only covers
      // entries that skip that screen. It is awaited in the last readiness gate, not serially
      // before the worker boot rpc — the decode and template build overlap the whole cook.
      if (requiresRuckusWarmForNewGame(opts)) ruckusWarmPrep = warmRuckusModel();
      if (laneCommandSink()) {
        // Whole-sim-worker lane: the boot's sim mutations replay inside the worker's directive
        // window as one correlated rpc; its ack resolves after the physics-prep promise the
        // boot kicked settles, so waitForPhysics below still gates on the same work.
        physicsPrep = laneRpc('newGameBoot', {
          launchGeneration: transitionToken.generation,
          opts: opts || {},
          newGamePlus: newGamePlus || null,
        });
        const bootResult = (await physicsPrep)?.result;
        // Registry init has completed for the accepted intent.
        writeBootMark('sf:boot:new-game-boot');
        if (!isCurrent()) return;
        requireLaunchPublication(state, transitionToken, bootResult);
        launchRoster = bootResult.publication;
        // state.ui is main-owned — the boot's reset ran against the worker's
        // copy, so replay the same ui write here or the menu screens pinned on
        // screenStack would hold shouldFreezeFlightSubmit open forever.
        resetRunUiState(state);
        const run = state.run;
        const prepared = bootResult.crucible;
        const startWave = Number.isInteger(run?.telemetry?.startWave) ? run.telemetry.startWave : 1;
        const draft = state.survivalDraftPublic;
        const player = state.entities.get(state.playerId);
        const hull = state.player.ownedShips?.[state.player.activeShipIndex];
        if (prepared?.ok && prepared.phase === 'draft' && hull?.defId === prepared.hullId
            && player?.alive && player.id === prepared.playerId
            && run?.kind === 'survival' && run.ruleset === SWARM_RULESET && run.phase === 'draft'
            && run.wave === startWave - 1 && Number.isFinite(run.credits)
            && draft?.wave === run.wave && draft.offers?.length) {
          await loadingPresenter.reviewOpeningArmory({ wave: run.wave, isCurrent });
          if (!isCurrent()) return;
          // A review that ends unanswered (a real hang, already skipped to the current loadout) never
          // fails the start: the launch goes on with whatever fit the player has.
          const fittedPlayer = state.entities.get(state.playerId);
          acceptedOpeningRoom = { publication: launchRoster, playerId: fittedPlayer?.id, occupantGeneration: fittedPlayer?.occupantGeneration,
            simTime: state.simTime, seed: run.seed, wave: run.wave };
        }
        return;
      }
      const bootResult = await runNewGameSimBoot({
        state, helpers, bus, registry, opts: opts || {}, newGamePlus,
        isCurrent,
        yieldForPresentation,
        onPhysicsPrep: (prep) => { physicsPrep = prep; },
      });
      if (!bootResult || bootResult.aborted) return;
    },
    discardRun() {
      if (liveOpeningRoom()) {
        onOpeningRoomFailure(liveOpeningRoom);
        return true;
      }
      return discardPreparedNewGameScene(state, bus, runTransitionGuard, transitionToken);
    },
    waitForLibrary: () => withLoadingGatePulse(
      bus, runTransitionGuard, transitionToken, 'new-game',
      'authored-library', 0.25, 'Loading the ships',
      (elapsed) => (elapsed > 8000 ? 'Still loading the ships' : 'Bringing the ships in for the first flight'),
      () => {
        Promise.resolve(state.render?.beginOpeningLoadingAdmission?.()).catch(() => {});
        return waitForAuthoredPartLibrary(state);
      },
    ),
    waitForVisuals: () => withLoadingGatePulse(
      bus, runTransitionGuard, transitionToken, 'new-game',
      'authored-visuals', 0.5, 'Building the opening scene',
      () => {
        const readiness = authoredCriticalVisualReadiness(state);
        const pending = readiness && Array.isArray(readiness.openingPending)
          ? readiness.openingPending.length
          : 0;
        return pending > 0
          ? `Placing ships and stations — ${pending} still staging`
          : 'Placing ships and stations before you arrive';
      },
      () => waitForInitialAuthoredVisualsWithRetry(state, isCurrent),
    ),
    // This includes GPU residency. Continue joins the same renderer-owned preparation.
    waitForWarmup: () => withLoadingGatePulse(
      bus, runTransitionGuard, transitionToken, 'new-game',
      'render-pipelines', 0.78, 'Preparing the visuals',
      (elapsed) => (elapsed > 8000 ? 'Still preparing the visuals' : 'Linking the first-flight render pipelines'),
      () => waitForRequiredOpeningPicture(state, () => runTransitionGuard.isCurrent(transitionToken)),
    ),
    waitForPhysics: () => withLoadingGatePulse(
      bus, runTransitionGuard, transitionToken, 'new-game',
      'physics-authority', 0.94, 'Preparing flight dynamics',
      (elapsed) => (elapsed > 8000 ? 'Still preparing flight dynamics' : 'Waking the flight authority'),
      async () => {
        // The RU-7 warm started when the New Game screen opened; flight hand-over is the one
        // place its completion is required, so this last gate joins it before the physics await.
        if (ruckusWarmPrep) {
          try { await ruckusWarmPrep; }
          catch (error) { console.warn('[startup] RU-7 warm failed', error); }
          ruckusWarmPrep = null;
        }
        if (!physicsPrep) {
          const physicsSystem = registry.get('physics');
          if (!physicsSystem || typeof physicsSystem.prepareBackend !== 'function') return true;
          physicsPrep = Promise.resolve()
            .then(() => physicsSystem.prepareBackend(state, { reset: true }));
        }
        try {
          // The owner's own init failure rejects here; a wedge anywhere else is the load stall
          // watch's business. No second wall race.
          return await physicsPrep;
        } catch (error) {
          console.warn('[startup] physics backend preparation failed', error);
          return false;
        }
      },
    ),
    readPackageAdmission: () => (state.render && getLoadSession(state.render).census.requiredPackageAdmission) || null,
    awaitSettledPackageAdmission: () => settleRequiredPackageAdmission(state),
    reportProgress: (stage) => {
      enteringFlight = stage?.id === 'entering-flight';
      bootMark(`stage:${stage && stage.id || 'unknown'}`, stage && stage.label);
      if (stage && stage.id === 'authored-library') bootMark('world-built');
      bus.emit('game:loadingProgress', {
        ...stage,
        detail: loadingDetailForStage(stage),
        transition: 'new-game',
        ...(preparedOpeningRoom ? { destination: 'Crucible' } : {}),
      });
    },
    yieldForPresentation,
    enterFlight() {
      roomAdmitted = true;
      enterFlightMode(state, bus, { runTransitionGuard, transitionToken });
      if (!runTransitionGuard.isCurrent(transitionToken)) return;
      // Worker lane: the receipt is generated inside the worker — the newGameBoot
      // rpc stages the payload and the post-boot 'flight' mode apply emits
      // game:started once on the worker bus; the bridge replays it back so
      // main-side subscribers fire exactly once. A local emit here would
      // double-fire them. (Stage-9 remediation: forwarding the main emit used
      // to replay the receipt into restore windows and double-seed the world.)
      if (!laneCommandSink()) bus.emit('game:started', { newGamePlus });
      SF_DEBUG_ONLY: if (SF_DEBUG) console.log('[SpaceFace] new game started. entities=%d', state.entityList.length);
    },
  });
  if (result?.stale && isCurrent()) throw launchHandOverError(pageSimHost.launchRefusal(transitionToken));
  return result;
}

async function waitForRequiredOpeningPicture(state, isActive) {
  try {
    return await waitForOpeningFirstPictureWithSingleOwnerRetry(state, {
      isActive,
      isTransitionCurrent: isActive,
    });
  } catch (cause) {
    const error = new GameStartReadinessError('GPU_RESIDENCY_UNAVAILABLE', 'gpu-resources',
      cause?.message || 'The opening picture could not be prepared. Retry Launch.');
    error.cause = cause;
    throw error;
  }
}

function discardPreparedNewGameScene(state, bus, runTransitionGuard, transitionToken) {
  if (!runTransitionGuard.isCurrent(transitionToken)) return false;
  if (laneCommandSink()) {
    // Worker lane: the roster's authority lives in the worker. Clearing the
    // mirrored containers here (entities/entityList/freeIds/playerId/
    // world.currentSectorId) would be silently overwritten by the next reply
    // and never reach the sim — the same class of transition game:new already
    // routes through the lane (newGameBoot rpc). Ship one REMOVE command per
    // mirrored entity instead: the worker runs the identical immediate
    // _removeEntityAtIndex teardown (runtime clear + entity:destroyed fan-out,
    // which the bridge replays back to main-side listeners exactly once — so
    // no local emit here) and the next journal pack converges the mirror to
    // empty. The scalar/id counters stay worker-owned on purpose: the next
    // newGameBoot or save restore resets them on its own lane exactly like a
    // main-lane discard's successors would.
    for (const entity of [...state.entityList]) {
      laneRemoveEntity(entity.id, { immediate: true, reason: 'run_reset' });
      if (!runTransitionGuard.isCurrent(transitionToken)) return false;
    }
    return true;
  }
  for (const entity of [...state.entityList]) {
    clearEntityRuntime(entity);
    bus.emit('entity:destroyed', {
      id: entity.id,
      type: entity.type,
      pos: { x: entity.pos.x, z: entity.pos.z },
      radius: entity.radius,
      factionId: entity.factionId,
      reason: 'run_reset',
    });
    if (!runTransitionGuard.isCurrent(transitionToken)) return false;
  }
  state.entities.clear(); resetEntityTransforms(state);
  state.entityList.length = 0;
  state.freeIds.length = 0;
  state.nextEntityId = 1;
  state.playerId = 0;
  if (state.world) state.world.currentSectorId = null;
  return true;
}

// The long loading gates used to publish one stage event then stay silent for their whole
// bound — the shell read as frozen behind real work. This pulse re-emits a bounded detail
// heartbeat (≤1 update / 500 ms, only when the text actually changes) so the loading
// presenter keeps moving with honest, non-duplicated stage detail.
function startLoadingGatePulse(bus, runTransitionGuard, transitionToken, transition, id, progress, label, detailOf) {
  let lastText = null;
  let nextAt = nowMs() + 500;
  return onUiFrame((now) => {
    if (now < nextAt) return;
    nextAt = now + 500;
    if (!runTransitionGuard.isCurrent(transitionToken)) return false;
    try {
      const detail = detailOf(now);
      if (detail == null || detail === lastText) return;
      lastText = detail;
      bus.emit('game:loadingProgress', { id, progress, label, detail, transition });
    } catch (_) { /* the pulse is presentation-only; never let it break the gate */ }
  });
}

function withLoadingGatePulse(bus, runTransitionGuard, transitionToken, transition, id, progress, label, detailOf, gate) {
  const startedMs = nowMs();
  const stop = startLoadingGatePulse(
    bus, runTransitionGuard, transitionToken, transition, id, progress, label,
    (now) => detailOf(now - startedMs),
  );
  const done = () => { stop(); bootMark(`gate:${id}`, `${Math.round(nowMs() - startedMs)}ms`); };
  let result;
  try {
    result = gate();
  } catch (error) {
    done();
    throw error;
  }
  return Promise.resolve(result).finally(done);
}

async function finalizeLoadedGame(state, bus, registry, runTransitionGuard, payload = {}) {
  const transitionToken = payload.transitionToken || runTransitionGuard.begin('load');
  const isCurrent = () => runTransitionGuard.isCurrent(transitionToken);
  if (!isCurrent()) return { stale: true };
  const render = state.render;
  resetCombatInputMode(state, registry);
  enterLoadingMode(state, bus, payload.replayToken);
  if (!isCurrent()) return { stale: true };
  Promise.resolve(render?.beginOpeningLoadingAdmission?.()).catch(() => {});
  const paintWait = { required: true, isCurrent, signal: render?.loadSession?.signal };
  const startGatePulse = (id, progress, label, detailOf) => startLoadingGatePulse(
    bus, runTransitionGuard, transitionToken, 'continue', id, progress, label, detailOf,
  );
  // Kick the backend prepare so WASM/world bring-up overlaps the whole library/
  // visuals/GPU chain below — the same overlap New Game gets from its scenePrepared
  // kick. save:loaded already rebound the player record before this function ran,
  // so the non-reset prepare only needs to resolve before the D26 gate at the end.
  // save:envelopePrepared may already have started it at envelope decode (payload.physicsPrep)
  // — adopt that promise so a restore-time bring-up is never paid twice.
  let continuePhysicsPrep = payload.physicsPrep || null;
  const physicsSystem = registry.get('physics');
  if (physicsSystem && typeof physicsSystem.prepareBackend === 'function') {
    // A spec-armed prep can go stale before adoption: a New Game attempt between
    // the envelope kick and this Continue bumps _sg02Token and disposes the
    // authority it resolved against, so the inherited verdict no longer describes
    // the backend the gate is checking. Re-validate at adoption — a fresh non-reset
    // prepare is idempotent (joins _sg02Init mid-settle, re-mints only when torn
    // down); never {reset:true} — that would dispose a live owner mid-restore.
    continuePhysicsPrep = Promise.resolve(continuePhysicsPrep)
      .then(() => physicsSystem.prepareBackend(state),
        () => physicsSystem.prepareBackend(state));
    continuePhysicsPrep.catch(() => {});
  }

  async function waitForPhysics() {
    if (!continuePhysicsPrep) return;
    const stopPulse = startGatePulse('physics-authority', 0.94, 'Preparing flight dynamics',
      () => 'Waking the flight authority');
    try {
      const physicsReady = await continuePhysicsPrep;
      if (physicsReady !== false || !isCurrent()) return;
      throw new Error('The dynamic physics backend did not initialize after save load.');
    } catch (cause) {
      if (!isCurrent()) return;
      const error = new GameStartReadinessError('PHYSICS_BACKEND_UNAVAILABLE', 'physics-authority',
        'The dynamic physics backend did not initialize after save load; refusing to enter flight frozen in place.');
      error.cause = cause;
      throw error;
    } finally {
      stopPulse();
    }
  }

  function finishRestore() {
    const entered = runTransitionGuard.commit(transitionToken, () => {
      enterFlightMode(state, bus, {
        runTransitionGuard, transitionToken, continueSlot: payload.slot || 'latest',
      });
      if (!isCurrent()) return;
      bus.emit('ui:closeAll', {});
      SF_DEBUG_ONLY: if (SF_DEBUG) console.log('[SpaceFace] loaded game entered flight. slot=%s', payload.slot || 'unknown');
    });
    if (!entered && isCurrent()) throw new GameStartReadinessError('RESTORED_FRAME_UNAVAILABLE',
      'first-picture', 'The saved flight no longer matches its prepared picture.');
    return { stale: !isCurrent() };
  }

  try {
    const restoredSettings = state.settings;
    // A rejected catalog load is the failure; a slow one simply takes its time.
    const localeReady = await Promise.resolve(ensureLocaleReady(restoredSettings?.locale || startupLocale))
      .then((value) => value, () => false);
    if (!runTransitionGuard.isCurrent(transitionToken) || state.settings !== restoredSettings) return { stale: true };
    if (localeReady === false) {
      throw new GameStartReadinessError('LOCALE_UNAVAILABLE', 'language', 'The language catalog did not finish loading.');
    }
    applyAccessibility(restoredSettings);
    bus.emit('game:loadingProgress', {
      id: 'authored-library',
      progress: 0.25,
      label: 'Loading the ships',
      detail: 'Hulls, stations and traffic',
      transition: 'continue',
    });
    // Paint the stage boundary before the wait's synchronous prefix — the loader's easing
    // loop only moves when the compositor gets a frame.
    if (await afterPresent(paintWait) === null || !isCurrent()) return { stale: true };
    const stopLibraryPulse = startGatePulse('authored-library', 0.25, 'Loading the ships', () => {
      const elapsed = nowMs() - gateStartedMs;
      return elapsed > 8000 ? 'Still loading the saved sector' : 'Bringing the saved sector back with its ships intact';
    });
    const gateStartedMs = nowMs();
    let libraryReady;
    try {
      libraryReady = await waitForAuthoredPartLibrary(state);
    } finally {
      stopLibraryPulse();
    }
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
    if (!libraryReady) {
      throw new GameStartReadinessError('AUTHORED_LIBRARY_UNAVAILABLE', 'authored-library',
        'Authored ship asset library did not preload after save load; refusing to enter flight with procedural fallback ships.');
    }
    bus.emit('game:loadingProgress', {
      id: 'authored-visuals',
      progress: 0.5,
      label: 'Building the opening scene',
      detail: 'Placing ships and stations before you arrive',
      transition: 'continue',
    });
    if (await afterPresent(paintWait) === null || !isCurrent()) return { stale: true };
    const stopVisualsPulse = startGatePulse('authored-visuals', 0.5, 'Building the opening scene', () => {
      const readiness = authoredCriticalVisualReadiness(state);
      const pending = readiness && Array.isArray(readiness.openingPending)
        ? readiness.openingPending.length
        : 0;
      return pending > 0
        ? `Placing ships and stations — ${pending} still staging`
        : 'Placing ships and stations before you arrive';
    });
    let visualsReady;
    try {
      visualsReady = await waitForInitialAuthoredVisualsWithRetry(state, isCurrent);
    } finally {
      stopVisualsPulse();
    }
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
    if (!visualsReady) {
      throw new GameStartReadinessError('AUTHORED_VISUALS_UNAVAILABLE', 'authored-visuals',
        'Loaded authored ship visuals did not become ready; refusing to enter flight with procedural fallback ships.');
    }
    bus.emit('game:loadingProgress', {
      id: 'render-pipelines',
      progress: 0.78,
      label: 'Preparing the visuals',
      detail: 'Warming the renderer so the first minute runs smooth',
      transition: 'continue',
    });
    if (await afterPresent(paintWait) === null || !isCurrent()) return { stale: true };
    bus.emit('game:loadingProgress', {
      id: 'gpu-resources',
      progress: 0.9,
      label: 'Preparing the opening route',
      detail: 'Loading the first stretch of space',
      transition: 'continue',
    });
    if (await afterPresent(paintWait) === null || !isCurrent()) return { stale: true };
    {
      const stopCookPulse = startGatePulse('gpu-resources', 0.9, 'Preparing the opening route', () => {
        const ledger = state.render && getLoadSession(state.render).census.cookLedger;
        const rows = Array.isArray(ledger) ? ledger.filter((row) => row && row.step && row.step !== 'lane') : [];
        const done = rows.filter((row) => row.outcome === 'resolved' || row.outcome === 'skipped').length;
        return done > 0
          ? `Loading the opening stretch smoothly — ${done} warmup steps finished`
          : 'Loading the opening stretch smoothly';
      });
      try {
        await waitForRequiredOpeningPicture(state, () => runTransitionGuard.isCurrent(transitionToken));
        if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
      } finally {
        stopCookPulse();
      }
    }
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
    await waitForPhysics();
    if (!isCurrent()) return { stale: true };
    bus.emit('game:loadingProgress', {
      id: 'entering-flight',
      progress: 0.96,
      label: 'Handing over flight control',
      detail: 'Final checks',
      transition: 'continue',
    });
    if (await nextRunFrame(paintWait) === null || !isCurrent()) return { stale: true };
    return finishRestore();
  } catch (error) {
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
    console.error('[SpaceFace] loaded game startup failed', error);
    const failure = describeGameStartFailure(error);
    failGameStart(
      state, bus, error, failure.text,
      runTransitionGuard, transitionToken, failure,
    );
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
    // The worker restore cannot invoke the main realm's save-generator finalizer
    // observer. Give its title route the same durable failure receipt, with the
    // actual cause; the main lane keeps its existing single save-owner receipt.
    if (laneCommandSink()) {
      bus.emit('save:error', {
        slot: payload.slot || 'latest', reason: 'load_failed',
        error: error?.message || String(error), ...failure,
      });
    }
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
    throw error;
  }
}


const _loadingClearColor = new THREE.Color();

function enterLoadingMode(state, bus, replayToken) {
  state.render?.cancelOpeningPresentationHold?.();
  const timeEffects = createTimeEffects(state);
  timeEffects.set('runtime:loading', { scale: 0 });
  const previousMode = state.mode;
  const successorGeneration = state.render?.admissionRunGeneration;
  laneSetMode(state, bus, 'loading', replayToken?.serial, successorGeneration);
  try { releaseUiStage('loading-started'); } catch (_) { /* stage may not be mounted */ }
  // The frozen canvas holds its last presented frame for the whole load. If any cover lifts a
  // beat before the first flight present, that frame is what shows — so make the held frame a
  // deliberate black, matching the veil, instead of whatever the menu era last drew.
  try {
    const renderer = state.render && state.render.renderer;
    if (renderer && typeof renderer.clear === 'function'
        && typeof renderer.getClearColor === 'function') {
      const prevAlpha = renderer.getClearAlpha();
      renderer.getClearColor(_loadingClearColor);
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x000000, 1);
      renderer.clear(true, true, false);
      renderer.setClearColor(_loadingClearColor, prevAlpha);
    }
  } catch (_) { /* best effort — the shell still covers the handoff */ }
  if (previousMode !== state.mode) bus.emit('mode:changed', { mode: state.mode, previousMode, replayToken, successorGeneration });
}

function enterFlightMode(state, bus, options = {}) {
  const runTransitionGuard = options && options.runTransitionGuard;
  const transitionToken = options && options.transitionToken;
  const continueSlot = options && options.continueSlot;
  // The worker checks this at commit. The local lane also has to reject a
  // failure or replacement between preparation and the final frame yield.
  const load = getLoadSession(state.render);
  if (!load.preparedForRun(transitionToken.generation, state.world?.currentSectorId, state.contextRestoreSeq)) {
    const failure = load.requirement?.verdict().failure;
    const readinessError = new GameStartReadinessError(failure?.code || 'FIRST_PICTURE_UNAVAILABLE',
      failure?.stage || 'first-picture', failure?.message || 'The opening picture is no longer prepared.');
    if (failure?.bytes) readinessError.bytes = failure.bytes;
    throw readinessError;
  }
  let lateFailureHandled = false;
  const handleLateFailure = (error) => {
    if (lateFailureHandled) return false;
    if (runTransitionGuard && !runTransitionGuard.isCurrent(transitionToken)) return false;
    // The worker lane accepts the flight command before its mirrored facade mode arrives on
    // the main thread. A guarded hold belongs to this committed transition even while that
    // mirror still says loading; an unguarded legacy caller still needs the mode fence.
    if (!runTransitionGuard && state.mode !== 'flight') return false;
    lateFailureHandled = true;
    const failure = describeGameStartFailure(error);
    if (!failGameStart(state, bus, error, failure.text, runTransitionGuard, transitionToken, failure)) return false;
    if (continueSlot == null) return true;
    const receipt = {
      slot: continueSlot,
      reason: 'load_failed',
      error: error?.message || String(error),
      ...failure,
    };
    const emitReceipt = () => {
      if (runTransitionGuard && !runTransitionGuard.isCurrent(transitionToken)) return;
      bus.emit('save:error', receipt);
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(emitReceipt);
    else Promise.resolve().then(emitReceipt);
    return true;
  };
  const timeEffects = createTimeEffects(state);
  const previousMode = state.mode;
  const continueAdmission = state.render?.continueAdmission;
  if (continueSlot != null && continueAdmission && continueAdmission.admission === transitionToken?.generation) {
    continueAdmission.fail = () => handleLateFailure(new GameStartReadinessError(
      'RESTORED_FRAME_UNAVAILABLE', 'first-picture', 'The restored flight could not show its committed frame.',
    ));
  }
  holdOpeningPresentationUntilPaint(state, timeEffects);
  laneSetMode(state, bus, 'flight');
  timeEffects.clear('runtime:boot-menu');
  timeEffects.clear('runtime:loading');
  timeEffects.clear('runtime:start-failed');
  bootMark('flight-entered');
  armFlightFrameMarks();
  if (previousMode !== 'flight') bus.emit('mode:changed', { mode: 'flight', previousMode });
}

function failGameStart(state, bus, error, text, runTransitionGuard = null, transitionToken = null, failure = null) {
  if (runTransitionGuard && !runTransitionGuard.isCurrent(transitionToken)) return false;
  state.render?.loadSession?.requirement?.cancelDeferredRelease();
  state.render?.cancelOpeningPresentationHold?.();
  const timeEffects = createTimeEffects(state);
  timeEffects.set('runtime:start-failed', { scale: 0 });
  timeEffects.clear('runtime:boot-menu');
  timeEffects.clear('runtime:loading');
  const previousMode = state.mode;
  laneSetMode(state, bus, 'menu');
  if (previousMode !== 'menu') bus.emit('mode:changed', { mode: 'menu', previousMode });
  if (runTransitionGuard && !runTransitionGuard.isCurrent(transitionToken)) return false;
  bus.emit('game:startFailed', {
    transitionGeneration: transitionToken?.generation,
    error: error && error.message ? error.message : String(error),
    ...(failure || {}),
    text,
  });
  if (runTransitionGuard && !runTransitionGuard.isCurrent(transitionToken)) return false;
  // The loading presenter retains the failure and public Retry/Back actions. Do not replace
  // the failed route with a menu or an expiring toast that loses the original cause.
  return true;
}

// Early gates can expire before the renderer has declared its units. In
// that case throw through the same launch failure path without creating a
// second requirement or claiming the roster was prepared.
function failOpeningWait(state, stage, pending, ms) {
  noteLoadTimerExpired(stage, pending, ms);
  const error = new GameStartReadinessError('LOAD_STALLED', stage, `Loading stalled at ${stage}.`);
  const requirement = getLoadSession(state.render).requirement;
  if (requirement?.matchesKey({ generation: state.render.admissionRunGeneration,
    arrival: state.world?.currentSectorId, contextEpoch: state.contextRestoreSeq })) {
    requirement.noteStall(stage, error);
  }
  throw error;
}

async function waitForAuthoredPartLibrary(state) {
  const render = state?.render;
  const generation = render?.admissionRunGeneration;
  const current = () => state?.render === render && render?.admissionRunGeneration === generation;
  let waiting = true;
  const WAIT_MS = 25000;
  const TIMED_OUT = Symbol('authored-library-timed-out');
  const prepare = async () => {
    const value = await Promise.resolve(render?.authoredPartLibraryReady).catch(() => null);
    if (isAuthoredPartLibraryUsable(value)) return true;
    if (!waiting || !current() || typeof render?.retryAuthoredPartLibrary !== 'function') return false;
    return isAuthoredPartLibraryUsable(await render.retryAuthoredPartLibrary());
  };
  // A stale bootstrap inventory does not invalidate already resident hulls.
  // Keep the retry inside one window, then admit the actual roster.
  const usable = await raceDeadline(prepare().catch(() => false), WAIT_MS, TIMED_OUT);
  waiting = false;
  if (!current()) return false;
  if (usable === TIMED_OUT) failOpeningWait(state, 'authored-library', { wait: 'prepare' }, WAIT_MS);
  if (usable) return true;
  if (typeof render?.prepareRequiredOpeningShipMeshes !== 'function') return false;
  console.info('[SpaceFace] ship library incomplete, preparing the opening roster from resident assets');
  return true;
}

// A re-armed hull has no live job to poll. The following picture gate owns
// its request, retry and resident fallback. A timed-out live job failed.
async function waitForInitialAuthoredVisualsWithRetry(state, isCurrent = null) {
  const started = nowMs();
  const VISUAL_WAIT_MS = 25000;
  let readiness = authoredVisualReadiness(state);
  // The readiness scan is O(entityList) with per-entity status derives — cheap next to the
  // link/compile legs it waits on, and every frame it skips is veil time donated for nothing.
  while (!readiness.pipelineReady) {
    if (isCurrent && !isCurrent()) return false;
    if (readiness.playerStatus === 'awaiting-authored-admission'
        && typeof state.render?.prepareRequiredOpeningShipMeshes === 'function') return true;
    if (await afterPresent({ required: true, isCurrent, signal: state.render?.loadSession?.signal }) === null) return false;
    if (isCurrent && !isCurrent()) return false;
    readiness = authoredVisualReadiness(state);
    if (!readiness.pipelineReady && nowMs() - started > VISUAL_WAIT_MS) {
      failOpeningWait(state, 'authored-visuals',
        { pipelineReady: false, playerStatus: readiness.playerStatus }, VISUAL_WAIT_MS);
    }
  }
  return true;
}

function authoredVisualReadiness(state) {
  return authoredCriticalVisualReadiness(state);
}

// Boot-timeline frame witnesses. Armed at every flight entry: the first presented frame
// after it is "first frame of flight", the first presented frame where the player's
// authored hull has swapped in is "real ship on screen", and the first frame with an
// empty authored-upgrade queue is the drain the packet's audit pinned (~22 s of held
// model upgrades after first paint).
let flightFrameMarkPending = false;
let shipFrameMarkPending = false;
let upgradeDrainMarkPending = false;

function armFlightFrameMarks() {
  flightFrameMarkPending = true;
  shipFrameMarkPending = true;
  upgradeDrainMarkPending = true;
}

function noteFlightFrameMarks(state) {
  if (!flightFrameMarkPending && !shipFrameMarkPending && !upgradeDrainMarkPending) return;
  if (!state || state.mode !== 'flight') return;
  if (flightFrameMarkPending) {
    flightFrameMarkPending = false;
    bootMark('first-flight-frame');
  }
  if (shipFrameMarkPending) {
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    const assetState = player?.mesh?.userData?.authoredAssetState;
    if (assetState === 'authored' || assetState === 'authored-with-cleanup-error') {
      shipFrameMarkPending = false;
      bootMark('first-ship-frame');
    }
  }
  if (upgradeDrainMarkPending) {
    const queue = describeAuthoredUpgradeQueue(state.render?.scene);
    if (queue.present && queue.pending === 0 && queue.inFlight === 0 && queue.compiling === 0) {
      upgradeDrainMarkPending = false;
      bootMark('upgrade-queue-drained');
    }
  }
}

// The overlay hides before uiRoot's first screen necessarily paints — "title interactive"
// is the frame a [data-screen] root is actually visible. Poll on presented frames until
// it mounts (bounded: a wedged uiRoot leaves the mark absent, which the probe reports). The check
// rides the shell clock and leaves it the frame the title is up.
// The canvas-texture drain reads the same edge: its encodes wait until the title is usable.
let titleInteractive = false;
function markTitleInteractiveWhenScreenMounts() {
  const mounted = () => {
    for (const root of document.querySelectorAll('[data-screen]')) {
      if (typeof root.checkVisibility === 'function') {
        try { if (root.checkVisibility({ checkVisibilityCSS: true })) return true; continue; } catch { /* older host */ }
      }
      if (root.offsetParent) return true;
    }
    return false;
  };
  const reach = () => {
    titleInteractive = true;
    bootMarkOnce('title-interactive');
    // The dwell edge: from here the one title scheduler may run its dwell lanes.
    getTitleDwellRunner().start();
  };
  if (mounted()) { reach(); return; }
  let tries = 0;
  onUiFrame(() => {
    if (mounted()) { reach(); return false; }
    return ++tries < 7200; // ~2 min at 60 fps, then give up
  });
}

function loadingDetailForStage(stageOrId) {
  const stage = stageOrId && typeof stageOrId === 'object' ? stageOrId : null;
  if (stage && typeof stage.detail === 'string' && stage.detail) return stage.detail;
  const stageId = stage ? stage.id : stageOrId;
  if (stageId === 'preparing-run') return 'Initializing pilot profile and sector data';
  if (stageId === 'authored-library') return 'Loading sector assets';
  if (stageId === 'authored-visuals') return 'Populating ships and stations';
  if (stageId === 'render-pipelines') return 'Compiling shaders and render pipelines';
  if (stageId === 'gpu-resources') return 'Uploading graphics resources';
  if (stageId === 'physics-authority') return 'Initializing flight physics';
  if (stageId === 'entering-flight') return 'Final system checks';
  return 'Preparing flight systems';
}

// SFQ-B228: a boot-stage failure (missing scenario asset, failed fetch, init throw) used to
// dump a raw stack into the overlay — a cause, but no exit: a dead screen. The recovery pane
// owner (runtimeFailurePresenter) renders instead: named cause + Retry, saves untouched.
// The raw stack stays the fallback (and always reaches the console for devtools).
// One presenter instance is shared by both dead-end classes — boot()'s flight-interrupted
// path and this boot-error path — because two instances over #boot-overlay would stack
// capture-phase keydown listeners and orphan the first instance's destroy path.
let bootFailurePresenterInstance = null;
function bootRecoveryPresenter() {
  if (!bootFailurePresenterInstance) {
    bootFailurePresenterInstance = createRuntimeFailurePresenter({
      document,
      // "Copy details" attaches the diagnostics report; the state may not exist yet at boot.
      getDiagnosticsState: () => diagnosticsState,
    });
  }
  return bootFailurePresenterInstance;
}
function showBootError(err, workerRestart, retryWorker) {
  console.error('[boot]', err);
  try { recordRuntimeError('boot failure', err, { silent: true }); } catch (_) { /* the ring is best-effort */ }
  try {
    if (workerRestart?.pending && err?.name !== 'SecondTabError') {
      presentWorkerRestartFailure({ presenter: bootRecoveryPresenter(), session: workerRestart, failure: err });
      return;
    }
    if (workerRestart?.pending) workerRestart.clear();
    const spec = describeBootFailure(err);
    if (retryWorker) spec.onActivate = retryWorker;
    if (bootRecoveryPresenter().show(spec)) return;
  } catch (paneError) {
    console.error('[boot] recovery pane failed; falling back to raw boot error', paneError);
  }
  const o = document.getElementById('boot-overlay');
  if (o) o.innerHTML = '<div class="boot-error">BOOT ERROR\n\n' + ((err && err.stack) || err) + '</div>';
}

async function loadScenarioContract(url, path) {
  // This await sits upstream of startLoop and hideBootOverlay. The boot download watchdog times
  // silence, not total time, so a phone still compiling its first modules is not read as a dead
  // network, while a request that truly stalls is retried and then fails loudly.
  let text;
  try {
    text = await fetchBootText(url, { init: { cache: 'no-cache' }, label: `scenario contract ${path}` });
  } catch (error) {
    if (Number.isInteger(error?.status)) throw new Error(`Unable to load scenario contract ${path}: HTTP ${error.status}`, { cause: error });
    throw error;
  }
  const document = JSON.parse(text);
  return {
    document,
    path,
    sha256: await sha256Hex(canonicalStringify(document)),
  };
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// The title chunk (src/ui/titleEntry.js) owns the first seconds and calls bootGameRuntime(handoff)
// once the game graph has streamed in. Anything else that loads this file (tests, tools, the
// in-process dev route) boots it directly.
// boot() is single-flight at its entry (design call 2026-12-06 23:45): a click at any
// moment of loading is legal, and a fast click can re-drive the menu and module pipeline
// into the boot path while the first pass is still awaiting. The first call stores its
// promise; every later caller — the module-eval start or the title handoff — awaits that
// same promise. No second pass through the body, ever: no duplicate listeners, no second
// hand-over sink, no re-run of the title wiring. The sim lane keeps its own single-flight
// guard underneath as the second line of defence.
const boot = createSingleFlightEntry(bootBody);
export function bootGameRuntime(handoff) { return boot(handoff); }
// Start worker imports while the title streams the game graph. The lane adopts
// the same channel and init reply when bootBody runs.
// Load in parallel with the contract and census. Only init needs the racing bytes.
const pageSaveHost = typeof window === 'undefined' ? null : getPageSaveHost();
const player = pageSaveHost && openPlayerProfile(pageSaveHost, CREDITS.version, {
  achievements: mergeAchievementBags, crucible: mergeCrucibleProfiles,
});
if (player) {
  pageSaveHost.playerReady = player.ready;
  pageSaveHost.connectPlayer = player.connectPlayer;
  pageSaveHost.connectAttempt = player.connectAttempt;
}
const racingProfile = (() => {
  if (typeof window === 'undefined') return null;
  let legacy = null;
  try { legacy = globalThis.localStorage; } catch { /* private browsing */ }
  return openRacingProfile(pageSaveHost.profile(), CREDITS.version, legacy);
})();
// Boot must observe the title's failure too, even if the request settled before handoff.
let pageCensusPromise;
function loadPageCensus() {
  return pageCensusPromise ??= loadModelTruthCensusRelease(
    runtimeAssetUrl('src/data/modelTruthCensus.json', import.meta.url));
}

let simWorkerContractPromise = null;
function resolveRunIntent(state, options, load = false) {
  return resolveWorkerIntent(state, options, load ? 'flight' : newGameDoor(options),
    () => Date.now() & 0x7fffffff, load);
}

const pageSimHost = prepareSimLaneHost(globalThis, () => {
  simWorkerContractPromise = loadScenarioContract(
    new URL('./data/scenarios/47a.scenario.json', import.meta.url), SCENARIO_47A_CONTRACT_PATH);
  simWorkerContractPromise.catch(() => {});
  loadPageCensus().catch(() => {});
  return {};
}, pageSaveHost);

// The page and its presenters retain this facade. Each launch observes the
// current attempt and a cancelled attempt cannot dismiss its successor's wait.
export function adoptPageSimulation(options, { waiting, failed, replaced } = {}) {
  const adopt = () => createSimLaneRuntime({ ...options, deferInit: true, host: pageSimHost });
  const lane = adopt();
  if (!lane) throw new Error('sim worker could not be created in this browser');
  let observed;
  function observe() {
    const incarnation = lane.incarnation;
    // LIFE-34: the attempt that owns this wait. A Retry mints a new attempt
    // on the same facade; its late ready/failure must not settle this one.
    const attemptId = lane.attemptId;
    observed = lane.incarnation;
    return lane.readyPromise.then(
      () => {
        if (lane.incarnation !== incarnation || lane.attemptId !== attemptId || lane.runner.isClosed()) return { ok: false };

        waiting?.(false);
        bootMark('sim-worker-ready', lane.lane);
        return { ok: true };
      },
      (error) => {
        if (lane.incarnation !== incarnation || lane.attemptId !== attemptId) return { ok: false };
        waiting?.(false);
        bootMark('sim-worker-ready', 'failed');
        failed?.(error);
        return { ok: false, error };
      },
    );
  }
  let readyPromise = observe();
  return {
    lane,
    get attemptId() { return pageSimHost.attemptId; },
    get pendingAttempt() { return pageSimHost.pendingAttempt; },
    get readyOk() { return lane.runner.worldReady; },
    accept(intent) {
      if (lane.runner.initDoor && lane.runner.initDoor !== intent.door) {
        pageSimHost.dispose();
        if (!adopt()) throw new Error('Could not switch simulation door');
        replaced?.();
      }
      if (observed !== lane.incarnation) readyPromise = observe();
      if (!lane.runner.worldReady) waiting?.(true);
      lane.runner.acceptIntent(intent);
    },
    get readyPromise() { return readyPromise; },
    retry() {
      // Once a world exists, recovery needs its durable checkpoint.
      if (lane.runner.worldReady) return false;
      pageSimHost.dispose();
      if (!adopt()) return false;
      readyPromise = observe();
      replaced?.();
      return true;
    },
  };
}
if (!globalThis.__SF_TITLE_HANDOFF__) boot();
