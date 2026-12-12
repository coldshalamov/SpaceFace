// TITLE ENTRY: the first thing the player can use, and the only thing the boot page waits for.
//
// bootEntry.js imports this file instead of the game. It builds the title the way the game will
// find it later: ONE event bus, ONE plain state object, ONE ctx, the screen manager with the main
// menu on it, the loading presenter and the failure pane. It imports no simulation, system, AI,
// combat, render or vendor code (test/boot-chunk-split.test.mjs walks the closure and fails on
// any), so the page needs ~100 small modules before the doors are live instead of ~2,000.
//
// Behind the title the game graph streams in (gameGraphWaves.js, one small wave per presented
// frame on the title dwell runner). When the last wave has evaluated, main.js's bootGameRuntime()
// adopts everything built here (same bus, state, ctx, stage, screen manager, loading presenter,
// failure pane and dwell runner) and starts the game under the title without a second title.
//
// Play before the stream finishes: any press that needs the game (Continue, New Game, Swarm,
// Load, Settings, Help...) aborts the dwell, the loading veil goes up, the remaining waves are
// imported at once behind it, and the press is carried over to the game when it boots.

import { bootMark, bootMarkOnce } from '../core/bootTimeline.js';
import { bootLedger } from '../core/loadSession.js';
import { createBus } from '../core/eventBus.js';
import { createTimeEffects } from '../core/timeEffects.js';
import { defaultSettings } from '../core/defaultSettings.js';
import { bootstrapProfileSettingsBeforeRegistry } from '../core/graphicsProfileBootstrap.js';
import { installGlobalErrorBoundary, attachErrorBoundary } from '../core/errorBoundary.js';
import { SF_DEV } from '../core/devMode.js';
import { getTitleDwellRunner } from '../core/titleDwellRunner.js';
import { ensureLocaleReady, setGameLocale, startupLocale } from '../localization/sourceText.js';
import { applyAccessibility } from './accessibility.js';
import { ensureStylesheet as ensureStationStylesheet } from './station/stationStyles.js';
import { ensureHudStylesheet } from './views/hudStylesheet.js';
import { bindSound, bindTemperature } from './kit/index.js';
import { bindConfirmBus } from './confirm.js';
import { createStage } from './stage.js';
import { createScreenManager } from './screenManager.js';
import { mainMenuScreen } from './screens/mainMenu.js';
import { createLoadingPresenter } from './loadingPresenter.js';
import { mountStartupReportControl } from './startupReportControl.js';
import { createRuntimeFailurePresenter, describeBootFailure } from './runtimeFailurePresenter.js';
import { presentWorkerRestartFailure } from './bootStartupFailure.js';
import { pumpUiFrame } from './uiFrameClock.js';
import { createTitlePadPoller } from './titlePadPoller.js';
import { createGameGraphWaves, createEarlyPressCapture, fetchGameGraphAhead, OPENING_SCREEN_ID } from './gameGraphWaves.js';

// main.js (and anything else that loads it) must not boot on its own once the title owns the page.
globalThis.__SF_TITLE_HANDOFF__ = true;

/**
 * Mirror the live boot-stage label under the title plate (titleDoorsLayouts' `.sf-title-plate__stage`).
 * The source is the same ledger the loading presenter reads (`bootLedger.label()`): while a launch
 * stage is running the line names it, and the moment no stage is open the line clears and hides —
 * so on the ordinary title dwell there is no line at all, and after Launch the plate names the wait
 * in the same plain words as the veil. The element is re-queried on every ledger change, so wiring
 * before the menu mounts (plate included) is safe. Returns the unsubscribe function.
 */
export function wireTitlePlateStageLabel(doc = document, ledger = bootLedger) {
  if (!doc || typeof doc.querySelector !== 'function' || !ledger || typeof ledger.label !== 'function') return () => {};
  const paint = () => {
    let el = null;
    try { el = doc.querySelector('[data-title-plate-stage]'); } catch { el = null; }
    if (!el) return;
    const label = ledger.label();
    if (label) { el.textContent = label; el.hidden = false; }
    else { el.textContent = ''; el.hidden = true; }
  };
  paint();
  const off = typeof ledger.onChange === 'function' ? ledger.onChange(paint) : null;
  return () => { try { off?.(); } catch { /* a ledger's own problem */ } };
}

/** Query flags whose route boots the game straight away (nothing to wait on at the title). */
const DEV_ROUTE_RE = /[?&](dev|swarmRound|sector)=/;

