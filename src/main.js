// Boot sequence (ARCHITECTURE §1.3). Builds state + bus + registry, inits all systems, starts a
// flight scene, and runs the loop. The skeleton bootstraps a playable scene directly; once the
// save system is implemented it owns newGame() and this delegates to it.
import * as THREE from 'three';
import { getLoadSession, writeBootMark } from './core/loadSession.js';
import { defaultSettings } from './core/defaultSettings.js';
import { createGameState } from './core/gameState.js';
import { clearEntityRuntime } from './core/entity.js';
import { resetEntityTransforms } from './core/transformTable.js';
import { applyFirstRunGraphicsPreset, bootstrapProfileSettingsBeforeRegistry, publishChosenGraphicsProfile } from './core/graphicsProfileBootstrap.js';
import { createBus } from './core/eventBus.js';
import { resolveSimLaneFlags, createSimLaneRuntime } from './core/simLaneMain.js';
import {
  collectSimInitStorageKeys, startSimWorker, waitForSimWorkerRehearsalBudget,
} from './runtime/simWorkerChannel.js';
import { createDomainMirroringProfile } from '../scripts/lib/simReadModel.mjs';
import { RACING_RECORD_STORAGE_KEY } from './systems/racingSteer.js';
import { RACING_GHOST_STORAGE_KEY } from './systems/racingGhosts.js';
import { startLoop } from './core/loop.js';
import { createPresentationJournal } from './core/presentationJournal.js';
import { entityIsJournaled } from './world/presentationSources.js';
import { configureRacingCorridorSession } from './world/racingCorridor.js';
import { SWARM_RULESET } from './data/swarmRuleset.js';
import { createPresentationRuntimeCloser } from './core/presentationRunner.js';
import { createScreenAwake } from './core/screenAwake.js';
import { createLeaveGuard } from './core/leaveGuard.js';
import STORAGE_KEYS from './save/storageKeys.json' with { type: 'json' };
import { canonicalStringify } from './core/simSnapshot.js';
import { installLiveClipDirector, uninstallLiveClipDirector } from './ui/clipCaptureRuntime.js';

import { listUserMods, hasUserContent, userContentDirLabel } from './data/userContent.js';
import { createTelemetry } from './systems/telemetry.js';
import { installAchievements } from './systems/achievements.js';
import { applyDevSectorJump } from './systems/devSectorJump.js';
import { createDeterministicEventTrace } from './core/eventTrace.js';
import { postTaskAtBackgroundPriorityBounded } from './core/backgroundPost.js';
import { createTimeEffects } from './core/timeEffects.js';
import { readBootCapability, probeBootEnvironment } from './core/bootCapability.js';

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
  runNewGameStartTransition,
} from './core/newGameStartTransition.js';
import {
  SIM_WORKER_UNAVAILABLE_CODE, SIM_WORKER_UNAVAILABLE_TEXT, waitForSimLaneLaunch, simLaneQuitShortcut,
} from './core/simLaneLaunchWait.js';
import { requestQuit, canQuit } from './ui/quitGame.js';
import { applyAccessibility } from './ui/accessibility.js';
import { onUiFrame } from './ui/uiFrameClock.js';
import { canvasDrainAllowed, canvasTextureStorePending, drainStep as drainCanvasTextureStep, setCanvasTextureQueuedListener } from './render/canvasTextureStore.js';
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
  settleRequiredPackageAdmission,
  waitForOpeningFirstPictureWithSingleOwnerRetry,
  holdOpeningPresentationUntilPaint,
} from './render/pipelineReadiness.js';
import { releaseUiStage } from './render/uiStage.js';
import { SCENARIO_47A_CONTRACT_PATH } from './data/scenarios/47aLiveScene.js';
import { loadModelTruthCensus } from './data/modelTruth.js';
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

/**
 * The title chunk built the state first. Keep its ui, render and settings objects (the screen stack,
 * the loading presenter and the title's applied profile hold them) and fill in everything the game
 * adds around them.
 */
function adoptTitleState(title, fresh) {
  const fillMissing = (into, from) => {
    for (const key of Object.keys(from)) {
      if (!(key in into)) { into[key] = from[key]; continue; }
      const a = into[key];
      const b = from[key];
      if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && Object.getPrototypeOf(a) === Object.prototype) fillMissing(a, b);
    }
  };
  for (const key of Object.keys(fresh)) {
    if (key === 'ui' || key === 'render' || key === 'settings') fillMissing(title[key], fresh[key]);
    else title[key] = fresh[key];
  }
  return title;
}

// The live game state, once boot() has made it. The recovery pane's "Copy details" and the
// diagnostics report read it; null until then (a failure before the state exists still reports).
let diagnosticsState = null;

// Unload-home holder (fh2 …37): the newest autosave bytes, kept unparsed on the main thread.
// Calm-flight pushes land through the save writer every 30 s of playtime (saveSystem), so these
// bytes are normally already durable in localStorage; the holder is the last-resort copy the
// unload edges flush when the stored autosave is missing or older — the one write that can
// complete during pagehide. Flush fails closed: it never overwrites a newer stored save and
// never throws into an unload handler. Pure over the injected storage so tests can drive it.
function unloadHomeSavedAt(raw) {
  if (typeof raw !== 'string') return null;
  const match = raw.slice(0, 4096).match(/"savedAt"\s*:\s*"([^"]+)"/);
  return match ? match[1] : null;
}

function createUnloadHomeHolder(storage, autosaveKey) {
  let held = null;
  return {
    capture(raw) {
      if (typeof raw === 'string' && raw) held = raw;
    },
    clear() { held = null; },
    get has() { return held != null; },
    flush() {
      if (held == null) return false;
      try {
        const current = storage.getItem(autosaveKey);
        if (current === held) return false;
        if (current == null) {
          storage.setItem(autosaveKey, held);
          return true;
        }
        const heldAt = unloadHomeSavedAt(held);
        const currentAt = unloadHomeSavedAt(current);
        if (heldAt && currentAt && heldAt > currentAt) {
          storage.setItem(autosaveKey, held);
          return true;
        }
        return false;
      } catch (_) { return false; }
    },
  };
}
// unload-home holder end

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

