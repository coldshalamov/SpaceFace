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
import { listCampaignSlots } from '../save/saveSlots.js';
import { readTitleSettings } from '../save/store/playerProfile.js';
import { createSaveFileStore, openPageProfile, readPageProfileItem, writePageProfileItem } from '../save/store/saveFileStore.js';
import { importOnce } from '../save/store/importOnce.js';
import { syncSettingToLane } from '../save/profileSettings.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };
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
import { requestUiFrame, startBrowserFrameHost } from './uiFrameClock.js';
import { pageGamepads, registerScreenHandler } from '../core/inputCapture.js';
import { createGameGraphWaves, createEarlyPressCapture, fetchGameGraphAhead, OPENING_SCREEN_ID } from './gameGraphWaves.js';

// main.js (and anything else that loads it) must not boot on its own once the title owns the page.
globalThis.__SF_TITLE_HANDOFF__ = true;

// Only the title's focus ladder is specific to cold boot. The page keeps the
// capture across adoption so a held door press cannot also activate its target.
export function createTitleInput({ document: doc, window: win = doc.defaultView, ctx = {} }) {
  const capture = pageGamepads(ctx);
  const stopWatchingPads = capture.watchConnections(win);
  let stopped = false;
  let previous = null;
  let direction = null;
  let nextRepeat = Infinity;
  // The cold title cannot import the full gamepad mapper. Hand its last
  // deliberate input to the live prompt owner when the game adopts this page.
  function used(device) {
    if (ctx.titlePromptDevice === device) return;
    ctx.titlePromptDevice = device;
    if (device === 'gamepad') doc.documentElement?.classList?.add('sf-gamepad-focus');
    else doc.documentElement?.classList?.remove('sf-gamepad-focus');
  }
  function blur() {
    capture.blur();
    previous = direction = null;
    nextRepeat = Infinity;
  }
  const detach = registerScreenHandler({
    getScreenId: () => 'mainMenu', onBlur: blur, onFocus: capture.focus,
    onKeyCapture(event) {
      // A pad move sends a synthetic arrow to the title ladder below.
      if (event.isTrusted) used('kbm');
    },
    onPointerCapture(event, type) {
      if (type === 'pointerdown') used(event.pointerType === 'touch' ? 'touch' : 'kbm');
    },
  }, win);

  function activate(key) {
    used('gamepad');
    const active = doc.activeElement;
    if (!active || active === doc.body || !active.matches?.('button[data-action], [data-action][tabindex], a[href]')) {
      if (key === 'Escape') return;
      const first = doc.querySelector('[data-screen="mainMenu"] .dp-lit__item--primary')
        || doc.querySelector('[data-screen="mainMenu"] button[data-action]');
      first?.focus({ preventScroll: true });
    } else if (key) {
      const KeyEvent = doc.defaultView?.KeyboardEvent || globalThis.KeyboardEvent;
      if (KeyEvent) active.dispatchEvent(new KeyEvent('keydown', { key, bubbles: true, cancelable: true }));
    } else active.click();
  }

  function poll(now) {
    if (stopped || ctx.state?.settings?.controls?.gamepad?.enabled === false) return;
    // A browser can deliver blur and never the matching focus.
    if (capture.blurred && doc.hasFocus?.() === true) capture.focus();
    if (capture.blurred) return;
    const { pads } = capture.poll(win?.navigator);
    let confirm = false, back = false;
    let up = false, down = false, left = false, right = false;
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad) continue;
      const { buttons, axes } = pad;
      // A browser hides a pad until its first button, so after the first poll a pad
      // that just appeared brings that press with it.
      if (previous) {
        const was = previous[i]?.id === pad.id ? previous[i].buttons : [];
        confirm ||= (buttons[0]?.pressed && !was[0]?.pressed)
          || (buttons[9]?.pressed && !was[9]?.pressed);
        back ||= buttons[1]?.pressed && !was[1]?.pressed;
      }
      up ||= !!buttons[12]?.pressed || axes[1] < -0.5;
      down ||= !!buttons[13]?.pressed || axes[1] > 0.5;
      left ||= !!buttons[14]?.pressed || axes[0] < -0.5;
      right ||= !!buttons[15]?.pressed || axes[0] > 0.5;
    }
    const vertical = up === down ? null : up ? 'ArrowUp' : 'ArrowDown';
    const want = vertical || (left === right ? null : left ? 'ArrowLeft' : 'ArrowRight');
    if (!previous) direction = want; // Already down at startup is not a press.
    previous = pads;
    if (back) return activate('Escape');
    if (direction !== want) {
      direction = want;
      nextRepeat = now + 360;
      if (want) activate(want);
    } else if (want && now >= nextRepeat) {
      nextRepeat += 120;
      activate(want);
    }
    if (confirm && !stopped) activate();
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    detach();
    stopWatchingPads?.();
    previous = direction = null;
    capture.handoff();
  }
  return { poll, stop, isStopped: () => stopped };
}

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
export async function mountTitle({ document: doc = document, window: win = window, workerRestart, frameHost = startBrowserFrameHost(win) } = {}) {
  bootMark('title-entry-begin');
  installGlobalErrorBoundary();
  // The shell's quit hook: until main.js registers the real one (save flush) a Quit from the title
  // must not hang waiting for a handler that does not exist yet.
  try { win.spacefaceShell?.onPrepareQuit?.(async () => ({ ok: true })); } catch { /* no shell */ }

  const state = createTitleState();
  const files = createSaveFileStore();
  // The very first settings read and Continue list must see the imported files.
  let legacyImportIssue;
  try { legacyImportIssue = await importOnce(files); }
  catch (error) { console.warn('[save] Legacy import incomplete, will retry on launch', error); }
  let legacyStorage = null;
  try { legacyStorage = win.localStorage ?? null; } catch { /* private window */ }
  const pageProfile = openPageProfile(files.profile(), {
    legacyStorage,
    origin: win.spacefaceShell ? 'electron' : win.location?.origin || 'browser',
  });
  const [titleSettings] = await Promise.all([readTitleSettings(files.profile()), pageProfile.ready]);
  bootstrapProfileSettingsBeforeRegistry(state, titleSettings);
  try { win.spacefaceShell?.onPrepareQuit?.(() => pageProfile.flush()); } catch { /* no shell */ }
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
  // Continue is already interactive while the worker registry streams in.
  const save = { listSlots: () => listCampaignSlots(files) };
  const registry = { get: name => name === 'save' ? save : null };
  const ctx = { state, bus, three: null, registry, helpers: { prepareLocale: ensureLocaleReady }, timeEffects, simLane: 'worker',
    pageProfile, legacyImportIssue,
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

  const content = createTitleContentLeg({ win, doc, profile: pageProfile });
  frameHost.setTitleInput(createTitleInput({ document: doc, window: win, ctx }));

  // The one dwell runner, and the game graph as its first lane.
  const runner = getTitleDwellRunner();
  const waves = createGameGraphWaves({ runner, now: () => (win.performance?.now?.() ?? Date.now()) });
  runner.registerLane(waves.lane);

  // A press that needs the game before the stream is done: finish the graph now behind the veil (the
  // loading presenter raises it on game:load / game:new and on mainMenu's opening-screen progress)
  // and keep the press for the game to answer. A press that leaves the title also stops the dwell.
  const early = createEarlyPressCapture({
    bus, runner, waves, onPress() { content.stop(); bootMark('title-early-press'); },
  });

  // Hover and focus aim the dwell at a door (a no-op while the graph is the only lane). The same signal
  // re-aims the hull preload at that door at once (FX-52: the lit door is the destination); only a pick
  // ('setup') remembers it as the last door.
  bus.on('ui:titleDoorIntent', ({ door, source } = {}) => {
    if (source === 'setup') content.promote(door);
    else content.prefer(door);
    try { runner.focusDoor(door, { source: source === 'hover' ? 'hover' : 'focus' }); } catch { /* optional */ }
  });

  const handoff = {
    state, ctx, bus, runner, waves, timeEffects, pageProfile, files,
    stage: adoption.stage, screenManager: adoption.screenManager,
    loadingPresenter, failurePresenter, startupReportControl, workerRestart,
    adoption,
    frameHost,
    // May boot progress paint the loading veil? Only when the player raised it for a game start. A veil raised
    // for a screen (mainMenu's opening-screen) belongs to that press: boot progress re-staging it would stop
    // ui:screenLoadingDone from lowering it when the screen opens.
    veilUp: () => overlayIsUp(doc) && (early.leaving() || early.kind() !== OPENING_SCREEN_ID),
    /** The presses made before the game could answer; capture ends here. */
    takeIntents: () => early.take(),
    /** Settings edits made on the title, once each (the last value wins); capture ends here. */
    takeSettingsEdits() { settingsLive = false; const list = [...settingsEdits.values()]; settingsEdits.clear(); return list; },
    /** Re-emit them now that the game's listeners exist. */
    replayIntents(list = []) { for (const { name, payload } of list) bus.emit(name, payload); },
    replaySettingsEdits(list = [], writeSetting = null) {
      for (const payload of list) {
        syncSettingToLane(state, payload, writeSetting);
        bus.emit('settings:changed', payload);
      }
    },
  };

  // Open the title: the main menu on the stack, the veil down, the dwell started.
  adoption.screenManager.pushScreen('mainMenu');
  // The plate layer stands from the first frame (its DOM rides the menu mount); the title entry
  // owns only the stage line under it, mirroring the live boot ledger after Launch.
  wireTitlePlateStageLabel(doc);
  bootMark('title-mounted');
  await presentTitle({ doc, loadingPresenter, runner, early, content });

  const gameReady = (async () => {
    if (workerRestart?.pending || (SF_DEV && DEV_ROUTE_RE.test(win.location?.search || ''))) early.press('recovery-or-dev-route');
    await waves.ready;
    bootMark('game-graph-streamed');
    const { bootGameRuntime } = await import('../main.js');
    content.stop();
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

// Both doors have one default player hull. Pull only those GLBs through the same relative URLs and
// HTTP cache as fetchVerifiedRenderBytes. Never pull the arena, textures, metadata or a save here.
export function createTitleContentLeg({ win, doc, profile } = {}) {
  let selected = null;
  let current = null;
  let stopped = false;
  let pending = null;
  async function fetchHulls() {
    const connection = win.navigator?.connection;
    if (stopped || doc.hidden || !/^https?:$/.test(win.location?.protocol)
        || !win.fetch || connection?.saveData || /2g/.test(connection?.effectiveType)) return;
    let forecast = 'swarm';
    if (readPageProfileItem(STORAGE_KEYS.pageKeys.lastDoor, profile) === 'adventure') forecast = 'adventure';
    const { lookupAsset } = await import('../render/assetIndex.js');
    const first = selected || forecast;
    let budget = 1024 * 1024;
    for (const door of [first, first === 'swarm' ? 'adventure' : 'swarm']) {
      if (stopped || doc.hidden || (selected && selected !== door)) return;
      const row = lookupAsset(door === 'swarm' ? 'hornet-production-v1' : 'kestrel');
      if (!row?.releaseGlb || !(row.bytes > 0 && row.bytes <= budget)) continue;
      budget -= row.bytes;
      const controller = new AbortController();
      current = { door, controller };
      try {
        const response = await win.fetch(row.releaseGlb, {
          cache: 'force-cache', priority: selected ? 'auto' : 'low', signal: controller.signal,
        });
        if (!response.ok || /no-store/i.test(response.headers.get('cache-control'))) {
          controller.abort();
          return;
        }
        await response.arrayBuffer();
        bootMark('boot:content-fetched', door);
      } catch {
        if (!controller.signal.aborted) return;
      } finally {
        current = null;
      }
    }
  }
  return {
    start() { return pending ??= fetchHulls().catch(() => {}); },
    promote(door) {
      if (door !== 'swarm' && door !== 'adventure') return;
      try { writePageProfileItem(STORAGE_KEYS.pageKeys.lastDoor, door, profile); } catch { /* optional */ }
      this.prefer(door);
    },
    /** Fetch this door's hull first from now on, without remembering it as the last door. */
    prefer(door) {
      if ((door !== 'swarm' && door !== 'adventure') || selected === door) return;
      selected = door;
      if (current && current.door !== door) current.controller.abort();
    },
    stop() { stopped = true; current?.controller.abort(); },
  };
}

// The first RAF lowers the veil. Keep both the graph hints and the shared transcoder off that
// paint. A press before either frame already owns the veil and is draining the same graph; if it
// keeps the player on the title, the dwell and the decoders still start behind that veil.
export async function presentTitle({
  doc, loadingPresenter, runner, early, content,
  warmDecoders = () => import('../render/assetLoader.js').then((loader) => {
    if (!early.leaving()) return loader.prewarmAuthoredAssetDecoders();
  }),
}) {
  // Let the menu lay out behind the opaque hangar before this same frame lifts it.
  const overlay = doc.getElementById?.('boot-overlay');
  if (!early.pressed() && overlay?.dataset) overlay.dataset.veilScene = '1';
  await new Promise(requestUiFrame);
  function stream() {
    const loadSourceModules = typeof __SPACEFACE_PRODUCTION__ !== 'undefined' && __SPACEFACE_PRODUCTION__
      ? undefined : () => import('./gameGraphModules.js');
    // Even an immediate press needs concurrent byte fetches. Its wave evaluation is sequential.
    fetchGameGraphAhead({ document: doc, base: import.meta.url, loadSourceModules });
    if (early.leaving()) return;
    content.start();
    warmDecoders().catch((error) => console.warn('[title] authored decoder pre-warm unavailable', error));
  }
  if (early.leaving()) return stream();
  // A veil raised for a screen belongs to that press; the screen lowers it when it opens.
  if (!early.pressed()) {
    loadingPresenter.hide({ dissolve: true });
    bootMarkOnce('title-visible');
    bootMarkOnce('title-interactive');
  }
  runner.start();
  requestUiFrame(stream);
}