function overlayIsUp(doc) {
  const overlay = doc.getElementById?.('boot-overlay');
  return !!overlay && overlay.style.display !== 'none' && !overlay.classList.contains('hidden');
}

/** The state the title needs: what mainMenu, the screen manager, the stage and the presenter read. */
function createTitleState() {
  return {
    mode: 'menu',
    settings: defaultSettings(),
    ui: {
      screenStack: [], docked: false, dockedStationId: null, dockInRange: false, dockInRangeStationId: null,
      activeStationTab: 'market', radarRange: 4000, toasts: [], alerts: [], trackedMissionId: null, mapOpenIntent: null,
    },
    render: {},
    world: { sectors: {}, currentSectorId: null },
  };
}

/**
 * Build the title and start streaming the game behind it. Resolves when the title is interactive;
 * `gameReady` settles when the game has booted under it (rejects on a load failure, which the
 * failure pane has already presented).
 */
export async function mountTitle({ document: doc = document, window: win = window, workerRestart } = {}) {
  bootMark('title-entry-begin');
  installGlobalErrorBoundary();
  // The shell's quit hook: until main.js registers the real one (save flush) a Quit from the title
  // must not hang waiting for a handler that does not exist yet.
  try { win.spacefaceShell?.onPrepareQuit?.(async () => ({ ok: true })); } catch { /* no shell */ }

  const state = createTitleState();
  bootstrapProfileSettingsBeforeRegistry(state);
  bootMark('title-state-created');
  await ensureLocaleReady(state.settings?.locale || startupLocale);
  setGameLocale(state.settings?.locale || startupLocale);
  bootMark('locale-ready', state.settings?.locale || startupLocale);
  applyAccessibility(state.settings);
  ensureStationStylesheet();
  ensureHudStylesheet();

  const bus = createBus();
  attachErrorBoundary({ getState: () => state });
  const timeEffects = createTimeEffects(state);
  const ctx = { state, bus, three: null, registry: null, helpers: { prepareLocale: ensureLocaleReady }, timeEffects, simLane: 'worker',
    // The doors are live from the first frame; a press on a screen that is not registered yet waits for it
    // behind the loading veil. uiRoot clears this once the game's screens are registered.
    gameStreaming: true };
  // Settings the player changes on the title (the First Light offer) reach the save owner only after the game
  // boots; they are kept here and re-emitted then, so the choice is persisted like any other.
  const settingsEdits = new Map();
  let settingsLive = true;
  bus.on('settings:changed', (payload) => {
    applyAccessibility(state.settings);
    if (settingsLive && payload && typeof payload === 'object') settingsEdits.set(`${payload.section}:${payload.key}`, payload);
  });

  const adoption = {
    stage: null, screenManager: null, confirmBusOff: null, kitSoundDispose: null, kitTemperature: null,
  };
  adoption.stage = createStage(ctx);
  ctx.stage = adoption.stage;
  try { adoption.kitSoundDispose = bindSound(bus); } catch (error) { console.warn('[title] kit sound bind failed', error); }
  try { adoption.kitTemperature = bindTemperature(bus, state); } catch (error) { console.warn('[title] kit temperature bind failed', error); }
  adoption.confirmBusOff = bindConfirmBus(bus);
  adoption.screenManager = createScreenManager(ctx);
  ctx.screenManager = adoption.screenManager;
  ctx.screens = adoption.screenManager;
  adoption.screenManager.register(mainMenuScreen);
  ctx.titleAdoption = adoption;

  const loadingPresenter = createLoadingPresenter({ document: doc, bus, state });
  const startupReportControl = mountStartupReportControl({ document: doc, state, bus });
  const failurePresenter = createRuntimeFailurePresenter({ document: doc, getDiagnosticsState: () => state });

  // The one frame clock the title's springs, text effects and dwell runner ride, until the game
  // loop's uiRoot.frame takes the pump over (stopTitleClock runs just before startLoop).
  let clockFrame = 0;
  let clockOn = true;
  // The controller on the title: polled in this same frame until the game's own pad input takes over.
  const padPoller = createTitlePadPoller({ document: doc, navigator: win.navigator });
  const pump = (now) => {
    clockFrame = 0;
    if (!clockOn) return;
    try { pumpUiFrame(now); } catch (error) { console.warn('[title] frame pump failed', error); }
    try { padPoller.poll(now); } catch (error) { console.warn('[title] pad poll failed', error); }
    if (clockOn) clockFrame = win.requestAnimationFrame(pump);
  };
  clockFrame = win.requestAnimationFrame(pump);
  const stopTitleClock = () => {
    clockOn = false;
    padPoller.stop();
    if (clockFrame) { win.cancelAnimationFrame?.(clockFrame); clockFrame = 0; }
  };

  // The one dwell runner, and the game graph as its first lane.
  const runner = getTitleDwellRunner();
  const waves = createGameGraphWaves({ runner, now: () => (win.performance?.now?.() ?? Date.now()) });
  runner.registerLane(waves.lane);

  // A press that needs the game before the stream is done: stop the dwell, finish the graph now
  // behind the veil (the loading presenter raises it on game:load / game:new and on mainMenu's
  // opening-screen progress), and keep the press for the game to answer.
  const early = createEarlyPressCapture({
    bus, runner, waves, onPress: () => bootMark('title-early-press'),
  });

  // Hover and focus aim the dwell at a door (a no-op while the graph is the only lane).
  bus.on('ui:titleDoorIntent', ({ door, source } = {}) => {
    try { runner.focusDoor(door, { source: source === 'hover' ? 'hover' : 'focus' }); } catch { /* optional */ }
  });

  const handoff = {
    state, ctx, bus, runner, waves, timeEffects,
    stage: adoption.stage, screenManager: adoption.screenManager,
    loadingPresenter, failurePresenter, startupReportControl, workerRestart,
    adoption,
    stopTitleClock,
    // May boot progress paint the loading veil? Only when the player raised it for a game start. A veil raised
    // for a screen (mainMenu's opening-screen) belongs to that press: boot progress re-staging it would stop
    // ui:screenLoadingDone from lowering it when the screen opens.
    veilUp: () => overlayIsUp(doc) && early.kind() !== OPENING_SCREEN_ID,
    /** The presses made before the game could answer; capture ends here. */
    takeIntents: () => early.take(),
    /** Settings edits made on the title, once each (the last value wins); capture ends here. */
    takeSettingsEdits() { settingsLive = false; const list = [...settingsEdits.values()]; settingsEdits.clear(); return list; },
    /** Re-emit them now that the game's listeners exist. */
    replayIntents(list = []) { for (const { name, payload } of list) bus.emit(name, payload); },
    replaySettingsEdits(list = []) { for (const payload of list) bus.emit('settings:changed', payload); },
  };

  // Open the title: the main menu on the stack, the veil down, the dwell started.
  adoption.screenManager.pushScreen('mainMenu');
  // The plate layer stands from the first frame (its DOM rides the menu mount); the title entry
  // owns only the stage line under it, mirroring the live boot ledger after Launch.
  wireTitlePlateStageLabel(doc);
  bootMark('title-mounted');
  // The bytes of the whole game stream in at full speed from here; only evaluation is paced by frames.
  // The release page already holds the chunk URLs. Only raw source needs the file list.
  const loadSourceModules = typeof __SPACEFACE_PRODUCTION__ !== 'undefined' && __SPACEFACE_PRODUCTION__
    ? undefined : () => import('./gameGraphModules.js');
  fetchGameGraphAhead({ document: doc, base: import.meta.url, loadSourceModules });
  // DECODER-PREWARM: the shared Basis transcoder and every pool worker start behind the boot veil,
  // before the first presented title frame. Left lazy, the first decoded texture paid up to 286 ms
  // of worker start-up on the presented thread. One boot function, awaited once; a host without a
  // usable WebGL probe keeps its lazy first-decode path.
  try {
    const { prewarmAuthoredAssetDecoders } = await import('../render/assetLoader.js');
    await prewarmAuthoredAssetDecoders();
  } catch (error) { console.warn('[title] authored decoder pre-warm unavailable', error); }
  await new Promise((resolve) => win.requestAnimationFrame(() => resolve()));
  loadingPresenter.hide();
  bootMarkOnce('title-visible');
  bootMarkOnce('title-interactive');
  runner.start();

  const gameReady = (async () => {
    if (workerRestart?.pending || (SF_DEV && DEV_ROUTE_RE.test(win.location?.search || ''))) early.press('recovery-or-dev-route');
    await waves.ready;
    bootMark('game-graph-streamed');
    const { bootGameRuntime } = await import('../main.js');
    await bootGameRuntime(handoff);
    return true;
  })();
  gameReady.catch((error) => {
    console.error('[SpaceFace] game graph failed to load', error);
    early.release();
    try {
      if (workerRestart?.pending) presentWorkerRestartFailure({ presenter: failurePresenter, session: workerRestart, failure: error });
      else failurePresenter.show(describeBootFailure(error));
    } catch (paneError) { console.error('[title] failure pane unavailable', paneError); }
  });

  return { handoff, gameReady };
}