async function bootBody(handoff = null) {
  bootMark('main-boot-begin');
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
    // any system, worker or renderer exists; the catch below turns the throw into the one plain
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
    const modelTruthCensusUrl = runtimeAssetUrl('src/data/modelTruthCensus.json', import.meta.url);
    const runtimeDataReady = loadModelTruthCensus(modelTruthCensusUrl);
    // Kick the scenario-contract fetch+hash at boot top: it is consumed only at helpers
    // construction below, so the fetch RTT overlaps everything in between instead of
    // serializing ahead of registry init.
    // The spawn at module evaluation already kicked this fetch so the
    // worker's prepare can carry the contract its rehearsal host needs;
    // reuse that one promise (bootBody is its only other consumer).
    const contractPromise = simWorkerContractPromise ?? loadScenarioContract(
      new URL('./data/scenarios/47a.scenario.json', import.meta.url), SCENARIO_47A_CONTRACT_PATH);
    // Belt: a rejection surfacing before the real await below still counts as handled (a boot
    // error thrown earlier would otherwise leave it as an unhandled rejection).
    contractPromise.catch(() => {});
    // Synchronous model measurements and localized copy are available before any system starts.
    await runtimeDataReady;
    bootMark('runtime-data');
    const seed = (Date.now() & 0x7fffffff) >>> 0;
    // Under the title chunk the state object already exists and the title is showing from it: the
    // game's fields fill in around the title's ui/render/settings so there is still ONE state.
    const state = handoff ? adoptTitleState(handoff.state, createGameState(seed)) : createGameState(seed);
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
    // Arm the error boundary here, not via window.SF (stripped from retail bundles). Its line reaches
    // the player through the presentation-only receipt route, never a bus `toast` that sim listeners hear.
    attachErrorBoundary({ getState: () => state });
    // Startup journal (boot milestones into localStorage): dev-only evidence,
    // never written by a player bundle.
    const startupJournal = SF_DEBUG ? installStartupJournal({ bus, state }) : null;
    // Boot progress only paints the loading veil when the player has raised it (a press before the
    // game was ready); under the title chunk the title is showing and nothing may cover it.
    const emitBootProgress = (payload) => { if (!handoff || handoff.veilUp()) bus.emit('game:loadingProgress', payload); };
    let retryPreparedOpeningRoom = null;
    installGameStartRecovery(bus, { retryPreparedRun: () => retryPreparedOpeningRoom?.() === true });
    const recoverySlot = trackWorkerRecoverySlot(bus);
    const trackWorkerContinue = installWorkerContinueTransition(bus, {
      workerActive: () => !!laneCommandSink(),
      isCurrent: runTransitionGuard.isCurrent,
      finalize(payload, transitionToken) {
        // Local restores call the same finalizer directly from the save owner.
        Promise.resolve(helpers.finalizeLoadedGame({ ...payload, transitionToken }))
          .catch((error) => console.error('[SpaceFace] lane finalizeLoadedGame failed', error));
      },
      fail(payload, transitionToken) {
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
    // The flight-clip recorder exists only while the player has turned capture on
    // (Settings → Capture). While it is off there is no clip director, no captureStream, no
    // MediaRecorder and no per-frame present hook: the recorder's encoder killed the renderer
    // on machines without a power-efficient encode path, so it is never carried for free.
    const clipDirectorOptions = {
      stateOf: () => state,
      seedOf: () => state && state.meta && state.meta.seed,
      tickOf: () => state && state.tick,
    };
    let clipCaptureInstalled = false;
    let clipDeferRaf = null;
    const installClipCapture = () => {
      if (clipCaptureInstalled) return;
      installLiveClipDirector(bus, clipDirectorOptions);
      clipCaptureInstalled = true;
    };
    // Turning the toggle on inside a flight waits for the flight to end: the recorder's first
    // tape is the next whole flight, never a mid-combat mid-flight join.
    const armClipDeferral = () => {
      if (clipDeferRaf != null || typeof requestAnimationFrame !== 'function') return;
      const watch = () => {
        clipDeferRaf = null;
        if (clipCaptureInstalled || state?.settings?.capture?.recordFlightClips !== true) return;
        if (state?.mode === 'flight') { clipDeferRaf = requestAnimationFrame(watch); return; }
        installClipCapture();
      };
      clipDeferRaf = requestAnimationFrame(watch);
    };
    const syncClipCapture = () => {
      if (state?.settings?.capture?.recordFlightClips === true) {
        if (state?.mode === 'flight') armClipDeferral();
        else installClipCapture();
      } else if (clipCaptureInstalled) {
        uninstallLiveClipDirector();
        clipCaptureInstalled = false;
      }
    };
    syncClipCapture();
    bus.on('settings:changed', (payload) => {
      if (payload?.section === 'capture' && payload?.key === 'recordFlightClips') syncClipCapture();
    });
    // Mirrors pushAlive()'s mesh test in presentationSources.js: entities the
    // rebuild collect can never republish must never journal — a spawn
    // suppressed during a pending rebuild would otherwise leave the entity
    // permanently journaled-out, tripping a rebuild once per tick for life.
    const presentationJournal = createPresentationJournal(undefined, {
      isEntityJournaled: entityIsJournaled,
    });
    const loadingPresenter = handoff ? handoff.loadingPresenter : createLoadingPresenter({ document, bus, state });
    const startupReportControl = handoff ? handoff.startupReportControl : mountStartupReportControl({ document, state, bus });
    // SFQ-B228: the same instance showBootError uses — one pane owner over #boot-overlay.
    const failurePresenter = bootRecoveryPresenter();
    emitBootProgress({ id: 'boot-contract', progress: .18, ceiling: .20,
      label: 'Preparing flight systems', detail: 'Reading the opening scenario' });
    const contract = await contractPromise;
    let videoBeforeFirstRunChoice = null;
    const helpers = {
      prepareLocale: ensureLocaleReady,
      chooseFirstRunGraphicsPreset(gpu) {
        const previousVideo = { ...state.settings.video };
        if (!applyFirstRunGraphicsPreset(state, gpu)) return;
        videoBeforeFirstRunChoice = previousVideo;
        laneWriteSetting(state, 'settings.video', { ...state.settings.video });
      },
      modelTruthCensusUrl,
      scenarioContract: contract.document,
      scenarioContractPath: contract.path,
      scenarioContractHash: contract.sha256,
    };
    // Stage-8: resolve the sim-lane flags once at boot (?simLane=worker, ?simSab=1).
    // ctx.simLane lands BEFORE createRegistry so the registry can skip init of
    // sim-owned systems when the whole sim lives in the worker.
    const simLaneFlags = resolveSimLaneFlags();
    for (const w of simLaneFlags.warnings) console.warn(`[simLane] ${w}`);
    bootMark('registry-eval-start', simLaneFlags.lane);
    const ctxFields = {
      state,
      bus,
      three: THREE,
      registry: null,
      helpers,
      timeEffects,
      presentationJournal,
      simLane: simLaneFlags.lane,
      simWorkerChannel,
    };
    // One ctx too: the title's screen manager and its screens already hold it.
    const ctx = handoff ? Object.assign(handoff.ctx, ctxFields) : ctxFields;

    const createFullRegistry = async () => (await import('./core/registry.js')).createRegistry(ctx);
    let registry;
    if (ctx.simLane === 'worker') {
      const { createPresentationRegistry } = await import('./runtime/presentationRegistry.js');
      registry = createPresentationRegistry(ctx);
    } else {
      registry = await createFullRegistry();
    }
    ctx.registry = registry;
    // Whole-sim worker lane: null on the main lane (zero behavior change);
    // otherwise a createSimulationRunner-compatible lane runner plus the
    // transport journal presentation consumes.
    const simLaneRuntime = createSimLaneRuntime({
      state,
      registry,
      bus,
      channel: simWorkerChannel ?? undefined,
      flags: simLaneFlags,
      helpers,
    });
    // The title does not draw the simulation. The frame-zero channel above already
    // started the worker; it evaluates in parallel with presentation boot and
    // bootBody adopts it here, never spawning a second. New Game joins the same readiness
    // promise before it sends the first directive. The page thread never runs the simulation:
    // a worker that cannot be built, errors or closes is a visible failure with Retry. A worker
    // that merely hangs gets the honest card (Retry and Quit from the first second) and, after
    // the ceiling, a plain "taking too long" pane.
    // (An explicit ?simLane=main diagnostic launch has no worker and is removed with its scripts, parts B-D.)
    if (!simLaneRuntime && ctx.simLane === 'worker') throw new Error('sim worker could not be created in this browser');
    const restartSimWorker = () => { try { window.location.reload(); } catch (_) { /* no window */ } };
    if (simLaneRuntime) loadingPresenter.setWorkerWait({
      onRetry: restartSimWorker,
      onQuit: canQuit() ? () => requestQuit() : null,
    });
    let simWorkerCeilingTimer = null;
    let simLaneReadyOk = false;
    const simLaneReadyPromise = !simLaneRuntime ? Promise.resolve({ ok: true }) : Promise.race([
      simLaneRuntime.readyPromise,
      new Promise((_, reject) => {
        simWorkerCeilingTimer = setTimeout(
          () => reject(new Error('sim worker took too long to start')), SIM_WORKER_START_CEILING_MS);
      }),
    ]).then(
      () => { clearTimeout(simWorkerCeilingTimer); simLaneReadyOk = true; loadingPresenter.setWorkerWait(null); bootMark('sim-worker-ready', ctx.simLane); return { ok: true }; },
      (error) => {
        clearTimeout(simWorkerCeilingTimer);
        loadingPresenter.setWorkerWait(null);
        bootMark('sim-worker-ready', 'failed');
        showBootError(error, workerRestart);
        return { ok: false, error };
      },
    );
    // The render publisher binds ctx.presentationJournal at renderer init —
    // under the lane it must read the transport journal, not the in-process
    // one (which the worker's journal replaces wholesale).
    if (simLaneRuntime) ctx.presentationJournal = simLaneRuntime.journal;
    const bootInitMetrics = await registry.initAsync({
      // Each yield costs a rAF+task hop (~a frame); the loading shell owns the picture, so
      // larger slices convert that scheduling overhead back into time-to-title.
      budgetMs: 10,
      onProgress({ completed, total }) {
        emitBootProgress({
          id: 'boot-systems', progress: .20 + .72 * (total ? completed / total : 1), ceiling: .94,
          label: 'Starting flight systems', detail: systemsOnlineDetail(completed, total),
        });
      },
    });
    bootMark('registry-init-done', `${bootInitMetrics?.initialized?.length ?? '?'} systems`);
    // Unload-home holder: capture the newest autosave bytes as each autosave lands so the
    // pagehide/beforeunload edges (and a dead-worker Electron quit) can put them back if the
    // stored autosave was lost or superseded by an older generation. Capture is unparsed;
    // flush compares envelope stamps and fails closed.
    const autosaveStorageKey = STORAGE_KEYS.savePrefix + 'auto';
    const unloadHome = createUnloadHomeHolder(globalThis.localStorage, autosaveStorageKey);
    bus.on('save:completed', (payload) => {
      if (!payload || payload.slot !== 'auto') return;
      try { unloadHome.capture(globalThis.localStorage?.getItem(autosaveStorageKey)); } catch (_) { /* storage unavailable: holder stays empty */ }
    });
    // Held bytes belong to the run that wrote them. Loading another run or deleting the
    // autosave retires them, so an unload flush can never resurrect a superseded save.
    bus.on('save:loaded', () => { unloadHome.clear(); });
    bus.on('save:deleted', (payload) => {
      if (payload && payload.slot === 'auto') unloadHome.clear();
    });
    // The shell's normal close waits for the existing exit-save owner and queued mirrors.
    window.spacefaceShell?.onPrepareQuit?.(async () => {
      const noLane = simLaneQuitShortcut({
        hasLane: !!simLaneRuntime,
        isClosed: () => simLaneRuntime?.runner?.isClosed?.() === true,
        readyOk: simLaneReadyOk,
      });
      if (noLane) {
        unloadHome.flush();
        return noLane;
      }
      const owner = ctx.registry?.get?.('save');
      const result = owner?.prepareForQuit ? await owner.prepareForQuit() : { ok: false, reason: 'save-system-unavailable' };
      if (result?.ok !== true) return result;
      const achievements = ctx.achievements;
      let achievementResult;
      try {
        achievementResult = achievements?.prepareForQuit ? await achievements.prepareForQuit() : { ok: true };
        return achievementResult;
      } finally {
        if (achievementResult?.ok !== true) await owner.cancelPreparedQuit?.();
      }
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
    // Speculative prepare fires during menu dwell — WASM bring-up reads no envelope data,
    // so it can overlap the dwell instead of serializing inside the Continue gate.
    bus.on('save:envelopeSpecPrepared', kickEarlyContinuePhysicsPrep);
    bus.on('save:envelopePrepared', kickEarlyContinuePhysicsPrep);
    helpers.deferLoadedGameRestore = (restore) => {
      bus.emit('game:loadingProgress', {
        id: 'restoring-save',
        progress: 0.05,
        label: 'Restoring flight state',
        detail: 'Opening your save',
        transition: 'continue',
      });
      // One rAF boundary: the 0.05 emit rides the presenter's own paint loop, so the
      // restore only needs to leave this task — the double-rAF paint commit added ~16-33 ms
      // of dead time before the slot scans and worker dispatch could even start. Continue
      // still warms RU-7 before restored entities can materialize its synchronous visual.
      Promise.all([nextFrame(), warmRuckusModel()]).then(restore).catch((error) => {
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
    helpers.reserveWorkerContinueTransition = () => {
      const token = reserveLoadedGameTransition();
      trackWorkerContinue(token);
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
        try { loadingPresenter.destroy(); } catch (error) { errors.push(error); }
        try { startupJournal?.dispose?.(); } catch (error) { errors.push(error); }
        try { startupReportControl?.destroy(); } catch (error) { errors.push(error); }
        try { loopController?.stop?.(); } catch (error) { errors.push(error); }
        try { screenAwake.stop(); } catch (error) { errors.push(error); }
        try { leaveGuard.dispose(); } catch (error) { errors.push(error); }
        if (errors.length > 0) {
          throw new AggregateError(errors, 'Presentation listener teardown failed');
        }
      },
      detachProducers: () => registry.destroy(),
      closeSimulation: () => loopController?.close?.(),
      closeJournal: () => presentationJournal.close(),
    });
    if (typeof window !== 'undefined') {
      // pagehide is the reliable unload edge (tab close, navigation, bfcache): land the held
      // autosave bytes synchronously — the one write that completes while the page unloads.
      // A bfcache restore simply re-reads localStorage, which the flush leaves newer-or-equal.
      window.addEventListener('pagehide', () => { unloadHome.flush(); });
      window.addEventListener('beforeunload', () => {
        // The leave guard is about to ask the browser "Leave this run?". Every
        // beforeunload handler runs before that prompt, so tearing the runtime
        // down here would strand a pilot who picks Stay on a dead page. When
        // the prompt will show, leave everything running; on a confirmed leave
        // the page dies anyway and the save/telemetry flush listeners (which
        // never consult the guard) still run.
        if (leaveGuard.willPromptOnUnload()) return;
        unloadHome.flush();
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
    bus.on('settings:changed', () => applyAccessibility(state.settings));
    bus.on('save:loaded', () => applyAccessibility(state.settings));
    bus.on('save:restoring', () => configureRacingCorridorSession(state, false));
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
    // One wait for the worker across presses: a second New Game while the first still waits is
    // ignored instead of starting a second transition when the worker comes up.
    let simLaneStartWaiting = false;
    let simWorkerFailedAtLaunch = false;
    bus.on('game:new', (opts) => {
      retryPreparedOpeningRoom = null;
      bootMark('new-game-pressed');
      const startNewGameTransition = (preparedOpeningRoom = null) => {
        const transitionToken = runTransitionGuard.begin('new-game');
        if (state.render) state.render.admissionRunGeneration = transitionToken.generation;
        startNewGame(
          state, helpers, bus, registry, runTransitionGuard, transitionToken, opts || {},
          {
            loadingPresenter, preparedOpeningRoom,
            workerIsUsable: () => !!laneCommandSink() && simLaneRuntime?.runner.isClosed() === false,
            onOpeningRoomFailure(readPreparedRoom) {
              retryPreparedOpeningRoom = () => {
                retryPreparedOpeningRoom = null;
                const room = runTransitionGuard.isCurrent(transitionToken) && readPreparedRoom();
                if (!room) return false;
                startNewGameTransition(room);
                return true;
              };
            },
          },
        ).catch((error) => {
          if (!runTransitionGuard.isCurrent(transitionToken)) return;
          console.error('[SpaceFace] new game startup failed', error);
          const failure = describeGameStartFailure(error);
          failGameStart(
            state, bus, error, failure.text,
            runTransitionGuard, transitionToken, failure,
          );
        });
      };
      const startWhenSimLaneReady = (preparedOpeningRoom = null) => {
        if (simLaneStartWaiting) return;
        const crucible = opts?.crucibleSetup;
        // The intent can reach main before the worker publishes the new run.
        swarmLaunchCheckpoint = crucible?.survivalRuleset === SWARM_RULESET
          ? workerRecoveryCheckpoint(state, null, crucible)
          : null;
        if (!simLaneRuntime) { startNewGameTransition(preparedOpeningRoom); return; }
        simLaneStartWaiting = true;
        bus.emit('game:loadingProgress', { id: 'sim-worker-ready', progress: .08, ceiling: .12,
          label: 'Waking the flight simulation', detail: 'Readying your ship' });
        waitForSimLaneLaunch({
          // Launch also waits out what remains of the spawn-time rehearsal
          // budget: a press on the first title frame waits about 6 s from
          // spawn, a later press waits nothing (readyPromise still gates).
          readyPromise: Promise.all([
            simLaneReadyPromise,
            waitForSimWorkerRehearsalBudget({ spawnedAtMs: simWorkerChannel?.spawnedAtMs }),
          ]).then(([ready]) => ready),
          timeoutMs: SIM_WORKER_START_CEILING_MS,
          isClosed: () => simLaneRuntime?.runner?.isClosed?.() === true,
          onReady: () => { simLaneStartWaiting = false; startNewGameTransition(preparedOpeningRoom); },
          onFail: (reason) => {
            simLaneStartWaiting = false;
            simWorkerFailedAtLaunch = true;
            console.error('[SpaceFace] sim worker not ready at launch:', reason);
            // game:startFailed is what arms Retry (gameStartRecovery) and raises the pane.
            bus.emit('game:startFailed', {
              code: SIM_WORKER_UNAVAILABLE_CODE, stage: 'sim-worker-ready', retryable: true,
              error: 'The sim worker did not answer (' + reason + ').',
              text: reason === 'timeout' ? SIM_WORKER_SLOW_TEXT : SIM_WORKER_UNAVAILABLE_TEXT,
            });
          },
        });
      };
      const saveSystem = registry.get('save');
      if (saveSystem && typeof saveSystem.deferRunTransition === 'function'
        && saveSystem.deferRunTransition(startWhenSimLaneReady)) return;
      startWhenSimLaneReady();
    });

    // A Retry after a worker failure builds a new worker: the dead one cannot answer again.
    bus.on('game:retryStart', () => { if (simWorkerFailedAtLaunch) restartSimWorker(); });

    bus.on('game:exitToMenu', () => {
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
      const veil = getLoadSession(state.render)?.veil;
      if (state.mode === 'loading' && veil?.liftReason === 'opening-armory') {
        // The reconnect modal traps input. Hand it over as soon as the armory is visible,
        // but keep the retry budget until the replacement worker presents flight.
        failurePresenter.setReconnecting('worker', false);
      } else if (state.mode === 'flight' && !veil?.holdsSim) finishWorkerRestart();
    };
    bus.on('ui:loadingHidden', finishPresentedRecovery);
    const recoverWorkerFailure = (failure) => {
      if (workerFailureHandled || workerRestart.reloading) return;
      workerFailureHandled = true;
      const checkpoint = workerRestart.pending?.checkpoint ?? swarmLaunchCheckpoint ?? workerRecoveryCheckpoint(state, recoverySlot());
      failurePresenter.setReconnecting('worker', true);
      unloadHome.flush();
      closeFailedRuntime();
      presentWorkerRestartFailure({ presenter: failurePresenter, session: workerRestart, failure, checkpoint });
    };
    const recoverRuntimeFailure = (failure) => {
      if (workerRestart.pending) { recoverWorkerFailure(failure); return; }
      closeFailedRuntime();
      failurePresenter.show(failure);
    };
    bus.on('game:startFailed', (failure) => {
      if (resumingCheckpoint) queueMicrotask(() => recoverWorkerFailure(failure));
      else if (!simLaneRuntime?.runner.isClosed()) swarmLaunchCheckpoint = null;
    });
    bus.on('save:error', (failure) => {
      if (resumingCheckpoint && failure?.slot === workerRestart.pending?.checkpoint?.slot) {
        queueMicrotask(() => recoverWorkerFailure(failure));
      }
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
    }
    await nextPaint();
    bootMark('title-paint');
    if (handoff) {
      // The title chunk already lifted the veil, marked the title visible and interactive and started
      // the dwell runner; a veil the player raised since belongs to the press that raised it.
      titleInteractive = true;
    } else {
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
      if (simLaneReadyOk) queueMicrotask(() => recoverWorkerFailure({ message, site, tick: state.tick, simTime: state.simTime }));
      failPendingHardAdmissionGates(state.render, new Error('simulation lane failed: ' + message));
    });
    setTitleHandOverSink((items) => {
      for (const item of items) {
        if (item && typeof item.finish === 'function') registerHardAdmissionGate(state.render, `title:${item.id || 'item'}`, Promise.resolve().then(() => item.finish()));
      }
    });
    dwellRunner.registerLane(createCanvasDrainLane({
      pending: canvasTextureStorePending,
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

    // The title chunk's frame pump hands over to uiRoot.frame here, in the same task: exactly one
    // pump of the UI frame clock is ever live.
    handoff?.stopTitleClock();
    loopController = startLoop(state, registry, {
      bus,
      // Under the flip the presentation lane reads the transport journal and
      // steps the worker-backed runner; identical shapes on the main lane.
      presentationJournal: simLaneRuntime ? simLaneRuntime.journal : presentationJournal,
      simulationRunner: simLaneRuntime ? simLaneRuntime.runner : undefined,
      modelTruthCensusUrl,
      // Gates that pay a paint boundary only need one when nothing has drawn
      // recently — the runner's accepted presents are exactly that evidence,
      // while its suspended/restoring window correctly stops stamping.
      onPresented() {
        lastPaintAt = nowMs();
        slowFrameOffer?.onPresented();
        noteFlightFrameMarks(state);
        finishPresentedRecovery();
      },
      onGraphicsRecoveryChanged: (held) => failurePresenter.setReconnecting('graphics', held),
      onSimulationFailure: (failure) => {
        if (simLaneReadyOk && simLaneRuntime?.runner.isClosed()) recoverWorkerFailure(failure);
        else if (!recoveryBoot) recoverRuntimeFailure(failure);
      },
      onPresentationFailure: recoverRuntimeFailure,
    });
    ctx.simStep = () => loopController.stepOnce();
    bootMark('loop-started');
    const loopDebug = {
      getDiagnostics: () => loopController.getDiagnostics(),
      getPresentationFrame: () => loopController.getPresentationFrame?.(),
      getLifecycleState: () => loopController.getLifecycleState(),
      isSuspended: () => loopController.isSuspended(),
      simStep: () => loopController.stepOnce(),
      openCombatPictureSource: () => loopController.simulationRunner.openCombatPictureSource?.() ?? null,
    };
    SF_DEBUG_ONLY: if (SF_DEBUG) window.SF = Object.assign(window.SF || {}, {
      state, bus, registry, ctx, helpers, timeEffects, THREE, telemetry, eventTrace, loop: loopDebug,
      simLaneDiag: simLaneRuntime ? () => simLaneRuntime.runner.getDiagnostics() : null,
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
    // A mid-warm New Game press does not strand the work: the queue finishes
    // alongside the cook and both write the same program cache, so remaining
    // bursts are still useful admission rather than duplication.
    if (state.render?.renderer && state.render.scene && state.render.camera) {
      const warmOwner = state.render;
      // Two dwell lanes share one job shape: the global program set, and the Adventure opening sector's
      // ship and station probes (src/render/titlePipelineWarm.js owns the lanes and their order).
      const warmLanes = registerTitleWarmLanes({
        runner: dwellRunner,
        now: () => performance.now(),
        isLive: () => state.mode === 'menu' && state.render === warmOwner,
        gpu: warmOwner,
        loadModules: () => Promise.all([
          import('./render/precompile.js'),
          import('./render/compilePipelinesSafely.js'),
        ]),
        bootMark,
        // The warm links through the renderer's own post-route compile (bloom target, graph target or
        // the screen), the very call the opening drain makes, so it links the variant flight draws.
        compileUnit: (node) => warmOwner._compilePostRoute(
          warmOwner._selectPostRoute(), node, warmOwner.camera, warmOwner.scene),
        proofPasses: () => [warmOwner._selectPostRoute() === 'straight' ? 'screen' : 'offscreen'],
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
      console.log('[SpaceFace] booted -> main menu. seed=%d', seed);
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
    if (handoff) handoff.replaySettingsEdits(handoff.takeSettingsEdits());
    publishChosenGraphicsProfile(state, bus, {
      saveOwner: registry.get('save'),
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
      const { ok } = await simLaneReadyPromise;
      if (!ok || workerFailureHandled) return;
      const checkpoint = recoveryBoot.checkpoint;
      if (checkpoint?.slot) {
        resumingCheckpoint = true;
        bus.emit('game:load', { slot: checkpoint.slot });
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
    showBootError(err, workerRestart);
  }
}

// How long the game waits for a sim worker that is still alive but silent before it says so.
// A worker that errors or closes fails at once; this ceiling only bounds a silent hang (R27: a
// slow load is fine, an endless card is not).
const SIM_WORKER_START_CEILING_MS = 180_000;
const SIM_WORKER_SLOW_TEXT = 'The simulation is taking too long to start. Restart to try again.';

// Start a fresh game from the main menu: clear any prior world, build the new one, enter flight.
async function startNewGame(state, helpers, bus, registry, runTransitionGuard, transitionToken, opts, {
  loadingPresenter, preparedOpeningRoom, workerIsUsable, onOpeningRoomFailure,
}) {
  // The dynamic authority's bring-up (Rapier WASM compile + world construction) is pure CPU
  // work with no dependency on authored assets or the GPU cook. Kicked at scenePrepared it
  // overlaps the whole readiness chain instead of sitting as a serial stage at the end;
  // waitForPhysics below still gates flight on the same promise.
  let physicsPrep = null;
  let ruckusWarmPrep = null;
  let newGamePlus = null;
  let acceptedOpeningRoom = preparedOpeningRoom;
  let roomAdmitted = false;
  const isCurrent = () => runTransitionGuard.isCurrent(transitionToken);
  const liveOpeningRoom = () => {
    const room = acceptedOpeningRoom;
    const player = state.entities.get(state.playerId);
    const run = state.run;
    return !roomAdmitted && room && workerIsUsable() && player?.alive && player.id === room.playerId
      && player.occupantGeneration === room.occupantGeneration && state.simTime === room.simTime
      && run?.kind === 'survival' && run.ruleset === SWARM_RULESET && run.phase === 'draft'
      && run.seed === room.seed && run.wave === room.wave ? room : null;
  };
  return runNewGameStartTransition({
    guard: runTransitionGuard,
    token: transitionToken,
    async prepareRun() {
      // The veil goes up before the roster clear: a populated sector's entity:destroyed fan-out
      // is a multi-hundred-ms stretch, and it must not brick on the previous screen.
      enterLoadingMode(state, bus);
      if (preparedOpeningRoom) {
        // A graphics Retry gets a new admission generation over the same fitted player.
        // Await the queued loading mode on its owning lane before invoking any room gates.
        physicsPrep = laneRpc('physicsPrep');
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
          opts: opts || {},
          newGamePlus: newGamePlus || null,
        });
        const bootResult = (await physicsPrep)?.result;
        // The per-run boot is its own named stage: init finished under the
        // title, so this rpc is all Launch still waits on besides the render legs.
        writeBootMark('sf:boot:new-game-boot');
        if (!bootResult || bootResult.aborted || !isCurrent()) return;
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
          acceptedOpeningRoom = { playerId: fittedPlayer?.id, occupantGeneration: fittedPlayer?.occupantGeneration,
            simTime: state.simTime, seed: run.seed, wave: run.wave };
        }
        return;
      }
      const bootResult = await runNewGameSimBoot({
        state, helpers, bus, registry, opts: opts || {}, newGamePlus,
        isCurrent: () => runTransitionGuard.isCurrent(transitionToken),
        nextPaint: () => nextPaintSliced(),
        nextFrameTick: () => nextFrame(),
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
      () => waitForInitialAuthoredVisualsWithRetry(
        state,
        () => runTransitionGuard.isCurrent(transitionToken),
        bus,
        'new-game',
      ),
    ),
    waitForWarmup: () => withLoadingGatePulse(
      bus, runTransitionGuard, transitionToken, 'new-game',
      'render-pipelines', 0.78, 'Preparing the visuals',
      (elapsed) => (elapsed > 8000 ? 'Still preparing the visuals' : 'Linking the first-flight render pipelines'),
      () => waitForRequiredOpeningPicture(state, () => runTransitionGuard.isCurrent(transitionToken)),
    ),
    waitForGpuResources: () => withLoadingGatePulse(
      bus, runTransitionGuard, transitionToken, 'new-game',
      'gpu-resources', 0.9, 'Preparing the opening route',
      () => {
        const ledger = state.render && getLoadSession(state.render).census.cookLedger;
        const rows = Array.isArray(ledger) ? ledger.filter((row) => row && row.step && row.step !== 'lane') : [];
        const done = rows.filter((row) => row.outcome === 'resolved' || row.outcome === 'skipped').length;
        return done > 0
          ? `Loading the opening stretch smoothly — ${done} warmup steps finished`
          : 'Loading the opening stretch smoothly';
      },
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
      bootMark(`stage:${stage && stage.id || 'unknown'}`, stage && stage.label);
      if (stage && stage.id === 'authored-library') bootMark('world-built');
      bus.emit('game:loadingProgress', {
        ...stage,
        detail: loadingDetailForStage(stage),
        transition: 'new-game',
        ...(preparedOpeningRoom ? { destination: 'Crucible' } : {}),
      });
    },
    yieldForPresentation: nextPaintSliced,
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
  const emit = () => {
    try {
      if (!runTransitionGuard.isCurrent(transitionToken)) {
        // A leaked pulse (its gate threw before stop ran) must not outlive the
        // transition — self-clear instead of waking every 500 ms forever.
        clearInterval(timer);
        return;
      }
      const detail = detailOf();
      if (detail == null || detail === lastText) return;
      lastText = detail;
      bus.emit('game:loadingProgress', { id, progress, label, detail, transition });
    } catch (_) { /* the pulse is presentation-only; never let it break the gate */ }
  };
  const timer = setInterval(emit, 500);
  if (timer && typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}

function withLoadingGatePulse(bus, runTransitionGuard, transitionToken, transition, id, progress, label, detailOf, gate) {
  const startedMs = nowMs();
  const stop = startLoadingGatePulse(
    bus, runTransitionGuard, transitionToken, transition, id, progress, label,
    () => detailOf(nowMs() - startedMs),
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
  enterLoadingMode(state, bus);
  if (!isCurrent()) return { stale: true };
  Promise.resolve(render?.beginOpeningLoadingAdmission?.()).catch(() => {});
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
    runTransitionGuard.commit(transitionToken, () => {
      enterFlightMode(state, bus, {
        runTransitionGuard, transitionToken, continueSlot: payload.slot || 'latest',
      });
      if (!isCurrent()) return;
      bus.emit('ui:closeAll', {});
      SF_DEBUG_ONLY: if (SF_DEBUG) console.log('[SpaceFace] loaded game entered flight. slot=%s', payload.slot || 'unknown');
    });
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
    await nextPaintSliced();
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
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
    await nextPaintSliced();
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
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
      visualsReady = await waitForInitialAuthoredVisualsWithRetry(
        state,
        () => runTransitionGuard.isCurrent(transitionToken),
        bus,
      );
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
    // Single-frame breath: the gpu-resources boundary below still pays the full
    // paint before the cook — this one only needs to yield.
    await nextFrame();
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
    bus.emit('game:loadingProgress', {
      id: 'gpu-resources',
      progress: 0.9,
      label: 'Preparing the opening route',
      detail: 'Loading the first stretch of space',
      transition: 'continue',
    });
    await nextPaintSliced();
    if (!runTransitionGuard.isCurrent(transitionToken)) return { stale: true };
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

function enterLoadingMode(state, bus) {
  state.render?.cancelOpeningPresentationHold?.();
  const timeEffects = createTimeEffects(state);
  timeEffects.set('runtime:loading', { scale: 0 });
  const previousMode = state.mode;
  laneSetMode(state, bus, 'loading');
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
  if (previousMode !== state.mode) bus.emit('mode:changed', { mode: state.mode, previousMode });
}

function enterFlightMode(state, bus, options = {}) {
  const runTransitionGuard = options && options.runTransitionGuard;
  const transitionToken = options && options.transitionToken;
  const continueSlot = options && options.continueSlot;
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
    error: error && error.message ? error.message : String(error),
    ...(failure || {}),
    text,
  });
  if (runTransitionGuard && !runTransitionGuard.isCurrent(transitionToken)) return false;
  // The loading presenter retains the failure and public Retry/Back actions. Do not replace
  // the failed route with a menu or an expiring toast that loses the original cause.
  return true;
}

async function waitForAuthoredPartLibrary(state) {
  const ready = state && state.render && state.render.authoredPartLibraryReady;
  if (!ready || typeof ready.then !== 'function') return false;
  // No wall race: the library's own promise settles (usable or not), or the load stall watch fails the launch.
  const settlement = await ready.then(
    (value) => ({ settled: true, usable: isAuthoredPartLibraryUsable(value) }),
    () => ({ settled: true, usable: false }),
  );
  if (settlement.usable) return true;

  const retry = state && state.render && state.render.retryAuthoredPartLibrary;
  if (typeof retry !== 'function') return false;
  const retried = retry();
  const retryResult = await Promise.resolve(retried).then(
    (value) => isAuthoredPartLibraryUsable(value),
    () => false,
  );
  if (!retryResult) console.warn('[SpaceFace] authored part library retry did not produce a usable library');
  return retryResult;
}

// Waits for the authored visuals the opening needs to finish staging. There is no wall budget:
// staging pipelines keep running, so the wait ends when they are ready, when the launch is
// replaced (`isCurrent` goes false), or when the load stall watch fails a wedged launch. Once the
// wait runs long the loading line says so.
async function waitForInitialAuthoredVisualsWithRetry(state, isCurrent = null, bus = null, transition = 'continue') {
  const started = nowMs();
  let readiness = authoredVisualReadiness(state);
  let heartbeatLogged = false;
  // The readiness scan is O(entityList) with per-entity status derives — cheap next to the
  // link/compile legs it waits on, and every frame it skips is veil time donated for nothing.
  while (!readiness.pipelineReady) {
    await nextFrame();
    if (isCurrent && !isCurrent()) return false;
    readiness = authoredVisualReadiness(state);
    if (!heartbeatLogged && nowMs() - started > 25000) {
      heartbeatLogged = true;
      console.warn('[SpaceFace] authored visuals still staging after 25s', readiness);
      if (bus && typeof bus.emit === 'function') {
        bus.emit('game:loadingProgress', {
          id: 'authored-visuals',
          progress: 0.5,
          label: 'Building the opening scene',
          detail: 'Still placing ships and stations. Almost there.',
          transition,
        });
      }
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
// rides the one UI frame clock (uiRoot.frame) and leaves it the frame the title is up.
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

// D35/D36: rAF can starve entirely on an occluded or compositor-blocked host while timers keep
// running. A startup wait that only listens to rAF then never settles, and load finalization
// holds the session at mode:'loading' with time frozen. Every frame-wait below therefore pairs
// its rAF with a timer fallback — when frames present normally the timer is a no-op, and under
// starvation the waits resolve at the fallback cadence so their callers' own wall-clock bounds
// still apply instead of the load hanging open.
// Starvation latch shared by the frame waits: when the timer wins twice running the compositor
// is demonstrably starved, so remaining boundaries downgrade to setTimeout(0) — they still
// flush the task queue (worker posts, bus emits) instead of burning the full 48/250ms floor a
// frame wait cannot deliver anyway. A pending probe rAF re-arms the race on real delivery.
let frameWaitStarved = 0;
let frameWaitProbePending = false;

function armFrameWaitProbe() {
  if (frameWaitProbePending || typeof requestAnimationFrame !== 'function') return;
  frameWaitProbePending = true;
  requestAnimationFrame(() => {
    frameWaitProbePending = false;
    frameWaitStarved = 0;
  });
}

function nextFrame() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (viaTimer) => {
      if (done) return;
      done = true;
      frameWaitStarved = viaTimer ? frameWaitStarved + 1 : 0;
      // The rAF path resolves in a fresh background task — an inline resolve
      // runs the awaited boot/restore leg inside this frame's task, pre-present.
      if (viaTimer) resolve();
      else postTaskAtBackgroundPriorityBounded(resolve);
    };
    if (frameWaitStarved >= 2) {
      armFrameWaitProbe();
      setTimeout(() => finish(true), 0);
      return;
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => finish(false));
    setTimeout(() => finish(true), 48);
  });
}

let lastPaintAt = -Infinity;

function nextPaint() {
  if (typeof requestAnimationFrame !== 'function') return delay(0);
  return new Promise((resolve) => {
    let done = false;
    const finish = (viaTimer) => {
      if (done) return;
      done = true;
      frameWaitStarved = viaTimer ? frameWaitStarved + 1 : 0;
      lastPaintAt = nowMs();
      if (viaTimer) resolve();
      else postTaskAtBackgroundPriorityBounded(resolve);
    };
    if (frameWaitStarved >= 2) {
      armFrameWaitProbe();
      setTimeout(() => finish(true), 0);
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => finish(false)));
    // 250 ms ≈ 4 fps: a merely slow compositor still wins the race and gets its real paint;
    // only a starved one gives the boundary up to the timer.
    setTimeout(() => finish(true), 250);
  });
}

// A gate that resolves within a frame slice of the last real paint does not need its own
// double-rAF — the compositor is demonstrably alive, so the progress emit runs synchronously
// and only a genuinely un-painted stretch pays the boundary. ~2 frames each otherwise.
function nextPaintSliced() {
  if (lastPaintAt !== -Infinity && nowMs() - lastPaintAt < 16) return Promise.resolve();
  return nextPaint();
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowMs() {
  return (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
    ? performance.now()
    : Date.now();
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
function showBootError(err, workerRestart) {
  console.error('[boot]', err);
  try { recordRuntimeError('boot failure', err, { silent: true }); } catch (_) { /* the ring is best-effort */ }
  try {
    if (workerRestart?.pending && err?.name !== 'SecondTabError') {
      presentWorkerRestartFailure({ presenter: bootRecoveryPresenter(), session: workerRestart, failure: err });
      return;
    }
    if (workerRestart?.pending) workerRestart.clear();
    const spec = describeBootFailure(err);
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
// Spawn at main module evaluation (adapted site): the title chunk owns
// mountTitle and streams this module in behind the already-mounted title,
// so the first point main.js itself can start the simulation worker is as
// this module evaluates — before boot() runs and before bootBody builds the
// lane. The prepare sent here (once the contract fetch kicked here
// resolves) starts the worker's boot rehearsal at spawn, and the init the
// channel posts right behind it (once its own census fetch lands) builds the
// worker runtime under the title — bootBody's lane adopts both. Launch waits
// out only what remains of the spawn-time budget. bootBody adopts this one
// channel (ctx.simWorkerChannel). Node-side imports have no Worker and
// spawn nothing; a failed spawn leaves the lane's own construction attempt
// to fail boot honestly, exactly as before.
let simWorkerContractPromise = null;
const simWorkerChannel = (() => {
  try {
    if (typeof Worker === 'undefined') return null;
    const laneFlags = resolveSimLaneFlags();
    if (laneFlags.lane !== 'worker') return null;
    // The prepare gate fields mirror simLaneMain's init payload (profile
    // 'production', bootRehearsal for the worker-local clock). Kick the
    // scenario-contract fetch here: the rehearsal host needs the contract
    // document on its init and a browser realm cannot read it off disk, so
    // prepare posts once this resolves — before the init bootBody sends,
    // which awaits the same promise. bootBody reuses it below.
    simWorkerContractPromise = loadScenarioContract(
      new URL('./data/scenarios/47a.scenario.json', import.meta.url), SCENARIO_47A_CONTRACT_PATH);
    simWorkerContractPromise.catch(() => {});
    // Init at title (fh2 …07): the channel builds the whole init payload from
    // these spawn-time fields and posts init right after prepare, so the
    // worker's runtime is ready under the title and Launch waits only on the
    // run itself. The settings snapshot is the title's own: defaults plus the
    // persisted profile, exactly what the title chunk applied. A title edit
    // after this snapshot reaches the worker through the existing title-edit
    // replay at handoff. The init seed is this spawn's wall clock; the run's
    // seed and loadout still ride newGameBoot. The channel fetches its own
    // census copy here — bootBody's loadModelTruthCensus below stays the
    // render side's copy and nothing awaits it before init any more.
    const initSettingsProbe = { settings: defaultSettings() };
    bootstrapProfileSettingsBeforeRegistry(initSettingsProbe);
    return startSimWorker({
      profile: 'production', bootRehearsal: true, contractPromise: simWorkerContractPromise,
      censusUrl: runtimeAssetUrl('src/data/modelTruthCensus.json', import.meta.url),
      initFields: {
        seed: (Date.now() & 0x7fffffff) >>> 0,
        settings: initSettingsProbe.settings,
        timeScale: 0,
        timeEffectsSnapshot: null,
        sab: laneFlags.sab === true,
        extendedFlightTiming: laneFlags.extendedFlightTiming === true,
        domainMirroring: createDomainMirroringProfile(laneFlags.domainProfile || 'station'),
        ...collectSimInitStorageKeys({
          racingKeys: [RACING_RECORD_STORAGE_KEY, RACING_GHOST_STORAGE_KEY],
        }),
      },
    });
  } catch (_) { return null; }
})();
if (!globalThis.__SF_TITLE_HANDOFF__) boot();
