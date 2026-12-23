// The `ui` system (ARCHITECTURE §5, manifest src/ui/uiRoot.js).
//
// init(ctx): mount the HUD into #hud, build the ScreenManager, wire toasts/alerts + the UI key
// router, register every modal screen, and react to dock / mode events. frame(dt,state) is the
// per-render-frame cheap HUD path (called by the loop via registry.renderUpdate).
//
// UI emits intents only; it never mutates owned sim state (§0.6, §5). The one documented write
// is ui.docked + dock flow (this system owns ui.* transient fields).
//
// Modal screens live in src/ui/screens/* and are registered dynamically so a screen module that
// is missing or throws on import/register does NOT break the HUD or the other screens.

import { createScreenManager } from './screenManager.js';
import { installUiFeel } from './uiFeel.js';
import { registerScreenHandler } from '../core/inputCapture.js';
import { pickBuildName, SWARM_BUILD_NAMES, swarmRankCapFor, swarmRankCardIds, swarmRunRank } from '../data/swarmRanks.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { applyFirstHourDefaults } from '../data/firstHourProfileKeys.js';
import { laneWriteSetting } from '../core/simLaneSharedCommands.js';
import { pullAfterLayout } from './hudAvoidRects.js';
import { commitDockedUiState } from './dockStateCommit.js';
import { createEntityLinks } from './entityLinks.js';
import { mountWhyReveal } from './whyReveal.js';
import { createUiInput } from './input.js';
import { isConfirmOpen, bindConfirmBus } from './confirm.js';
import { setPromptScheme, setPromptBindings } from './controlPrompts.js';
import { ensureHudStylesheet } from './views/hudStylesheet.js';
import { isHostileToPlayer, isWreckLike, SCANNER_CONTACT_RANGE } from '../systems/scanner.js';
import { targetDisplayName } from './targetPanel.js';
import { postTaskAtBackgroundPriorityBounded } from '../core/backgroundPost.js';
import { dedupError } from '../core/warnDedup.js';
import { SF_DEV } from '../core/devMode.js';
import {
  presentationAllowsPlayerFacingAction,
  presentationAllowsTargetLock,
} from '../core/presentationAdmission.js';
import { verbAcceptsType } from '../data/interactionDescriptorCatalog.js';
import { listSelectableComponents, nextComponentSelection } from '../systems/interactionDescriptors.js';
import { isUiCommandTarget, shouldNeutralizeFlightInput } from '../data/inputCapturePredicates.js';
import { isPirateDisengaged } from '../systems/pirateDisengage.js';
import { isMapScreenId, openGalaxyMap } from './mapAuthority.js';
import { installSandboxGameStartedHook } from './sandbox/sandboxSetup.js';
import { completeRacingLaunch, noteRacingNewGame } from './racingLaunch.js';
import { mountRacingHud } from './racingHud.js';
import { installPhysicsVenueHooks, mountPhysicsVenueHud } from './physicsVenues.js';
import { mountSpectrumOverlay } from '../render/spectrum/overlay.js';
import { mountAgentFeedback } from './agentFeedback.js';
import { createPhysicalJobsPrompt } from './physicalJobsPrompt.js';
import { createBlackFlagPrompt } from './blackFlag.js';
import { createLogbookRecap } from './logbookRecap.js';
import { mountProExperiencesBrowser } from '../features/proExperiencesBrowser.js';
// PORT-PRO-FIVE TOWJAW: the fight's warning geometry overlay. In the worker lane the
// runtime lives sim-side, so the mount is driven from the mirrored towjawView root.
import { getActiveTowjawRuntime, mountTowjawPresentation } from '../features/towjaw/index.js';
// PORT-PRO-FIVE BLACKBOX RUNS: the wreck instrument projects the authored body's
// real positions through the shared worldToScreen helper; hud.js owns no timer.
import { createDerelictExpeditionHud } from '../features/derelictExpedition/hud.js';
import { BLACKBOX_RUNS_SITE } from '../features/derelictExpedition/site.js';
import { bindSound, bindTemperature } from './kit/index.js';
import { indexedShipLikeScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { contactCensus } from './contactCensus.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { laneInputWrite, laneSetComponentSelection, laneTargetWritePending } from '../core/simLaneCommands.js';
import { occupantGenerationOf } from '../core/entity.js';
import { targetIdentityGeneration } from '../ai/perception.js';
import { concealedFromPlayer, selectionIsRecycled, selectionRetired } from '../combat/targetIdentity.js';
import { flightCursorMode, installNativeFlightCursor } from './flightCursor.js';
import { saveErrorText, saveRetryNotice, saveSlotLabel, shouldToastSaveError } from './saveFeedback.js';
import { installWindowTitle, readWindowTitleView } from './windowTitle.js';
import { inSwarmRun } from './swarmGlass.js';
import { installStationExitGate } from './station/stationHubModel.js';

export { saveErrorText };

// Presentation owns the pointer's location independently of transient gameplay input.
// Menus, focus release and input fences clear input.pointerScreen.active without moving
// the mouse, so that flag must never decide whether the player's target cursor exists.
export function createFlightPointerTracker(win, doc) {
  const pointer = { x: 0, y: 0, active: false, focused: !doc.hasFocus || doc.hasFocus() };
  let seen = false;
  let inside = false;
  const refresh = () => { pointer.active = seen && inside && pointer.focused; };
  const move = (event) => {
    if (event.pointerType === 'touch' || doc.pointerLockElement
      || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.focused = !doc.hasFocus || doc.hasFocus();
    seen = true;
    inside = true;
    refresh();
  };
  const blur = () => { pointer.focused = false; refresh(); };
  const focus = () => { pointer.focused = true; refresh(); };
  const leave = (event) => {
    if (event.relatedTarget != null) return;
    inside = false;
    refresh();
  };
  const bindings = [
    [win, 'pointermove', move, true], [win, 'mousemove', move, true], [win, 'mousedown', move, true],
    [win, 'blur', blur, false], [win, 'focus', focus, false], [doc, 'mouseout', leave, false],
  ];
  for (const [target, type, listener, capture] of bindings) target.addEventListener(type, listener, capture);
  return {
    pointer,
    destroy() {
      for (const [target, type, listener, capture] of bindings) target.removeEventListener(type, listener, capture);
    },
  };
}

// Page-side owner of the canvas pointer lock. The worker simulation owns state.input.autoFire
// only and never touches the pointer-lock API or page focus; this lease belongs to the page.
// The lock is legitimate only in combat-stick mode during visible, focused pure flight — the
// deterministic state check stays free of page visibility facts.
function modalChromeActive(doc) {
  const body = doc && doc.body;
  return !!(body && body.classList && (body.classList.contains('ui-modal-open')
    || body.classList.contains('ui-live-screen')));
}

export function pointerLockIsLegitimate(state, visible = true, doc = null) {
  if (!visible || !state || !state.input || state.input.autoFire !== true) return false;
  if (shouldNeutralizeFlightInput(state, modalChromeActive(doc))) return false;
  if (doc) {
    if (doc.hidden === true) return false;
    if (typeof doc.hasFocus === 'function' && !doc.hasFocus()) return false;
  }
  return true;
}

// One page owner for the pointer-lock lease: release on blur, menu, hidden page and a
// late-landing grant; never initiate a new lock while the simulation runs in its worker.
export function createPointerLockWatchdog({
  state = null, bus = null,
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
  workerLane = true,
} = {}) {
  const cleanups = [];
  let destroyed = false;
  let wasAutoFire = !!(state && state.input && state.input.autoFire === true);
  const canvas = () => (doc && typeof doc.getElementById === 'function' ? doc.getElementById('gl-canvas') : null);
  const lockHeld = () => {
    const c = canvas();
    return !!(doc && c && doc.pointerLockElement === c);
  };
  const release = () => {
    if (!doc) return;
    if (lockHeld() && typeof doc.exitPointerLock === 'function') {
      try { doc.exitPointerLock(); } catch (_) { /* the render watchdog retries */ }
    }
  };
  const request = () => {
    if (destroyed || workerLane) return;
    const c = canvas();
    if (!c || doc.pointerLockElement === c || typeof c.requestPointerLock !== 'function') return;
    try {
      const pending = c.requestPointerLock();
      if (pending && typeof pending.then === 'function') {
        pending.then(() => {
          if (!lockHeld()) return;
          if (destroyed || !pointerLockIsLegitimate(state, true, doc)) release();
        }, () => {});
      }
    } catch (_) { /* Unlocked relative mouse motion remains a supported path. */ }
  };
  const sync = (visible = true) => {
    if (destroyed) return;
    const legitimate = pointerLockIsLegitimate(state, visible, doc);
    if (lockHeld() && !legitimate) release();
    const autoFire = !!(state && state.input && state.input.autoFire === true);
    // A new lock starts only when the mode turns on, and never in worker play. Focus return
    // and the render loop alone cannot recapture the mouse.
    if (autoFire && !wasAutoFire && legitimate) request();
    wasAutoFire = autoFire;
  };
  const onPointerLockChange = () => {
    if (destroyed || !lockHeld()) return;
    if (!pointerLockIsLegitimate(state, true, doc)) release();
  };
  const onVisibility = () => {
    if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) release();
  };
  const onPointerDown = (e) => {
    if (destroyed || workerLane) return;
    if (!state || !state.input || state.input.autoFire !== true || lockHeld()) return;
    if (!pointerLockIsLegitimate(state, true, doc) || isUiCommandTarget(e && e.target)) return;
    request();
  };
  const listen = (target, type, handler, options) => {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener?.(type, handler, options));
  };
  const subscribe = (event, handler) => {
    if (!bus || typeof bus.on !== 'function') return;
    const off = bus.on(event, handler);
    cleanups.push(() => { try { off?.(); } catch (_) {} });
  };
  listen(doc, 'pointerlockchange', onPointerLockChange);
  listen(win, 'blur', release);
  listen(win, 'pagehide', release);
  listen(doc, 'visibilitychange', onVisibility);
  listen(doc, 'mousedown', onPointerDown, { capture: true });
  subscribe('sim:pause', release);
  subscribe('mode:changed', ({ mode } = {}) => { if (mode !== 'flight') release(); });
  subscribe('ui:screenTop', ({ id } = {}) => { if (id) release(); });
  subscribe('dock:docked', release);
  subscribe('save:restoring', release);
  subscribe('save:loaded', release);
  return {
    sync,
    request,
    release,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      release();
      for (const off of cleanups.splice(0)) off();
    },
  };
}

// Only the explicitly toggled combat stick centers the sight. Ordinary mouse flight
// follows presentation's real pointer, including while gameplay pointer state is cleared.
export function flightReticlePosition(state, width, height, visualPointer) {
  const input = state && state.input;
  if (input && input.autoFire) return { x: width * 0.5, y: height * 0.5 };
  const pointer = visualPointer || (input && input.pointerScreen);
  if (!pointer || !pointer.active || !Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)
    || pointer.x < 0 || pointer.y < 0 || pointer.x > width || pointer.y > height) return null;
  return { x: pointer.x, y: pointer.y };
}

// CONTROLLER-1: stick aim has no mouse pointer — the sight is the projected aimWorld the
// input system already places at the stick's deflection distance (and eases onto a hostile
// under the soft assist). Clamped at the screen edge so the crosshair never vanishes when
// the aim point drifts off-frame. Exported so tests can pin the projection directly.
export function padAimReticlePosition(host, state, width, height) {
  const input = state && state.input;
  if (!input || (!input.aimFromStick && !input.viewAimHeld)) return null;
  const aim = input.aimWorld;
  if (!aim || !Number.isFinite(aim.x) || !Number.isFinite(aim.z)) return null;
  if (!host.helpers || typeof host.helpers.worldToScreen !== 'function') return null;
  const inV = host._padAimProjIn || (host._padAimProjIn = { x: 0, y: 0, z: 0 });
  const outV = host._padAimProjOut || (host._padAimProjOut = { x: 0, y: 0, onScreen: false });
  inV.x = aim.x; inV.y = 0; inV.z = aim.z;
  const frame = host.hud?.projections;
  const projected = frame?.active ? frame.project(inV, outV) : host.helpers.worldToScreen(inV, outV);
  if (!projected || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return null;
  if (input.viewAimHeld && (projected.behind || projected.onScreen === false)) {
    const edge = resolveFlightEdgePlacement(width, height, projected, 12);
    return edge && { x: edge.x, y: edge.y };
  }
  return {
    x: Math.min(Math.max(0, projected.x), Math.max(0, width)),
    y: Math.min(Math.max(0, projected.y), Math.max(0, height)),
  };
}
// (Removed PILOT_AVATAR_SVG — the helmet/visor pilot circle violated the standing no-visor/no-
//  cockpit HUD rule (00_MASTER_TASTE §3). The splash now uses a clean non-diegetic signal slate.)
import { createHud } from './hud.js';
import { resolveFlightEdgePlacement } from './flightViewProjection.js';
import { createMarkerCanvas } from './markerCanvas.js';
import { createBandHud } from './bandHud.js';
import { createWorldObjectInteraction } from './worldObjectInteraction.js';
import { createAftermathChoicePrompt } from './aftermathChoicePrompt.js';
import { createLongBerthPrompt } from './longBerthPrompt.js';
import { createCrewPrompt } from './crewPrompt.js';
import { createEncounterChoicePrompt } from './encounterChoicePrompt.js';
import { createLawfulInspectionPrompt } from './lawfulInspectionPrompt.js';
import { createPromptDeck } from './promptDeck.js';
import { createToasts } from './toasts.js';
import { createStage } from './stage.js';
import { installSwarmTeaching } from './swarmTeaching.js';
import { createSwarmRunHud } from './swarmHudLayer.js';
import { survivalHud } from './survivalHud.js';
import { registerRootHudTasks } from './hudRates.js';
import { createWatchlistHud } from './watchlistHud.js';
import { createGlobalFind } from './globalFind.js';
import { createDiscoveryPlate } from './discoveryPlate.js';
import { createLineClassMoment } from './lineClassMoment.js';
import { createMarketNews } from './marketNews.js'; // REVAMP 2.1 — economy news ticker + dock event cards
import { createAlerts } from './alerts.js';
import { createComms } from './comms.js';
import { mountNemesisComms } from './nemesisComms.js';
import { createWingmanRadial } from './wingmanRadial.js';
import { restoredDefeatIntent } from './sim/restoredDefeatIntent.js';
import { openingQuiet } from '../onboarding/openingQuiet.js';
import { createFieldBuildMode } from './fieldBuild/fieldBuildMode.js';
import { requestUiFrame } from './uiFrameClock.js';
import { getTitleDwellRunner } from '../core/titleDwellRunner.js';
import { createScreenPrewarmLane } from '../render/titleDwellLanes.js';

// FND-STRUCT-DOOR-UI — the door manifest. Every interface mount declares its door the way
// src/sim/schedule.js declares modes for systems: 'adventure', 'swarm' or 'both'. A row with
// no door defaults to Adventure only, so a new module can never leak into Swarm by omission.
// Nested rows (sectorLawPresenter inside comms, cargo bar/Bag and the flight-helm berth button
// inside hud, Cloak/Ride pills inside masslineHud) name their owning module's inner surface;
// those modules enforce the same door at their own paint/toggle seams.
export const UI_DOOR_ADVENTURE = 'adventure';
export const UI_DOOR_SWARM = 'swarm';
export const UI_DOOR_BOTH = 'both';
export const UI_DOOR_DEFAULT = UI_DOOR_ADVENTURE;
export const UI_MOUNT_MANIFEST = Object.freeze([
  { id: 'stage', door: 'both' },
  { id: 'swarmTeaching', door: 'both' },
  { id: 'swarmRunHud', door: 'swarm' },
  { id: 'toasts', door: 'both' },
  { id: 'watchlistHud', door: 'both' },
  { id: 'discoveryPlate', door: 'both' },
  { id: 'lineClassMoment', door: 'both' },
  { id: 'marketNews', door: 'adventure' },
  { id: 'alerts', door: 'both' },
  { id: 'screenManager', door: 'both' },
  { id: 'entityLinks', door: 'both' },
  { id: 'globalFind', door: 'both' },
  { id: 'whyReveal', door: 'both' },
  { id: 'input', door: 'both' },
  { id: 'comms', door: 'both' },
  { id: 'sectorLawPresenter', door: 'adventure' },
  { id: 'contactHailPrompt', door: 'adventure' },
  { id: 'nemesisComms', door: 'adventure' },
  { id: 'capitalBossOverlay', door: 'both' },
  { id: 'promptDeck', door: 'both' },
  { id: 'encounterChoicePrompt', door: 'adventure' },
  { id: 'aftermathChoicePrompt', door: 'adventure' },
  { id: 'longBerthPrompt', door: 'adventure' },
  { id: 'crewPrompt', door: 'adventure' },
  { id: 'lawfulInspectionPrompt', door: 'adventure' },
  { id: 'proExperiences', door: 'adventure' },
  { id: 'wingmanRadial', door: 'adventure' },
  { id: 'physicalJobsPrompt', door: 'adventure' },
  { id: 'blackFlagPrompt', door: 'adventure' },
  { id: 'logbookRecap', door: 'adventure' },
  { id: 'hud', door: 'both' },
  { id: 'flightHelmBerth', door: 'adventure' },
  { id: 'cargoBar', door: 'adventure' },
  { id: 'cargoBag', door: 'adventure' },
  { id: 'cloakPill', door: 'adventure' },
  { id: 'ridePill', door: 'adventure' },
  { id: 'markerCanvas', door: 'both' },
  { id: 'bandHud', door: 'both' },
  { id: 'fieldBuild', door: 'adventure' },
  { id: 'racingHud', door: 'both' },
  { id: 'spectrumOverlay', door: 'both' },
  { id: 'worldObject', door: 'both' },
  { id: 'windowTitle', door: 'both' },
]);
export function resolveUiMountDoor(row) {
  const door = row && row.door;
  return door === UI_DOOR_SWARM || door === UI_DOOR_BOTH || door === UI_DOOR_ADVENTURE ? door : UI_DOOR_DEFAULT;
}
export function uiDoorForState(state) {
  return inSwarmRun(state) ? UI_DOOR_SWARM : UI_DOOR_ADVENTURE;
}
export function uiMountRowsForState(state, manifest = UI_MOUNT_MANIFEST) {
  const door = uiDoorForState(state);
  return manifest.filter((row) => {
    const rowDoor = resolveUiMountDoor(row);
    return rowDoor === UI_DOOR_BOTH || rowDoor === door;
  });
}
export function uiMountIdsForState(state, manifest = UI_MOUNT_MANIFEST) {
  return uiMountRowsForState(state, manifest).map((row) => row.id);
}
// The one door sync: admit exactly the rows whose door matches the state's door, tear down
// the rest. init's closure delegates here so tests drive the production sync, not a copy.
export function syncUiDoorMounts(host, rows, state) {
  const door = uiDoorForState(state);
  for (const row of Object.values(rows || {})) {
    const admitted = row.door === door;
    const mounted = host[row.prop] != null;
    try {
      if (admitted && !mounted) row.mount();
      else if (!admitted && mounted) row.unmount();
    } catch (e) { console.warn('[ui] door mount sync failed', row.prop, e); }
  }
  host._uiDoor = door;
  return door;
}
// Dev seams (the teach-lane probe, agent feedback) mount only in a dev build: SF_DEV resolves
// __SPACEFACE_DEV__ when the bundler defines it (false in every player bundle), else the
// NODE_ENV dev default. Never mounted on the undefined-is-fine old terms.
const DEV_SEAMS_OPEN = SF_DEV === true
  && (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__ === true);

// id-of-export → { load, export }. Order matters only for nicer console logs.
// Use literal dynamic-import call sites, not import(path): esbuild can rewrite these to bundled
// chunks. A runtime string import works in the raw dev server but becomes /screens/*.js 404s in
// build/web, which strands packaged players in an empty HUD before the menu registers.
const SCREEN_MODULES = [
  // The one continuous chart (system down to local) — the full-screen Map. Lives in src/ui/chart/.
  { path: './chart/chartScreen.js', load: () => import('./chart/chartScreen.js'), name: 'chartScreen' },
  { path: './screens/range.js', load: () => import('./screens/range.js'), name: 'rangeScreen' },
  // THE FOOTPRINT (frontend program §11.12 J10 / SCREENS_C §2): the board you trace (F3).
  { path: './screens/footprint.js', load: () => import('./screens/footprint.js'), name: 'footprintScreen' },
  { path: './screens/techTree.js', load: () => import('./screens/techTree.js'), name: 'techTreeScreen' },
  // The Pilot Tree (T): the skill tree both doors share — Research stays reachable from the station.
  { path: './screens/pilotTree.js', load: () => import('./screens/pilotTree.js'), name: 'pilotTreeScreen' },
  { path: './screens/automationPanel.js', load: () => import('./screens/automationPanel.js'), name: 'automationScreen' },
  { path: './screens/base.js', load: () => import('./screens/base.js'), name: 'baseScreen' },
  { path: './screens/mainMenu.js', load: () => import('./screens/mainMenu.js'), name: 'mainMenuScreen' },
  { path: './screens/newGame.js', load: () => import('./screens/newGame.js'), name: 'newGameScreen' },
  { path: './screens/pause.js', load: () => import('./screens/pause.js'), name: 'pauseScreen' },
  { path: './screens/gameOver.js', load: () => import('./screens/gameOver.js'), name: 'gameOverScreen' },
  // CRUCIBLE (PQ-133 §12): the Survival door, its seeded rearm draft, and the ten-wave refit.
  // Both draft surfaces live in one module, so two entries load the same chunk by export name.
  { path: './screens/crucibleDraft.js', load: () => import('./screens/crucibleDraft.js'), name: 'crucibleDraftScreen' },
  { path: './screens/crucibleDraft.js', load: () => import('./screens/crucibleDraft.js'), name: 'crucibleRefitScreen' },
  // OVH-01b: the Pilot Tree's three cards, pushed over the between-round draft.
  { path: './pilotCards.js', load: () => import('./pilotCards.js'), name: 'pilotCardsScreen' },
  { path: './screens/crucible.js', load: () => import('./screens/crucible.js'), name: 'crucibleScreen' },
  { path: './screens/crucible.js', load: () => import('./screens/crucible.js'), name: 'crucibleResultsScreen' },
  { path: './screens/settings.js', load: () => import('./screens/settings.js'), name: 'settingsScreen' },
  { path: './screens/saveLoad.js', load: () => import('./screens/saveLoad.js'), name: 'saveLoadScreen' },
  { path: './screens/help.js', load: () => import('./screens/help.js'), name: 'helpScreen' },
  // CREDITS (Frontend Task B §1.6): who made SpaceFace and what it is built on; the third-party
  // notices from PQ-033.00. Reached from the title's fine line.
  { path: './screens/credits.js', load: () => import('./screens/credits.js'), name: 'creditsScreen' },
  // ACHIEVEMENTS (PQ-033.03): the local achievement ledger, reached from the title's fine line and
  // from Pause. Reads the same ledger the Steam mirror sends from.
  { path: './screens/achievements.js', load: () => import('./screens/achievements.js'), name: 'achievementsScreen' },
  { path: './screens/statistics.js', load: () => import('./screens/statistics.js'), name: 'statisticsScreen' },
  { path: './screens/manifest.js', load: () => import('./screens/manifest.js'), name: 'manifestScreen' },
  { path: './screens/codex.js', load: () => import('./screens/codex.js'), name: 'codexScreen' },
  { path: './screens/missionLog.js', load: () => import('./screens/missionLog.js'), name: 'missionLogScreen' },
  // The circuit result board, pushed by racingHud after a race (a player path); its title and
  // phone-pause entries are dev-only, but the module must stay registered for that push.
  { path: './screens/raceBoard.js', load: () => import('./screens/raceBoard.js'), name: 'raceBoardScreen' },
];

// The dev-only surfaces (the Combat Lab harness and its physics-challenge board) register in a dev
// build only: a player boot never fetches, registers or prewarms them. Literal dynamic imports so
// esbuild can rewrite them to bundled chunks (see the comment above SCREEN_MODULES).
if (SF_DEV) SCREEN_MODULES.push(
  { path: './screens/sandbox.js', load: () => import('./screens/sandbox.js'), name: 'sandboxScreen' },
  { path: './screens/physicsVenues.js', load: () => import('./screens/physicsVenues.js'), name: 'physicsVenuesScreen' },
);

// The station hub is requested only after a committed dock or Continue-docked restore. Keep its
// literal dynamic import for bundled output, but outside the automatic registration waves so its
// screen-only closure is fetched when the ordinary dock route actually needs it.
// Its adapter re-exports installStationExitGate; the shared helpers remain in src/ui/station/.
const STATION_SCREEN_MODULE = {
  path: './station/stationScreen.js',
  load: () => import('./station/stationScreen.js'),
  name: 'stationScreen',
};
const DRILL_SCREEN_MODULE = {
  path: './asteroid/asteroidScreen.js',
  load: () => import('./asteroid/asteroidScreen.js'),
  name: 'asteroidScreen',
};
// THE SHIP keeps one shared screen instance for both F2 and the dock destination. Its large
// screen-only closure is requested only by a live F2 intent; the literal import remains visible
// to esbuild so packaged builds resolve the same chunk as the development server.
const SHIP_SCREEN_MODULE = {
  path: './ship/shipScreen.js',
  load: () => import('./ship/shipScreen.js'),
  name: 'shipScreen',
};

// Title / pause / death must win the first parse wave. Galaxy map and shipworks are huge modules;
// starting them in the same microtask as mainMenu freezes the loading terminal. They register in
// the deferred wave below. The station hub is loaded separately on its first committed dock.
const BOOT_SCREEN_EXPORTS = new Set([
  'mainMenuScreen', 'newGameScreen', 'pauseScreen', 'gameOverScreen',
  'settingsScreen', 'saveLoadScreen', 'helpScreen', 'creditsScreen',
  'crucibleScreen', 'crucibleResultsScreen',
]);

// Screens whose mounts stay deferred even during menu dwell: 'station' is a whole app whose
// open is already masked by the dock ceremony, and 'ship' mounts the shared stage (the second
// GL context) which is itself shared with the dock shipworks host. 'achievements' mounts eager
// medal-art fetches that page-error preflight checks when generated art is absent.
const SCREEN_PREWARM_DEFER = new Set(['station', 'ship', 'achievements']);

function yieldPresentationFrame() {
  if (typeof requestAnimationFrame === 'function') {
    // A hidden or occluded tab never fires rAF; without a timeout the deferred registration waves
    // stall forever there, and a dock in that window soft-locks (station never mounts).
    // The rAF resolve dispatches through a bounded background post: resolving inline lands the
    // awaiting prewarm/paintWarm leg as a microtask inside this frame's task — pre-present.
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 250);
      requestUiFrame(() => {
        clearTimeout(timer);
        postTaskAtBackgroundPriorityBounded(resolve);
      });
    });
  }
  return Promise.resolve();
}


export function beginScreenRegistrationCycle(owner, screenManager) {
  const generation = (Number(owner && owner._screenRegistrationGeneration) || 0) + 1;
  if (owner) {
    owner._screenRegistrationGeneration = generation;
    owner._screenRegistrationSettledGeneration = null;
  }
  return { owner, screenManager, generation };
}

export function invalidateScreenRegistrationCycle(owner) {
  if (!owner) return 0;
  const generation = (Number(owner._screenRegistrationGeneration) || 0) + 1;
  owner._screenRegistrationGeneration = generation;
  return generation;
}

export function isScreenRegistrationCycleCurrent(cycle) {
  return !!(cycle
    && cycle.owner
    && cycle.screenManager
    && cycle.owner._screenRegistrationGeneration === cycle.generation
    && cycle.owner.screenManager === cycle.screenManager);
}

export function isScreenRegistrationCycleSettled(owner) {
  return !!(owner
    && Number.isFinite(owner._screenRegistrationGeneration)
    && owner._screenRegistrationSettledGeneration === owner._screenRegistrationGeneration);
}

function hasStationId(stationId) {
  return stationId != null
    && (typeof stationId !== 'string' || stationId.trim().length > 0);
}

export function isDockedStationState(state) {
  const uiState = state && state.ui;
  return !!(uiState && uiState.docked === true && hasStationId(uiState.dockedStationId));
}

export function invalidateDockedStationPresentation(owner) {
  if (!owner) return 0;
  owner._departingBerth = null;
  const pending = owner._pendingDockedStationPresentation;
  if (pending && pending.timerId != null) clearTimeout(pending.timerId);
  pending?.finish?.();
  owner._pendingDockedStationPresentation = null;
  owner._dockPresentationIntent = null;
  if (owner._pendingScreenRetry && owner._pendingScreenRetry.id === 'station') {
    owner._cancelPendingScreenRetry?.();
  }
  const token = (Number(owner._dockedStationPresentationToken) || 0) + 1;
  owner._dockedStationPresentationToken = token;
  return token;
}

export function isCurrentDockedStationPresentation(owner, token, stationId) {
  const uiState = owner && owner.state && owner.state.ui;
  return !!(owner
    && owner._dockedStationPresentationToken === token
    && owner.state
    && owner.state.mode !== 'menu'
    && owner.state.mode !== 'loading'
    && uiState
    && uiState.docked === true
    && uiState.dockedStationId === stationId
    && hasStationId(stationId));
}

/**
 * A station that never opens must not leave the player docked, paused and fenced from E.
 * Roll the dock back through the ordinary committed undock (uiRoot's own handler is the one
 * writer of ui.docked; combat clears its flags from the same event). A stale or cancelled
 * presentation token never releases a newer dock.
 */
export function releaseFailedDock(owner, token, stationId) {
  if (!isCurrentDockedStationPresentation(owner, token, stationId)) return false;
  if (owner.screenManager?.top?.() === 'station') return false;
  console.error('[ui] station failed to open; releasing dock', stationId);
  owner.bus?.emit?.('dock:undocked', { committed: true, intent: 'explicit', source: 'station-open-failed', stationId });
  owner.bus?.emit?.('toast', { text: 'The station did not open. Dock again to retry.', kind: 'warn', ttl: 5 });
  return true;
}

function isWorkerDockPresentationWaitingForMirror(owner, token, stationId) {
  const uiState = owner && owner.state && owner.state.ui;
  return !!(owner
    && owner.ctx
    && owner.ctx.simLane === 'worker'
    && hasStationId(stationId)
    && owner._dockPresentationIntent
    && owner._dockPresentationIntent.token === token
    && owner._dockPresentationIntent.stationId === stationId
    && owner.state
    && owner.state.mode !== 'menu'
    && owner.state.mode !== 'loading'
    && uiState
    && (uiState.docked !== true || uiState.dockedStationId !== stationId));
}

/**
 * The dock camera beat, through the one camera request queue (fh2-feel-frame
 * camera-look-callers): the queue's dock row widens the shot 25% for the same
 * 0.9 s the old pushZoom(0.25, 0.9) spent, then returns to the follow frame —
 * one owner of looks instead of a second zoom writer. Reduced motion skips
 * the beat, exactly as the push-zoom did. Returns true when the beat queued.
 */
export function requestDockCameraLook(state, reducedDock) {
  if (reducedDock) return false;
  const camCtrl = state && state.render && state.render.cameraCtrl;
  if (!camCtrl || typeof camCtrl.requestLook !== 'function') return false;
  return camCtrl.requestLook({ kind: 'dock', subject: null }) === true;
}

export function scheduleDockedStationPresentation(owner, stationId, present, releaseFade, options = {}) {
  const delayMs = Number.isFinite(options && options.delayMs) ? Math.max(0, options.delayMs) : 400;
  if (!owner) return 0;
  const token = invalidateDockedStationPresentation(owner);
  // Keep this record through the phase-3 hold so a lifecycle transition can release the
  // phase-1 lease even after the 400ms screen-swap callback has started.
  const pending = {
    token,
    timerId: null,
    stationId,
    releaseFade,
    finished: false,
    finish: null,
  };
  pending.finish = () => {
    if (pending.finished) return;
    pending.finished = true;
    if (typeof pending.releaseFade === 'function') pending.releaseFade();
    if (owner._pendingDockedStationPresentation === pending) {
      owner._pendingDockedStationPresentation = null;
    }
  };
  const run = () => {
    pending.timerId = null;
    if (!isCurrentDockedStationPresentation(owner, token, stationId)) {
      if (isWorkerDockPresentationWaitingForMirror(owner, token, stationId)) {
        owner._dockPresentationIntent.ready = true;
        setTimeout(() => pending.finish(), 50);
        return;
      }
      pending.finish();
      return;
    }
    let presented = false;
    try {
      if (typeof present === 'function') present(pending.finish);
      presented = true;
    } finally {
      if (!presented || typeof pending.releaseFade !== 'function') pending.finish();
    }
  };
  // Any key ends the arrival beat early: the same swap, now, instead of at the timer.
  pending.skip = () => {
    if (pending.timerId == null || pending.finished) return false;
    clearTimeout(pending.timerId);
    run();
    return true;
  };
  pending.timerId = setTimeout(run, delayMs);
  owner._pendingDockedStationPresentation = pending;
  // The worker command that commits ui.docked may reach the main mirror after this presentation
  // timer. Keep the accepted dock intent live for the deferred screen retry until an explicit
  // undock/menu/load invalidates it.
  owner._dockPresentationIntent = { token, stationId, ready: false };
  return token;
}

export function reconcileDockedStationPresentation(owner) {
  const intent = owner && owner._dockPresentationIntent;
  const state = owner && owner.state;
  const uiState = state && state.ui;
  if (!owner || !intent || intent.ready !== true
    || intent.token !== owner._dockedStationPresentationToken
    || !state || state.mode === 'menu' || state.mode === 'loading'
    || !hasStationId(intent.stationId)
    || !uiState || uiState.docked !== true
    || uiState.dockedStationId !== intent.stationId) return false;
  owner._dockPresentationIntent = null;
  if (owner.screenManager?.top?.() === 'station') {
    owner.screenManager.syncVisibility?.();
    return true;
  }
  const { token, stationId } = intent;
  owner._pushScreenWhenRegistered?.('station', 200, {
    onSettled: (opened, reason) => { if (!opened && reason === 'failed') releaseFailedDock(owner, token, stationId); },
  });
  return true;
}

/** The Run Over plate opens once per ending; this latch says whether this ending has had its plate. */
export function wireRunResultsPlate(owner) {
  owner.bus.on('run:resultsReady', (payload) => {
    recordSwarmBuild(owner.state, owner.bus, payload);
    // A direct Main Menu abort still leaves immediately. Explicit End run waits for this
    // authoritative debrief, as does a wave-build failure that needs a visible explanation.
    if (payload && payload.outcome === 'aborted'
      && !['wave_plan_failed', 'player_retired'].includes(payload.stopReason)) return;
    if (owner._crucibleResultsShown) return;
    owner._crucibleResultsShown = true;
    owner._pushScreenWhenRegistered('crucibleResults', 60);
  });
  owner.bus.on('run:started', () => {
    owner._cancelPendingScreenRetry();
    owner._crucibleResultsShown = false;
  });
  // Keep going after the round-30 win re-enters the course without run:started/game:started.
  // Its deep ending publishes a fresh run:resultsReady and owns a fresh Run Over plate.
  owner.bus.on('run:swarmDeepContinued', () => { owner._crucibleResultsShown = false; });
  owner.bus.on('game:started', () => { owner._crucibleResultsShown = false; });
}

function clearDockedUiState(state) {
  // The departing screen reads the page mirror before the next worker reply.
  if (state.ui) {
    state.ui.docked = false;
    state.ui.dockedStationId = null;
  }
  laneInputWrite(state, 'ui.docked', false);
  laneInputWrite(state, 'ui.dockedStationId', null);
}

export function wireMenuExit(owner) {
  owner.bus.on('game:exitToMenu', () => {
    invalidateDockedStationPresentation(owner);
    owner._cancelPendingScreenRetry();
    clearDockedUiState(owner.state);
    // The hangar reads the resume slot and earned hulls on mount.
    owner.screenManager?.releaseScreen?.('crucible');
  });
}

/** The dip's foot of a committed undock: clear the dock flags and take the berth screen off the
 *  stack, even when a station submenu (Mission Log / Codex) opened during the 180 ms fade sits
 *  above it. Closing that submenu then reveals flight, never a stale station. */
export function completeUndockPresentation(owner) {
  if (!owner || !owner.state) return false;
  clearDockedUiState(owner.state);
  const manager = owner.screenManager;
  if (!manager) return true;
  const top = manager.top();
  if (top === 'station') manager.popScreen();
  else if (top === 'pause' || owner.state.ui?.screenStack?.includes('station')) {
    manager.releaseScreen?.('station');
    manager.refreshTop?.();
  }
  manager.syncVisibility();
  return true;
}

export function reconcileGameStartedScreens(owner) {
  if (!owner) return false;
  invalidateDockedStationPresentation(owner);
  owner._cancelPendingScreenRetry?.();
  const screenManager = owner.screenManager;
  const run = owner.state?.run;
  if (run?.kind === 'survival' && run.phase === 'draft'
      && screenManager?.top?.() === 'crucibleDraft') {
    // The opening armory is the destination of this launch. Keep the mounted
    // modal through handoff so an already-paused worker need not reopen it.
    screenManager.closeAll?.({ keepTopId: 'crucibleDraft' });
  } else {
    screenManager?.closeAll?.();
  }
  // Launch leaves the menu route for good, but closeAll only hides: the screens stay cached
  // with every WebGL context their mount built. The New Game / Load stage hulls each hold a
  // THREE.WebGLRenderer, its context and its hangar GLB — release them at this boundary.
  screenManager?.releaseScreen?.('newGame');
  screenManager?.releaseScreen?.('saveLoad');
  screenManager?.syncVisibility?.();
  if (!isDockedStationState(owner.state)) return false;
  owner._pushScreenWhenRegistered?.('station', 200);
  return true;
}

function screenPushRequestIsLive(owner, id) {
  switch (id) {
    case 'station':
      return !!(owner && owner.state && owner.state.mode !== 'menu'
        && owner.state.mode !== 'loading'
        && isDockedStationState(owner.state));
    case 'drill':
      return !!(owner && owner.state && owner.state.ui
        && owner.state.ui.pendingDrillAsteroidId != null);
    case 'gameOver':
      return !!(owner && owner._gameOverShown === true
        && !(typeof owner._survivalRunLive === 'function' && owner._survivalRunLive()));
    case 'crucibleResults':
      return !!(owner && owner._crucibleResultsShown === true);
    default:
      return true;
  }
}

function isCurrentScreenPushRequest(owner, request) {
  if (!owner || !request || request.cancelled
    || owner._pendingScreenRetry !== request
    || owner._screenRetryToken !== request.token
    || owner._screenRegistrationCycle !== request.registrationCycle
    || owner.screenManager !== request.screenManager
    || !isScreenRegistrationCycleCurrent(request.registrationCycle)) {
    return false;
  }
  try {
    return request.isLive(owner);
  } catch (_) {
    return false;
  }
}

export function destroyMarketNewsOwner(owner) {
  if (!owner) return;
  const current = owner.marketNews;
  owner.marketNews = null;
  if (current && typeof current.destroy === 'function') current.destroy();
}

export function replaceMarketNewsOwner(owner, ctx) {
  if (!owner) return null;
  destroyMarketNewsOwner(owner);
  const next = createMarketNews(ctx);
  owner.marketNews = next;
  return next;
}

export function destroyCommsOwner(owner) {
  if (!owner) return;
  const current = owner.comms;
  owner.comms = null;
  if (current && typeof current.destroy === 'function') current.destroy();
}

export function replaceCommsOwner(owner, ctx, factory = createComms) {
  if (!owner) return null;
  destroyCommsOwner(owner);
  const next = factory(ctx);
  owner.comms = next;
  return next;
}

export function createFadeLeaseController(dockFade, {
  requestFrame = (fn) => requestUiFrame(fn),
  setDelay = (fn, ms) => setTimeout(fn, ms),
  clearDelay = (id) => clearTimeout(id),
  hideDelayMs = 420,
} = {}) {
  const reasons = new Map();
  let hideTimer = null;
  let destroyed = false;

  const sync = () => {
    if (destroyed) return;
    clearDelay(hideTimer);
    dockFade.classList.toggle('sf-administrative-blackout', reasons.has('fulfillment'));
    if (reasons.size > 0) {
      dockFade.hidden = false;
      dockFade.setAttribute('aria-hidden', 'false');
      dockFade.style.pointerEvents = 'auto';
      requestFrame(() => {
        if (reasons.size > 0 && !dockFade.hidden) dockFade.classList.add('active');
      });
      return;
    }
    dockFade.classList.remove('active');
    // Release every input modality together. The visual can finish fading, but the transparent
    // overlay must not keep swallowing pointer/touch after keyboard and gamepad controls resume.
    dockFade.style.pointerEvents = 'none';
    hideTimer = setDelay(() => {
      if (reasons.size > 0 || dockFade.classList.contains('active')) return;
      dockFade.setAttribute('aria-hidden', 'true');
      dockFade.hidden = true;
    }, hideDelayMs);
  };

  return {
    acquire(reason = 'dock') {
      reasons.set(reason, (reasons.get(reason) || 0) + 1);
      sync();
    },
    release(reason = 'dock') {
      const count = reasons.get(reason) || 0;
      if (count <= 1) reasons.delete(reason);
      else reasons.set(reason, count - 1);
      sync();
    },
    set(reason, active) {
      if (active) reasons.set(reason, 1);
      else reasons.delete(reason);
      sync();
    },
    has(reason) {
      return reasons.has(reason);
    },
    destroy() {
      destroyed = true;
      reasons.clear();
      clearDelay(hideTimer);
      dockFade.classList.remove('active', 'sf-administrative-blackout');
      dockFade.style.pointerEvents = 'none';
      dockFade.setAttribute('aria-hidden', 'true');
      dockFade.hidden = true;
    },
  };
}

const FULFILLMENT_BLACKOUT_PHASES = new Set(['blackout', 'transit', 'wake_pending']);

export function createBoardingPhaseFence(state, bus, onChange = () => {}) {
  let active = false;
  let destroyed = false;
  const sync = (payload = {}) => {
    if (destroyed) return;
    const phase = payload && typeof payload.phase === 'string' ? payload.phase : null;
    const wasActive = active;
    active = FULFILLMENT_BLACKOUT_PHASES.has(phase);
    if (!state.ui) state.ui = {};
    state.ui.fulfillmentBlackoutActive = active;
    onChange({ active, wasActive, phase, payload });
  };
  const unsubscribe = bus.on('factionPresence:boardingPhase', sync);
  return {
    sync,
    isActive: () => active,
    destroy() {
      if (destroyed) return;
      try { unsubscribe(); } catch (_) {}
      sync({ phase: 'cancelled' });
      destroyed = true;
    },
  };
}

const saveFeedbackWired = new WeakSet();
export function wireSaveFeedback(bus, { isTitleMenuActive, isLoadCoverVisible, receiptLane } = {}) {
  if (!bus || !bus.on || saveFeedbackWired.has(bus)) return;
  saveFeedbackWired.add(bus);
  const retry = saveRetryNotice(bus, receiptLane);
  for (const event of ['game:new', 'game:exitToMenu', 'save:loaded']) {
    bus.on(event, () => retry(null));
  }
  let pendingRecovery = null;
  const clearRecovery = () => { pendingRecovery = null; };
  for (const event of ['game:load', 'save:restoring', 'game:new', 'game:exitToMenu', 'game:startFailed']) {
    bus.on(event, clearRecovery);
  }
  bus.on('ui:loadingHidden', ({ mode } = {}) => {
    const receipt = pendingRecovery;
    clearRecovery();
    if (mode === 'flight' && receipt) bus.emit('toast', receipt);
  });
  // No 'Saving …' receipt: the write lands in milliseconds and 'Saved …' follows, so two toasts
  // for one press only crowded the lane.
  bus.on('save:completed', ({ slot } = {}) => {
    retry(null, slot);
    bus.emit('toast', {
      text: (slot === 'auto' || slot === 'autosave') ? 'Autosaved' : 'Saved ' + saveSlotLabel(slot),
      kind: 'good',
      ttl: (slot === 'auto' || slot === 'autosave') ? 1400 : 2200,
    });
  });
  bus.on('save:loaded', ({ slot, visualGatePending, recovered, skippedNewer } = {}) => {
    if (recovered) return;
    // INF-091: when Continue resolves past a dead newer slot, the receipt says so out loud.
    const skip = skippedNewer && skippedNewer.slot
      ? `. Newest save (${saveSlotLabel(skippedNewer.slot)}) was damaged — loaded the newest playable instead.`
      : '';
    bus.emit('toast', {
      text: (visualGatePending ? 'Restoring ' : 'Loaded ') + saveSlotLabel(slot) + skip,
      kind: visualGatePending ? 'info' : 'good',
      ttl: skip ? 3600 : (visualGatePending ? 2200 : 2400),
    });
  });
  bus.on('save:recovered', ({ slot } = {}) => {
    const receipt = {
      text: 'Recovered previous save for ' + saveSlotLabel(slot),
      kind: 'warn',
      ttl: 3600,
    };
    // A worker can commit the save while the first visible picture is still being prepared.
    // Start the warning's lifetime only when the covered load unveils flight.
    if (isLoadCoverVisible?.()) pendingRecovery = receipt;
    else {
      clearRecovery();
      bus.emit('toast', receipt);
    }
  });
  bus.on('save:error', (payload = {}) => {
    const titleMenuActive = typeof isTitleMenuActive === 'function' && isTitleMenuActive() === true;
    if (!shouldToastSaveError(payload, titleMenuActive)) return;
    if (!titleMenuActive && retry(payload)) return;
    // SFQ-B228: a load failure receipt that names its cause also states the way out — give
    // that sentence time to be read (it is the recovery surface), unlike short write noise.
    const loadFailureDetail = payload && payload.reason === 'load_failed'
      && ((typeof payload.error === 'string' && payload.error) || (typeof payload.region === 'string' && payload.region));
    bus.emit('toast', { text: saveErrorText(payload), kind: 'warn', ttl: loadFailureDetail ? 6000 : 3200 });
  });
}

/**
 * fh2-gap-build-round-trip: the one writer of the profile's best Swarm build record
 * (`settings.bestSwarmBuild`, a first-hour profile row). Runs on a run's settle, as
 * survivalResults publishes it. `ui.init` registers it on the main bus and the round-trip test
 * registers the same function, so the record's live producer runs without the whole UI.
 */
export function recordSwarmBuild(state, bus, payload) {
  const settings = state.settings;
  const run = state.run;
  if (!(settings && run?.kind === 'survival' && payload?.ruleset === SWARM_RULESET && payload?.outcome !== 'aborted')) return false;
  const rankedName = pickBuildName(run);
  const name = rankedName !== SWARM_BUILD_NAMES.bare ? rankedName : payload.buildName;
  if (!(typeof name === 'string' && name)) return false;
  const previous = applyFirstHourDefaults('profile', settings).bestSwarmBuild;
  const score = Math.max(0, Math.floor(Number(payload.score) || 0));
  // The build's own cards ride beside its name: the Adventure rig screen prices what the pilot
  // has yet to hold, and a bare-hull run (no ranked card) carries none.
  const ranks = {};
  for (const id of swarmRankCardIds()) {
    const rank = swarmRunRank(run, id);
    if (rank > 0) ranks[id] = Math.min(swarmRankCapFor(id), rank);
  }
  // A better run takes the record; a worse one never does. So does a run that only ties the best
  // score where that record carries no ranks of its own (one saved before ranks rode it): the rig
  // screen can price the new one, and could price nothing of the old.
  const takesRecord = !previous.name || score > previous.score
    || (score === previous.score && !Object.keys(previous.ranks || {}).length && Object.keys(ranks).length > 0);
  settings.bestSwarmBuild = takesRecord ? { name, score, ranks, pending: true } : { ...previous, pending: true };
  laneWriteSetting(state, 'settings.bestSwarmBuild', settings.bestSwarmBuild);
  bus.emit('settings:changed', { section: null, key: 'bestSwarmBuild' });
  return true;
}

export const ui = {
  name: 'ui',

  _wireDrillApproach({ showDockFade, hideDockFade, armDockFadeWatchdog }) {
    const setAutopark = (active) => {
      laneInputWrite(this.state, 'input.blocked', active);
      laneInputWrite(this.state, 'input.autopark', active);
    };
    let activeDrillApproach = null;
    const sameDrillApproach = (payload) => !!(activeDrillApproach && payload
      && payload.asteroidId === activeDrillApproach.asteroidId
      && payload.attachmentId === activeDrillApproach.attachmentId);

    this.bus.on('drill:approachStarted', ({ asteroidId, attachmentId }) => {
      if (asteroidId == null || attachmentId == null) return;
      if (this._pendingScreenRetry?.id === 'drill') this._cancelPendingScreenRetry();
      activeDrillApproach = { asteroidId, attachmentId };
      setAutopark(true);
      showDockFade('drill');
      armDockFadeWatchdog(2_200, 'drill');
      this._ensureDrillScreenRegistered().catch(() => {});

      const camCtrl = this.state.render && this.state.render.cameraCtrl;
      if (camCtrl && typeof camCtrl.pushZoom === 'function') camCtrl.pushZoom(-0.45, 1.2);
      this.bus.emit('audio:cue', { id: 'ui_confirm' });
    });

    this.bus.on('drill:approachCompleted', (payload) => {
      if (!sameDrillApproach(payload)) return;
      activeDrillApproach = null;
      if (!this.state.ui) this.state.ui = {};
      this.state.ui.pendingDrillAsteroidId = payload.asteroidId;
      const settle = (opened) => {
        if (!opened && this.state.ui?.pendingDrillAsteroidId === payload.asteroidId) {
          this.state.ui.pendingDrillAsteroidId = null;
          this.bus.emit('toast', { text: 'Drill controls unavailable. Try again.', kind: 'warn', ttl: 4 });
        }
        setAutopark(false);
        hideDockFade('drill');
      };
      this._pushScreenWhenRegistered('drill', 200, { onSettled: settle });
    });

    this.bus.on('drill:approachCancelled', (payload) => {
      if (!sameDrillApproach(payload)) return;
      activeDrillApproach = null;
      setAutopark(false);
      hideDockFade('drill');
    });
  },

  init(ctx) {
    this.proExperiences?.destroy();
    this.proExperiences = null;
    invalidateDockedStationPresentation(this);
    this._cancelPendingScreenRetry();
    this._cancelShipScreenOpenRequest({ cue: false });
    this._shipModeOff?.();
    this._shipModeOff = null;
    this._shipScreenTopOff?.();
    this._shipScreenTopOff = null;
    this._screenPrewarmWakeOff?.();
    this._screenPrewarmWakeOff = null;
    this._shipScreenRegistration = null;
    if (this._destroyFlightCursor) this._destroyFlightCursor();
    this.windowTitle?.stop();
    this.windowTitle = null;
    // Door sync from the previous init: its bus subscriptions die with it, its mounts are
    // re-decided below against the new state's door (FND-STRUCT-DOOR-UI).
    if (typeof this._doorSyncOffs === 'function') { try { this._doorSyncOffs(); } catch (_) {} }
    this._doorSyncOffs = null;
    this._syncUiDoorMounts = null;
    this._doorMountRows = null;
    this._uiDoor = null;
    invalidateScreenRegistrationCycle(this);
    this._screenRegistrationCycle = null;
    // DEMO-SWARM-TUTOR-1: the Swarm teaching lane is NOT released here. `ui.init()` runs again for
    // every new game (Again is a new game), and the lane's session memory — "you already told me
    // that" — has to outlive the re-init or Again re-teaches everything. `installSwarmTeaching`
    // below replaces the lane in place: old handlers off the bus, old seat released, and whatever
    // card is still inside its read window re-seated in the new document.
    this.swarmTeaching = null;
    this.toasts?.destroy?.();
    this.toasts = null;
    this.stage?.destroy?.();
    this.stage = null;
    this.swarmRunHud?.destroy();
    this.swarmRunHud = null;
    if (this.hud && typeof this.hud.destroy === 'function') this.hud.destroy();
    this.hud = null;
    if (this.markerCanvas && typeof this.markerCanvas.destroy === 'function') this.markerCanvas.destroy();
    this.markerCanvas = null;
    if (this.ctx) delete this.ctx.markerCanvas;
    if (this.bandHud && typeof this.bandHud.destroy === 'function') this.bandHud.destroy();
    this.bandHud = null;
    if (this.fieldBuild && typeof this.fieldBuild.destroy === 'function') this.fieldBuild.destroy();
    this.fieldBuild = null;
    if (typeof this._fieldBuildBusOff === 'function') { try { this._fieldBuildBusOff(); } catch (_) {} }
    this._fieldBuildBusOff = null;
    if (this.promptDeck && typeof this.promptDeck.destroy === 'function') this.promptDeck.destroy();
    this.promptDeck = null;
    if (this.aftermathChoicePrompt && typeof this.aftermathChoicePrompt.destroy === 'function') {
      this.aftermathChoicePrompt.destroy();
    }
    this.aftermathChoicePrompt = null;
    if (this.longBerthPrompt && typeof this.longBerthPrompt.destroy === 'function') {
      this.longBerthPrompt.destroy();
    }
    this.longBerthPrompt = null;
    if (this.crewPrompt && typeof this.crewPrompt.destroy === 'function') {
      this.crewPrompt.destroy();
    }
    this.crewPrompt = null;
    destroyCommsOwner(this);
    if (this.input && typeof this.input.dispose === 'function') this.input.dispose();
    this.input = null;
    if (this.worldObject && typeof this.worldObject.destroy === 'function') this.worldObject.destroy();
    this.worldObject = null;
    if (typeof this._fulfillmentBlackoutTeardown === 'function') this._fulfillmentBlackoutTeardown();
    this._fulfillmentBlackoutTeardown = null;
    if (typeof this._cinematicTeardown === 'function') this._cinematicTeardown();
    this._cinematicTeardown = null;
    if (this.entityLinks && typeof this.entityLinks.destroy === 'function') this.entityLinks.destroy();
    this.entityLinks = null;
    this._uiFeelOff?.(); this._uiFeelOff = null;
    if (this.whyReveal && typeof this.whyReveal.destroy === 'function') this.whyReveal.destroy();
    this.whyReveal = null;
    if (this.watchlistHud && typeof this.watchlistHud.destroy === 'function') this.watchlistHud.destroy();
    this.watchlistHud = null;
    if (this.globalFind && typeof this.globalFind.destroy === 'function') this.globalFind.destroy();
    this.globalFind = null;
    if (this.screenManager && typeof this.screenManager.destroy === 'function') this.screenManager.destroy();
    this.screenManager = null;
    this.manager = null;
    this._titleFlowDisposed = false;
    this.ctx = ctx;
    this.state = ctx.state;
    this.bus = ctx.bus;
    // The title chunk (titleEntry.js) built the stage, the screen manager, the confirm binding and the
    // kit bindings before the game existed, and the main menu is already on its stack. The first init
    // takes them over once instead of building second ones and wiping the title; every later init
    // (a new game) builds its own as always.
    const adopted = ctx.titleAdoption || null;
    ctx.titleAdoption = null;
    // Keep undock interception live while the screen-only station app is still loading. The
    // shared model module is already in the flight UI dependency graph; this does not import
    // stationScreen/stationApp or their screen-only closure.
    try { installStationExitGate(ctx); } catch (e) { console.error('[ui] station exit gate', e); }
    this.helpers = ctx.helpers;

    ensureHudStylesheet();
    // The frontend kit (design/frontend/direction/KIT_SPEC.md §5, §8, §11.1): one sound binding
    // onto the existing audio:cue bus and one temperature binding that sets html[data-k-temp]
    // from the game's state. A screen never sets either itself.
    if (typeof this._kitSoundDispose === 'function') { try { this._kitSoundDispose(); } catch (_) {} }
    if (this._kitTemperature && typeof this._kitTemperature.dispose === 'function') { try { this._kitTemperature.dispose(); } catch (_) {} }
    if (adopted) { this._kitSoundDispose = adopted.kitSoundDispose; this._kitTemperature = adopted.kitTemperature; } else {
      try { this._kitSoundDispose = bindSound(ctx.bus); } catch (e) { console.warn('[ui] kit sound bind failed', e); }
      try { this._kitTemperature = bindTemperature(ctx.bus, ctx.state); } catch (e) { console.warn('[ui] kit temperature bind failed', e); }
    }
    // The shared confirm modal lives outside the screen stack: a prompt pending across
    // death / game over / exit-to-menu must be released or its top-layer focus trap blocks
    // the after-action sheet underneath (F-START-04). Re-init replaces the binding.
    if (typeof this._confirmBusOff === 'function') { try { this._confirmBusOff(); } catch (_) {} }
    this._confirmBusOff = adopted ? adopted.confirmBusOff : bindConfirmBus(this.bus);

    // EC-G16 "one glass" (packet G16-01): the Stage owns the four transient popup slots — the
    // centre dialog (#modal-backdrop + #screens), the top banner (#alerts), the receipt feed
    // (#toasts) and the prompt deck. Built before the hosts so each mounts inside its named
    // slot; whatever is shown through stage.show() queues instead of overlapping.
    this.stage = adopted ? adopted.stage : createStage(ctx);
    ctx.stage = this.stage;
    // DEMO-SWARM-TUTOR-1: the Swarm teaching lane. One card at a time on its own left-margin seat
    // (never over the fight's centre, never the story speaker's seat), retired when its mechanic
    // is used or after ~6 s, and never repeated for a card this session already showed (Again
    // stays quiet). `state` rides along so a tether latch can tell a taught hull from a rock;
    // `helpers` carries the camera's projection, so a round lesson stands beside its subject.
    this.swarmTeaching = installSwarmTeaching({ bus: ctx.bus, state: ctx.state, helpers: ctx.helpers });
    // Dev-only observer seam: a probe reading the lane's hold/queue state must not guess it from
    // DOM nodes — a card correctly held behind the loading veil has no node yet by design.
    if (DEV_SEAMS_OPEN && typeof window !== 'undefined') {
      window.__sfTeachLane = () => this.swarmTeaching ? {
        visible: this.swarmTeaching.visibleId(),
        queued: this.swarmTeaching.queuedIds(),
        live: this.swarmTeaching.liveIds(),
      } : null;
    }
    // FND-STRUCT-DOOR-UI door rows: mount/unmount closures for every door-specific mount.
    // The initial mounts below call these at their original sites; _syncUiDoorMounts re-decides
    // them at run start/end (plus a frame backstop), so the wrong door holds no DOM and gets
    // no frame callback — unmounted, never hidden. 'Both' rows stay always-mounted in init.
    const doorRow = (prop, door, mount, unmount) => ({ prop, door, mount, unmount });
    const teardownProp = (prop, methods) => () => {
      const value = this[prop];
      this[prop] = null;
      if (!value) return;
      for (const method of methods) {
        if (typeof value[method] === 'function') { try { value[method](); } catch (_) {} break; }
      }
    };
    let nemesisRefreshOff = null;
    this._doorMountRows = {
      // The one Swarm run plate (boss, score, round, chapter, chain). Swarm door only.
      swarmRunHud: doorRow('swarmRunHud', 'swarm',
        () => { this.swarmRunHud = createSwarmRunHud({ bus: ctx.bus, readView: (st) => survivalHud.swarmRunView(st) }); },
        teardownProp('swarmRunHud', ['destroy'])),
      marketNews: doorRow('marketNews', 'adventure',
        () => { replaceMarketNewsOwner(this, ctx); },
        () => { destroyMarketNewsOwner(this); }),
      physicalJobsPrompt: doorRow('physicalJobsPrompt', 'adventure',
        () => { this.physicalJobsPrompt?.dispose?.(); this.physicalJobsPrompt = createPhysicalJobsPrompt(this.ctx); },
        teardownProp('physicalJobsPrompt', ['dispose', 'destroy'])),
      blackFlagPrompt: doorRow('blackFlagPrompt', 'adventure',
        () => { this.blackFlagPrompt?.dispose?.(); this.blackFlagPrompt = createBlackFlagPrompt(this.ctx); },
        teardownProp('blackFlagPrompt', ['dispose', 'destroy'])),
      logbookRecap: doorRow('logbookRecap', 'adventure',
        () => { this.logbookRecap?.dispose?.(); this.logbookRecap = createLogbookRecap(this.ctx); },
        teardownProp('logbookRecap', ['dispose', 'destroy'])),
      nemesisComms: doorRow('nemesisComms', 'adventure',
        () => {
          this.nemesisComms?.dispose?.();
          this.nemesisComms = null;
          try {
            this.nemesisComms = mountNemesisComms({
              root: document.getElementById('ui-root'),
              bus: this.bus,
              state: this.state,
              claimInput: (panel) => {
                // Production input gate: flight keys ignore targets inside #ui-root and flight
                // mouse binds to the canvas only (systems/input.js), so this panel can never
                // emit flight input — the same exclusion the comms backlog button relies on.
                if (!panel || typeof panel.closest !== 'function' || !panel.closest('#ui-root')) {
                  throw new Error('nemesis comms panel must mount inside #ui-root to fence flight input');
                }
                if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
                  try { document.exitPointerLock(); } catch (_) { /* best effort */ }
                }
                return () => {};
              },
            });
            const off = this.bus.on('game:newGame', () => {
              if (this.nemesisComms && typeof this.nemesisComms.refresh === 'function') {
                this.nemesisComms.refresh();
              }
            });
            if (typeof off === 'function') nemesisRefreshOff = off;
          } catch (e) { console.warn('[ui] nemesis comms mount failed', e); }
        },
        () => {
          if (nemesisRefreshOff) { try { nemesisRefreshOff(); } catch (_) {} nemesisRefreshOff = null; }
          teardownProp('nemesisComms', ['dispose', 'destroy'])();
        }),
      encounterChoicePrompt: doorRow('encounterChoicePrompt', 'adventure',
        () => { this.encounterChoicePrompt?.destroy?.(); this.encounterChoicePrompt = createEncounterChoicePrompt(ctx); },
        teardownProp('encounterChoicePrompt', ['destroy', 'dispose'])),
      aftermathChoicePrompt: doorRow('aftermathChoicePrompt', 'adventure',
        () => { this.aftermathChoicePrompt?.destroy?.(); this.aftermathChoicePrompt = createAftermathChoicePrompt(ctx); },
        teardownProp('aftermathChoicePrompt', ['destroy', 'dispose'])),
      longBerthPrompt: doorRow('longBerthPrompt', 'adventure',
        () => { this.longBerthPrompt?.destroy?.(); this.longBerthPrompt = createLongBerthPrompt(ctx); },
        teardownProp('longBerthPrompt', ['destroy', 'dispose'])),
      crewPrompt: doorRow('crewPrompt', 'adventure',
        () => { this.crewPrompt?.destroy?.(); this.crewPrompt = createCrewPrompt(ctx); },
        teardownProp('crewPrompt', ['destroy', 'dispose'])),
      lawfulInspectionPrompt: doorRow('lawfulInspectionPrompt', 'adventure',
        () => { this.lawfulInspectionPrompt?.destroy?.(); this.lawfulInspectionPrompt = createLawfulInspectionPrompt(ctx); },
        teardownProp('lawfulInspectionPrompt', ['destroy', 'dispose'])),
      proExperiences: doorRow('proExperiences', 'adventure',
        () => {
          this.proExperiences = mountProExperiencesBrowser({
            ...ctx,
            root: typeof document !== 'undefined' ? document.getElementById('ui-root') : null,
          });
        },
        teardownProp('proExperiences', ['destroy'])),
      wingmanRadial: doorRow('wingmanRadial', 'adventure',
        () => { this.wingmanRadial?.destroy?.(); this.wingmanRadial = createWingmanRadial(ctx); },
        teardownProp('wingmanRadial', ['destroy', 'dispose', 'close'])),
      fieldBuild: doorRow('fieldBuild', 'adventure',
        () => {
          this.fieldBuild = createFieldBuildMode(ctx);
          const offFieldToggle = this.bus.on('ui:toggleFieldBuild', () => this.fieldBuild?.toggle());
          const offFieldClose = this.bus.on('ui:closeFieldBuild', () => this.fieldBuild?.setActive(false));
          this._fieldBuildBusOff = () => { offFieldToggle?.(); offFieldClose?.(); };
        },
        () => {
          if (this.fieldBuild && typeof this.fieldBuild.destroy === 'function') this.fieldBuild.destroy();
          this.fieldBuild = null;
          if (typeof this._fieldBuildBusOff === 'function') { try { this._fieldBuildBusOff(); } catch (_) {} }
          this._fieldBuildBusOff = null;
        }),
    };
    this._syncUiDoorMounts = (stateForDoor) => syncUiDoorMounts(this, this._doorMountRows, stateForDoor || this.state);
    // toasts + alerts (transient UI feedback)
    this.toasts = createToasts(ctx);
    // PQ-183.01 the watch list: pinned readings render inside the receipts lane (#toasts), above
    // the transient cards. It mounts after toasts exist and reads only state.ui.watchlist.
    this.watchlistHud = createWatchlistHud(ctx);
    // Feature 20: first-discovery glass plate (POI / unique wreck / flagship ace receipts).
    this.discoveryPlate = createDiscoveryPlate(ctx);
    // G19-01: a line class-up is a moment — the plate surface says it and the unlock cue plays.
    this.lineClassMoment = createLineClassMoment({ bus: ctx.bus, plate: this.discoveryPlate });
    this._doorMountRows.marketNews.mount(); // REVAMP 2.1 — economy headlines/ticker (read-only), Adventure door
    this.alerts = createAlerts(ctx);
    wireSaveFeedback(this.bus, {
      receiptLane: document.getElementById('toasts'),
      isTitleMenuActive: () => this.screenManager?.top?.() === 'mainMenu',
      isLoadCoverVisible: () => {
        const overlay = document.getElementById('boot-overlay');
        return !!overlay && overlay.style.display !== 'none' && !overlay.classList.contains('hidden');
      },
    });
    // An imported profile can change the active screen's medals and records.
    if (typeof this._storeSyncedOff === 'function') { try { this._storeSyncedOff(); } catch (_) {} }
    this._storeSyncedOff = this.bus.on('save:store-synced', () => {
      if (this.screenManager && typeof this.screenManager.refreshTop === 'function') {
        try { this.screenManager.refreshTop(); } catch (e) { console.error(e); }
      }
    });

    // screen manager — expose on ctx + on this system so screens can reach it (§ screens
    // resolve ctx.screenManager / registry.get('ui').screenManager / .manager).
    this.screenManager = adopted ? adopted.screenManager : createScreenManager(ctx);
    this.manager = this.screenManager;
    ctx.screenManager = this.screenManager;
    ctx.screens = this.screenManager;
    this._screenRegistrationCycle = beginScreenRegistrationCycle(this, this.screenManager);
    this._screenPrewarmQueue = [];
    this._bindScreenPrewarmWake(this._screenRegistrationCycle);
    this._stationScreenRegistration = null;
    this._drillScreenRegistration = null;

    // J5 "everything is a link": ONE delegated handler on #screens turns every [data-entity] into a
    // door onto that entity's dossier. Mounted after the screen manager because it reads which
    // screen owns the stack, and because its listener must sit on the same node as the manager's
    // pointer shield — a document-level delegate never fires (that shield stopPropagations).
    if (this.entityLinks && typeof this.entityLinks.destroy === 'function') this.entityLinks.destroy();
    this.entityLinks = createEntityLinks(ctx);
    ctx.entityLinks = this.entityLinks;

    // PQ-183.02 global find: the `/` palette. Its rows are plain data-entity doors, so it mounts
    // after the delegate exists and borrows the drawer for everything past the result list.
    if (this.globalFind && typeof this.globalFind.destroy === 'function') this.globalFind.destroy();
    this.globalFind = createGlobalFind(ctx);
    ctx.globalFind = this.globalFind;

    // Tier 2 "why" (INSTRUMENT_GRAMMAR §7): ONE delegated capture reveal for every `[data-why]`
    // carrier — causeLedger's market tooltip generalised (whyReveal.js). Hover AND keyboard focus,
    // never a click. Mounted at document level so station workspace and modal screens share it.
    if (this.whyReveal && typeof this.whyReveal.destroy === 'function') this.whyReveal.destroy();
    this.whyReveal = mountWhyReveal(() => openingQuiet(this.state) && this.state.ui?.docked !== true);

    // How every screen answers the pointer: a quiet, rate-limited tick, paint flecks off a commit key,
    // and the lean of a card. One delegate for all of them (uiFeel.js).
    this._uiFeelOff?.();
    this._uiFeelOff = installUiFeel({ bus: this.bus });

    // DEV: arm the sandbox game:started hook (no-op unless a sandbox launch is pending). Resolved via
    // a thunk because ctx continues to be enriched after init(); the hook reads ctx at fire time.
    // The same hook is also installed for the Swarm Practice room (crucibleLabControls), so the
    // import stays in the player bundle; only this extra dev arm is gated.
    if (SF_DEV) {
      installSandboxGameStartedHook(this.bus, () => this.ctx);
    }
    // The physics-venue hooks serve the Combat Lab's challenge board: dev surfaces only. A player
    // boot installs nothing (the Practice room needs no hook of this kind).
    this._physicsVenueHooks?.();
    this._physicsVenueHooks = SF_DEV ? installPhysicsVenueHooks(this.bus, () => this.ctx) : null;
    this._doorMountRows.physicalJobsPrompt.mount();
    this._doorMountRows.blackFlagPrompt.mount();
    this._doorMountRows.logbookRecap.mount();
    if (typeof this._racingArmOff === 'function') {
      try { this._racingArmOff(); } catch (_) { /* previous init */ }
    }
    const offRacingNew = this.bus.on('game:new', (opts) => noteRacingNewGame(opts));
    const offRacingArm = this.bus.on('game:started', () => {
      const result = completeRacingLaunch(this.ctx);
      // Worker lane resolves the arm on the rpc ack — same menu-reopen rule applies there.
      const reopenMenuOnFailure = (resolved) => {
        if (resolved && resolved.ok !== true) {
          // Later game:started listeners close the launch screens. Reopen the menu after
          // that synchronous fan-out, unless another public transition already took over.
          queueMicrotask(() => {
            if (this.state.mode === 'menu') this._showMainMenuWhenReady?.();
          });
        }
      };
      if (result && typeof result.then === 'function') result.then(reopenMenuOnFailure);
      else reopenMenuOnFailure(result);
    });
    this._racingArmOff = () => {
      if (typeof offRacingNew === 'function') offRacingNew();
      if (typeof offRacingArm === 'function') offRacingArm();
    };

    // Register the administrative-blackout capture fence before any interactive comms/HUD module.
    // Document capture listeners on the same target run in registration order, so constructing the
    // input router after a prompt would let that earlier prompt act before the fence could stop it.
    this.input = createUiInput(ctx, this.screenManager, {
      isShipScreenRequestPending: () => !!this._shipScreenOpenRequest,
      toggleShipScreenRequest: () => this._toggleShipScreenOpenRequest(),
      cancelShipScreenRequest: () => this._cancelShipScreenOpenRequest(),
    });
    this._bindShipScreenRequestInvalidation();

    // comms / graffiti / endgame narrative overlay (story system drives it via events)
    replaceCommsOwner(this, ctx);
    // Nemesis packet (Counterexample): optional edge comms panel + surrender button, mounted into
    // the flight UI layer like the comms backlog button. Fail-safe: a missing #ui-root (headless
    // boot, test harness) or a mount error is contained and leaves the sim untouched.
    this._doorMountRows.nemesisComms.mount();
    // Packet 09 (Three Capitals): authored attack-warning overlay. Renderer-only: the exact
    // world-space shapes the score evaluates, projected by the gameplay camera. Fail-safe like
    // every DOM mount here — a missing #ui-root (headless boot) or mount error leaves the sim
    // untouched. Voice/toast handling lives in the score system itself (helpers.voice.say with a
    // toast fallback), not in this overlay.
    if (this.capitalBossOverlay && typeof this.capitalBossOverlay.destroy === 'function') {
      this.capitalBossOverlay.destroy();
    }
    this.capitalBossOverlay = null;
    // Boot repair 2026-09-20: the static import of './capitalBossOverlayMount.js' landed while
    // the module itself is still an uncommitted worktree file of the capital-boss lane, so every
    // clean checkout 404'd the whole uiRoot module and the default route never booted. The
    // guarded dynamic import below restores boot immediately and lights the overlay back up with
    // no re-wiring the moment that lane commits its packet.
    try {
      import('./capitalBossOverlayMount.js').then(
        (m) => {
          this.capitalBossOverlay = m.mountCapitalBossOverlay({
            root: document.getElementById('ui-root'),
            bus: this.bus,
            state: this.state,
            helpers: this.helpers,
          });
        },
        (e) => { console.warn('[ui] capital boss overlay module unavailable', e); },
      );
    } catch (e) { console.warn('[ui] capital boss overlay mount failed', e); }
    // ONE decision surface for the whole flight layer (promptDeck): the encounter/inspection/
    // parley/signal/recovery/customs adapters below subscribe to their events and render INTO it.
    this.promptDeck = createPromptDeck(ctx);
    this._doorMountRows.encounterChoicePrompt.mount();
    this._doorMountRows.aftermathChoicePrompt.mount();
    this._doorMountRows.longBerthPrompt.mount();
    this._doorMountRows.crewPrompt.mount();
    this._doorMountRows.lawfulInspectionPrompt.mount();
    this._doorMountRows.proExperiences.mount();

    // Wingman command radial (Micro-Loops) — a quick fleet-command wheel on the Z key.
    this._doorMountRows.wingmanRadial.mount();

    // the always-mounted flight HUD
    const markerHost = typeof document !== 'undefined' ? document.getElementById('ui-root') : null;
    const markerBefore = typeof document !== 'undefined' ? document.getElementById('hud') : null;
    this.markerCanvas = createMarkerCanvas(markerHost, { before: markerBefore });
    if (this.markerCanvas) ctx.markerCanvas = this.markerCanvas;
    else delete ctx.markerCanvas;
    this.hud = createHud(ctx, this.alerts);
    this._derelictTask = registerRootHudTasks(this);
    this.bandHud = createBandHud(ctx);
    this._doorMountRows.fieldBuild.mount();
    // Remount: same teardown destroy() uses — a failed re-mount below leaves nulls, not zombies.
    this.disposeHudOverlays();
    try {
      const uiRootEl = typeof document !== 'undefined' ? document.getElementById('ui-root') : null;
      this.racingHud = mountRacingHud({
        root: uiRootEl,
        bus: this.bus,
        state: this.state,
        screens: this.screenManager,
      });
      // The venue HUD plate ("Challenges") exists only inside a Combat Lab session — a dev surface —
      // so a player boot mounts nothing here (same pattern as agentFeedback below).
      this.physicsVenueHud = SF_DEV ? mountPhysicsVenueHud({ root: uiRootEl, bus: this.bus, state: this.state, screens: this.screenManager }) : null;
      this.spectrumOverlay = mountSpectrumOverlay({ root: uiRootEl, state: this.state, helpers: this.helpers, screens: this.screenManager });
      this.agentFeedback = DEV_SEAMS_OPEN ? mountAgentFeedback({ ...ctx, screens: this.screenManager }) : null;
    } catch (e) { console.warn('[ui] racing tape mount failed', e); }

    this.worldObject = createWorldObjectInteraction(ctx, this.screenManager);

    this.windowTitle = installWindowTitle(document, { bus: this.bus, read: () => readWindowTitleView(this.state) });

    // Door sync (FND-STRUCT-DOOR-UI): decide every door row against the run this init landed
    // in, then re-decide at each run boundary. The frame backstop covers a boundary whose
    // event ordering differs (worker mirror lag); both paths call the one sync.
    this._syncUiDoorMounts();
    {
      const offs = [];
      for (const event of ['run:started', 'run:ended', 'game:started', 'game:newGame', 'game:exitToMenu']) {
        const off = this.bus.on(event, () => this._syncUiDoorMounts?.());
        if (typeof off === 'function') offs.push(off);
      }
      this._doorSyncOffs = () => { for (const off of offs.splice(0)) { try { off(); } catch (_) {} } };
    }

    // No DOM gunsight: the world pointer (render/targetReticle.js) is the one aiming mark.
    // This block only owns the native cursor's mode (mouse image, stick, or the world pointer
    // taking over) and the combat-stick deflection widget below.
    const hudRoot = document.getElementById('hud');
    const flightPointer = createFlightPointerTracker(window, document);
    const nativeCursor = installNativeFlightCursor(document);
    const pointerLockWatchdog = createPointerLockWatchdog({
      state: this.state,
      bus: this.bus,
      doc: typeof document !== 'undefined' ? document : null,
      win: typeof window !== 'undefined' ? window : null,
      workerLane: ctx.simLane === 'worker',
    });

    this._destroyFlightCursor = () => {
      flightPointer.destroy();
      nativeCursor.destroy();
      pointerLockWatchdog.destroy();
      document.body.classList.remove('sf-flight-cursor', 'sf-flight-pointer', 'sf-flight-pointer-world');
      this._syncFlightCursor = null;
      this._destroyFlightCursor = null;
    };
    const autoTargetFlightStick = document.createElement('div');
    autoTargetFlightStick.id = 'auto-target-flight-stick';
    autoTargetFlightStick.setAttribute('aria-hidden', 'true');
    autoTargetFlightStick.innerHTML = '<div class="sf-combat-stick__base"><span class="sf-combat-stick__crosshair"></span><span class="sf-combat-stick__knob"></span></div>';
    hudRoot.appendChild(autoTargetFlightStick);
    const autoTargetStickKnob = autoTargetFlightStick.querySelector('.sf-combat-stick__knob');
    let lastStickDisplay = null;
    let lastStickTransform = null;
    let lastStickActive = null;

    let lastWorldPointer = false;
    let lastCursorMode = null;

    // Bind-sheet copy lives in Help / Settings. The flight windshield no longer mounts a key laundry.
    setPromptScheme(this.state && this.state.settings && this.state.settings.gameplay
      && this.state.settings.gameplay.controlScheme);
    setPromptBindings(this.state);
    this.bus.on('settings:changed', () => {
      setPromptScheme(this.state && this.state.settings && this.state.settings.gameplay
        && this.state.settings.gameplay.controlScheme);
      setPromptBindings(this.state);
      // Read the applied palette after the settings listeners update accessibility classes.
      queueMicrotask(() => nativeCursor.refresh());
    });

    const syncFlightCursor = (visible, reticleAlive = visible) => {
      const st = this.state;
      const autoTarget = !!(visible && st && st.input && st.input.autoFire);
      const frame = this.hud?.projections;
      const viewW = frame?.active ? frame.width : (typeof innerWidth === 'number' ? innerWidth : 0);
      const viewH = frame?.active ? frame.height : (typeof innerHeight === 'number' ? innerHeight : 0);
      // CONTROLLER-1: a live pad-aim stick outranks any parked mouse pointer — the sight
      // tracks the projected aimWorld the sim already authored.
      const padPosition = autoTarget ? null : padAimReticlePosition(this, st, viewW, viewH);
      const position = padPosition
        || flightReticlePosition(st, viewW, viewH, flightPointer.pointer);
      const flightStick = st && st.input && st.input.autoTargetVector;
      // Page-owned pointer-lock lease: the render loop enforces the invariant in every UI
      // state, including while a menu freezes simulation ticks. Release is checked against
      // page facts plus pure flight; the mode itself is untouched.
      pointerLockWatchdog.sync(visible);
      // Only combat-stick mode hides the native pointer for a centered sight. Ordinary
      // flight always selects the native target image, even before the first mouse event
      // or after a transient focus/input reset. Windows/browser owns its actual position.
      // Pad aim needs no focused mouse pointer: the OS cursor hides (stick mode) while the
      // stick is steering the sight.
      const targetCursorVisible = !!(reticleAlive && position
        && (flightPointer.pointer.focused || padPosition));
      const cursorMode = padPosition && visible ? 'stick'
        : flightCursorMode(st, visible, targetCursorVisible);
      if (lastCursorMode !== cursorMode) {
        lastCursorMode = cursorMode;
        document.body.classList.toggle('sf-flight-pointer', cursorMode === 'mouse');
        document.body.classList.toggle('sf-flight-cursor', cursorMode === 'stick');
      }
      // The world pointer (render/targetReticle.js) is the cursor while it draws: the platform
      // image goes away only once it reports itself live, so a stalled renderer never leaves the
      // player with no pointer at all.
      const worldPointer = cursorMode === 'mouse' && !!(st && st.render && st.render.worldPointerLive);
      if (worldPointer !== lastWorldPointer) {
        lastWorldPointer = worldPointer;
        document.body.classList.toggle('sf-flight-pointer-world', worldPointer);
      }
      const nextStickDisplay = autoTarget ? 'block' : 'none';
      if (lastStickDisplay !== nextStickDisplay) {
        lastStickDisplay = nextStickDisplay;
        autoTargetFlightStick.style.display = nextStickDisplay;
      }
      if (autoTarget) {
        const stickX = Number.isFinite(flightStick?.screenX) ? flightStick.screenX : 0;
        const stickY = Number.isFinite(flightStick?.screenY) ? flightStick.screenY : 0;
        const knobTravelPx = 38;
        const nextStickTransform = `translate3d(${(stickX * knobTravelPx).toFixed(1)}px,${(stickY * knobTravelPx).toFixed(1)}px,0)`;
        if (lastStickTransform !== nextStickTransform) {
          lastStickTransform = nextStickTransform;
          autoTargetStickKnob.style.transform = nextStickTransform;
        }
        const stickActive = flightStick?.active === true;
        if (lastStickActive !== stickActive) {
          lastStickActive = stickActive;
          autoTargetFlightStick.classList.toggle('is-active', stickActive);
        }
      }
      if (!visible) return;
    };
    this._syncFlightCursor = syncFlightCursor;
    const setFlightUI = (visible) => {
      syncFlightCursor(visible);
    };
    const refreshFlightUI = () => {
      // An auto-launch can enter flight before the boot overlay lifts. Retire
      // the title's watcher, input fence and media as soon as it loses the menu.
      if (this.state?.mode !== 'menu') this._cinematicTeardown?.();
      const modalOpen = this.screenManager && this.screenManager.isOpen && this.screenManager.isOpen();
      const docked = this.state && this.state.ui && this.state.ui.docked === true;
      setFlightUI(this.state && this.state.mode === 'flight' && !modalOpen && !docked);
    };
    this.bus.on('mode:changed', refreshFlightUI);
    // initial
    setTimeout(refreshFlightUI, 50);

    // === Title route: launch straight to the title (FIRST-PICTURE-1) ===
    // The old cinematic splash ("SPACE FLIGHT & EXPLORATION · CLICK OR PRESS
    // ANY KEY") is gone: boot lands on the title with no key/click gate and
    // no second splash. Chromium audio unlock stays global — audioSystem
    // creates/resumes its AudioContext on the first real pointerdown/keydown,
    // which now happens on the title itself.
    this._cinematicActive = false;
    this._pendingMainMenu = false;
    this._registeredScreens = new Set();
    const showMainMenuWhenReady = () => {
      if (this._titleFlowDisposed) {
        this._pendingMainMenu = false;
        return;
      }
      // FIRST-PICTURE-1: there is no splash to build/focus under anymore —
      // the menu is the first surface after the boot, so it comes up at once.
      if (this._cinematicActive) {
        this._pendingMainMenu = true;
        return;
      }
      if (!this.state || this.state.mode !== 'menu') {
        this._pendingMainMenu = false;
        return;
      }
      // Ledger A2 (design/overhaul/08_INTERFACE.md §2): the first boot never asks about motion —
      // the title is the first screen, the choice lives in Settings > Access. The menu waits for
      // its own and both primary doors' (New Game + Swarm) registration so no player clicks a
      // half-registered menu (with a fallback if crucible failed to import).
      const menuReady = this._registeredScreens &&
        this._registeredScreens.has('mainMenu') &&
        this._registeredScreens.has('newGame') &&
        (this._registeredScreens.has('crucible') || this._crucibleBootFailed === true);
      if (this.screenManager && menuReady) {
        if (!this.screenManager.top()) this.screenManager.pushScreen('mainMenu');
        this._pendingMainMenu = false;
      } else {
        this._pendingMainMenu = true;
      }
    };
    this._showMainMenuWhenReady = showMainMenuWhenReady;

    // FIRST-PICTURE-1: no splash, no gate — land on the title as soon as
    // the boot shell hands off. One boot sequence, then the title.
    this._cinematicTeardown = null;
    setTimeout(() => {
      showMainMenuWhenReady();
    }, 80);

    // Expose a simple professional video player for the generated C-INTRO clips (cool factor, uses the 6s videos we created).
    this.playCinematic = (videoPath = 'assets/cinematics/C-INTRO-01_6s.mp4', title = 'Intro') => {
      const ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;z-index:5000;background:rgba(3,5,10,0.92);display:flex;align-items:center;justify-content:center;';
      const wrap = document.createElement('div');
      wrap.style.cssText = 'max-width:92vw;max-height:92vh;position:relative;';
      const vid = document.createElement('video');
      vid.src = videoPath;
      vid.autoplay = true;
      vid.controls = true;
      vid.playsInline = true;
      vid.style.cssText = 'max-width:100%;max-height:82vh;border:1px solid #3d4754;box-shadow:0 14px 44px rgba(0,0,0,.6);';
      const hint = document.createElement('div');
      hint.style.cssText = 'text-align:center;margin-top:8px;color:#d3e6ff;font-family:var(--mono);letter-spacing:2px;opacity:0.7;';
      hint.textContent = `${title} — click backdrop to close`;
      wrap.append(vid, hint);
      ov.appendChild(wrap);
      ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
      vid.addEventListener('ended', () => setTimeout(() => ov.remove(), 400));
      document.getElementById('ui-root').appendChild(ov);
    };
    window.playSpaceFaceCinematic = this.playCinematic; // handy for console or future buttons

    // navigation fallback events (screens may emit these if they can't reach the manager)
    this.bus.on('ui:pushScreen', (payload = {}) => {
      const id = payload && payload.id;
      if (!id) return;
      // Map authority: route galaxyMap pushes through openGalaxyMap with focus intent.
      if (isMapScreenId(id)) {
        openGalaxyMap({
          state: this.state,
          bus: this.bus,
          screenManager: this.screenManager,
        }, {
          screenId: id,
          focus: payload.focus,
          sectorId: payload.sectorId,
          missionId: payload.missionId,
          stationId: payload.stationId,
          pos: payload.pos,
          label: payload.label,
          source: payload.source || 'ui:pushScreen',
        });
        return;
      }
      if (id === 'crucibleDraft' && this.screenManager.top() === id) return;
      this.screenManager.pushScreen(id);
    });
    this.bus.on('ui:popScreen', () => this.screenManager.popScreen());
    // Close ONE named screen, and only if it is the one on top. An owner that opened a surface
    // (the Crucible draft / refit) needs to close its own without popping whatever a player
    // stacked above it (PQ-133 CRU-016).
    this.bus.on('ui:closeScreen', (payload = {}) => {
      const id = payload && payload.id;
      if (!id) return;
      if (this.screenManager.top() === id) this.screenManager.popScreen();
    });
    this.bus.on('ui:replaceScreen', ({ id }) => { if (id) this.screenManager.replaceScreen(id); });
    this.bus.on('ui:closeAll', () => {
      this._cancelPendingScreenRetry();
      this.screenManager.closeAll();
    });
    // PQ-015 component sub-selection: cycle a component (subsystem / salvage weak-point) on the
    // current target. Reachable via the target panel component chip (DOM); a keyboard binding is a
    // pending input.js shared-change request (see REPORT). Selection is transient on state.ui.
    this.bus.on('ui:cycleComponent', ({ dir } = {}) => cycleTargetComponent(this.state, dir || 1, this.bus));

    // Dock transition overlay
    const dockFade = document.createElement('div');
    dockFade.className = 'sf-dock-fade';
    dockFade.id = 'sf-dock-overlay';
    dockFade.hidden = true;
    dockFade.setAttribute('aria-hidden', 'true');
    if (typeof document !== 'undefined' && document.head && !document.getElementById('sf-dock-blackout-style')) {
      const blackoutStyle = document.createElement('style');
      blackoutStyle.id = 'sf-dock-blackout-style';
      blackoutStyle.textContent = '#sf-dock-overlay.sf-administrative-blackout { background:#05070d; }';
      document.head.appendChild(blackoutStyle);
    }
    const blackoutStatus = document.createElement('div');
    blackoutStatus.className = 'sr-only';
    blackoutStatus.setAttribute('role', 'status');
    blackoutStatus.setAttribute('aria-live', 'assertive');
    blackoutStatus.setAttribute('aria-atomic', 'true');
    blackoutStatus.tabIndex = -1;
    dockFade.appendChild(blackoutStatus);
    // The arrival word: said on the first dock of the session only (20_THE_FIRST_HOUR rule 4).
    const dockWord = document.createElement('div');
    dockWord.className = 'sf-dock-word';
    dockWord.hidden = true;
    dockWord.setAttribute('role', 'status');
    dockWord.style.cssText = 'position:absolute;left:0;right:0;top:44%;text-align:center;'
      + 'font:600 28px/1.2 var(--dp-face-display, "Archivo", "SpaceFace Symbols", system-ui, sans-serif);letter-spacing:0.28em;'
      + 'text-transform:uppercase;color:var(--dp-lamp, #f2b950);pointer-events:none;';
    dockFade.appendChild(dockWord);
    let dockWordSaid = false;
    let dockSkipOff = null;
    document.getElementById('ui-root').appendChild(dockFade);
    const dockFadeLeases = createFadeLeaseController(dockFade);
    // The veil is a transition, never a state: a missed release in one of the many dock/undock
    // paths must not leave the flight scene and HUD under a near-black sheet. Every acquisition
    // arms one bounded release; the ordinary release clears it.
    let dockFadeWatchdog = 0;
    const clearDockFadeWatchdog = () => {
      if (!dockFadeWatchdog) return;
      clearTimeout(dockFadeWatchdog);
      dockFadeWatchdog = 0;
    };
    const armDockFadeWatchdog = (ms, reason = 'dock') => {
      clearDockFadeWatchdog();
      dockFadeWatchdog = setTimeout(() => {
        dockFadeWatchdog = 0;
        dockFadeLeases.release(reason);
      }, Math.max(250, Number(ms) || 0));
    };
    const showDockFade = (reason = 'dock') => dockFadeLeases.acquire(reason);
    const hideDockFade = (reason = 'dock') => {
      clearDockFadeWatchdog();
      dockFadeLeases.release(reason);
    };
    const boardingAnnouncement = {
      blackout: 'Fulfillment administrative boarding. Flight and interface controls are locked.',
      transit: 'Fulfillment administrative transit in progress.',
      wake_pending: 'Fulfillment routing complete. Restoring ship controls.',
      complete: 'Routing complete. Variance resolved. Ship controls restored.',
      cancelled: 'Fulfillment administrative transit cancelled. Ship controls restored.',
    };
    let blackoutPreviousFocus = null;
    const applyFulfillmentBlackout = ({ active, wasActive, phase }) => {
      if (active && !wasActive) {
        // Snapshot before body modal/HUD inert mutations can blur a focused HUD control.
        blackoutPreviousFocus = document.activeElement && document.activeElement !== document.body
          ? document.activeElement
          : null;
      }
      this._fulfillmentBlackoutActive = active;
      // Phase transitions can repeat after save rehydration; this lease is absolute/idempotent,
      // unlike dock/drill transitions, whose same-reason overlaps are reference-counted.
      dockFadeLeases.set('fulfillment', active);
      blackoutStatus.textContent = boardingAnnouncement[phase] || '';

      // Keep the normal modal/input and accessibility contracts authoritative while the simulation
      // and deterministic boarding FSM continue advancing underneath the presentation fence.
      const screenOpen = !!(this.screenManager && this.screenManager.isOpen && this.screenManager.isOpen());
      const externalOpen = active || isConfirmOpen()
        || !!(this.comms && this.comms.isModalOpen && this.comms.isModalOpen());
      // During a blackout isLiveOverlay() is false by definition, so live screens collapse into the
      // full modal treatment here. The plain two-input reconciliation is the pinned K1 lifecycle
      // landmark; only a live overlay takes the softened third input.
      const liveOverlay = !!(this.screenManager && this.screenManager.isLiveOverlay
        && this.screenManager.isLiveOverlay());
      if (liveOverlay) syncModalChrome(screenOpen, externalOpen, liveOverlay);
      else syncModalChrome(screenOpen, externalOpen);
      const docked = !!(this.state.ui && this.state.ui.docked === true);
      if (this.screenManager && typeof this.screenManager.syncHudAccessibility === 'function') {
        this.screenManager.syncHudAccessibility(screenOpen || externalOpen || docked || this.state.mode !== 'flight');
      }

      if (active && !wasActive) {
        requestUiFrame(() => {
          if (!this._fulfillmentBlackoutActive || dockFade.hidden) return;
          try { blackoutStatus.focus({ preventScroll: true }); } catch (_) { blackoutStatus.focus(); }
        });
      } else if (!active && wasActive) {
        const restore = blackoutPreviousFocus;
        blackoutPreviousFocus = null;
        if (restore && restore.isConnected && !restore.inert && typeof restore.focus === 'function') {
          try { restore.focus({ preventScroll: true }); } catch (_) { restore.focus(); }
        }
      }
    };
    this._fulfillmentBlackoutActive = false;
    if (!this.state.ui) this.state.ui = {};
    this.state.ui.fulfillmentBlackoutActive = false;
    const boardingFence = createBoardingPhaseFence(this.state, this.bus, applyFulfillmentBlackout);
    let blackoutTornDown = false;
    const teardownFulfillmentBlackout = () => {
      if (blackoutTornDown) return;
      blackoutTornDown = true;
      boardingFence.destroy();
      dockFadeLeases.destroy();
      if (dockFade.parentNode) dockFade.parentNode.removeChild(dockFade);
      if (this._fulfillmentBlackoutTeardown === teardownFulfillmentBlackout) {
        this._fulfillmentBlackoutTeardown = null;
      }
    };
    this._fulfillmentBlackoutTeardown = teardownFulfillmentBlackout;
    // Re-init may happen between save:loaded and the next phase event. Rehydrate immediately from
    // the semantic incident so no render/input frame exposes controls during transit or wake-up.
    boardingFence.sync(this.state && this.state.factionPresence && this.state.factionPresence.boarding);

    this.bus.on('dock:docked', (payload = {}) => {
      if (!commitDockedUiState(this.state, payload, this.bus)) return;
      const { stationId } = payload;
      this.screenManager.syncVisibility();

      // Release an older transition before acquiring this same named fade lease.
      invalidateDockedStationPresentation(this);
      // Phase 1: fade to dark
      showDockFade('dock');
      // The station screen has its own retry; the veil is never allowed to outlive this bound.
      armDockFadeWatchdog(2_600);
      // Arrival beat: ~0.9 s of veil (0.35 s under reduced motion) with the berth's name on the
      // first dock, ended early by any key. The sim is already docked; nothing here blocks it.
      const reducedDock = !!(this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce)
        || !!(document.documentElement && document.documentElement.classList
          && document.documentElement.classList.contains('sf-reduce-motion'));
      const arrivalMs = reducedDock ? 350 : 900;
      if (!dockWordSaid) {
        dockWordSaid = true;
        let berthName = '';
        try { berthName = this._stationNameFor ? String(this._stationNameFor(this.state, stationId) || '') : ''; } catch (_) { berthName = ''; }
        dockWord.textContent = berthName ? berthName.toUpperCase() : 'DOCKED';
        dockWord.hidden = false;
      }
      if (dockSkipOff) dockSkipOff();
      const dockedAt = Date.now();
      const onSkip = (ev) => {
        if (ev && ev.repeat) return;
        if (Date.now() - dockedAt < 250) return;
        const pendingDock = this._pendingDockedStationPresentation;
        if (pendingDock && typeof pendingDock.skip === 'function') pendingDock.skip();
      };
      window.addEventListener('pointerdown', onSkip, true);
      const disposeSkipKey = registerScreenHandler({ shortcut: 'global', onKeyCapture: onSkip });
      dockSkipOff = () => {
        disposeSkipKey();
        window.removeEventListener('pointerdown', onSkip, true);
        dockSkipOff = null;
      };

      // The station hub mounts under the veil: build + one style/layout pass now so the
      // Phase-2 swap flips visibility instead of paying a whole-app mount inside it.
      if (this._registeredScreens && this._registeredScreens.has('station')) {
        try { this._warmScreen('station'); } catch (e) { console.error(e); }
      }

      // Dock fly-in: the queue's dock look widens the view ~25% over the fade so the
      // approach reads as a committed fly-in, then returns to the follow frame on its
      // own (fh2-feel-frame camera-look-callers — requestDockCameraLook owns the beat;
      // the old direct pushZoom writer is gone). The dock sound is the audio system's
      // own on dock:docked (audioSystem._onDocked: the re-tuned sfx_dock_clunk swell,
      // then a low confirm); no UI cue here, or the chime plays twice (Frontend Task C §1.2).
      requestDockCameraLook(this.state, reducedDock);

      const dockToken = scheduleDockedStationPresentation(this, stationId, (finish) => {
        dockWord.hidden = true;
        if (dockSkipOff) dockSkipOff();
        // Phase 2: at peak darkness, do the screen swap. The station screen is a deferred-wave
        // import — if it has not registered yet, wait for it instead of dropping the push (a
        // dropped push while docked leaves the player staring at the fade with dead controls).
        if (this.screenManager.top() !== 'station') {
          this._pushScreenWhenRegistered('station', 200, {
            onSettled: (opened, reason) => { if (!opened && reason === 'failed') releaseFailedDock(this, dockToken, stationId); },
          });
        } else this.screenManager.syncVisibility();

        // Phase 3: fade back in
        setTimeout(() => {
          finish();
        }, 50); // brief hold at full dark before fading back
      }, () => { dockWord.hidden = true; if (dockSkipOff) dockSkipOff(); hideDockFade('dock'); }, { delayMs: arrivalMs }); // matches the CSS transition duration
      // Start the screen-only module load under the dock veil. Phase 2 still owns the public open;
      // its retry preserves the first dock intent if the import is slower than the ceremony.
      if (screenPushRequestIsLive(this, 'station')) this._ensureStationScreenRegistered();
    });
    // Docked undock transition. Bare dock:undocked while docked is gated by installStationExitGate
    // (stationHub) into station:exitRequest; only committed undocks reach combat/save/this handler.
    this.bus.on('dock:undocked', (payload = {}) => {
      // Defense in depth: if a bare undock slips through before the gate is installed, re-route.
      if (this.state.ui && this.state.ui.docked === true && !(payload && payload.committed)) {
        this.bus.emit('station:exitRequest', {
          intent: payload.intent === 'explicit' ? 'explicit' : 'implicit',
          source: (payload && payload.source) || 'dock:undocked',
          opener: payload && payload.opener,
          held: !!(payload && payload.held),
        });
        return;
      }

      const departure = invalidateDockedStationPresentation(this);
      this._departingBerth = departure;
      if (this.screenManager.top() === 'pause') this.screenManager.refreshTop?.();

      // Phase 1: a short dip, not a hold. Undocking is not a scene load: the berth screen is
      // already mounted, so the player should be flying before the dip can read as dusk.
      showDockFade('dock');
      armDockFadeWatchdog(900);

      // Launch reveal: a brief push-zoom on undock so emerging from the station reads as momentum.
      const camCtrl = this.state.render && this.state.render.cameraCtrl;
      if (camCtrl && typeof camCtrl.pushZoom === 'function') camCtrl.pushZoom(0.18, 0.7);

      setTimeout(() => {
        // A second dock or a restore must never be released by an old timer.
        if (this._departingBerth !== departure) {
          dockFadeLeases.release('dock');
          return;
        }
        this._departingBerth = null;
        // Phase 2: at the dip's foot, do the screen swap
        completeUndockPresentation(this);

        // Phase 3: release at once — the CSS 0.4 s fade is the reveal, and the player is already
        // flying underneath it.
        hideDockFade('dock');
      }, 180);
    });

    this._wireDrillApproach({ showDockFade, hideDockFade, armDockFadeWatchdog });

    // mode → boot screen: show Main Menu only if state.mode==='menu' (it's 'flight' now → just HUD).
    // Preload station code during idle Adventure flight. The dock veil owns mounting and layout.
    const warmFirstDock = () => {
      this._stationWarmTimer = null;
      const state = this.state;
      const cycle = this._screenRegistrationCycle;
      const mayPreload = () => state && this.state === state && this._screenRegistrationCycle === cycle
        && state.mode === 'flight' && !state.ui?.docked && !this._survivalRunLive();
      if (!mayPreload() || typeof requestIdleCallback !== 'function') return;
      requestIdleCallback(() => {
        if (!mayPreload()) return;
        this._ensureStationScreenRegistered().catch(() => {});
        import('./sectorLawPresenter.js').then((m) => { this._stationNameFor = m.stationName; }).catch(() => {});
      }, { timeout: 4000 });
    };
    this.bus.on('game:started', () => {
      if (this._stationWarmTimer) clearTimeout(this._stationWarmTimer);
      this._stationWarmTimer = setTimeout(warmFirstDock, 6000);
      reconcileGameStartedScreens(this);
      boardingFence.sync(this.state && this.state.factionPresence && this.state.factionPresence.boarding);
      refreshFlightUI();
    });
    // Ironman permadeath: combat.kill() emits game:over instead of respawning. Open the game-over
    // screen over the wreck. The screen loads via dynamic import (registerScreens path), so retry
    // briefly until the 'gameOver' screen is registered, then push it (idempotent — only push once).
    this.bus.on('game:over', () => {
      boardingFence.sync({ phase: 'cancelled' });
      // A Crucible death is the end of a scored run, not a ship loss with a recovery berth. The
      // run's own results surface opens from run:resultsReady below; the after-action screen with
      // its "continue from the recovery dock" offer would be nonsense in an arena.
      if (this._survivalRunLive()) return;
      if (this._gameOverShown) return;
      this._gameOverShown = true;
      this._pushScreenWhenRegistered('gameOver', 60);
    });
    // Reset the one-shot gate when a new game starts or a save loads (a loaded save is alive again).
    // CRUCIBLE (PQ-133 CRU-018): results open for BOTH endings — a death (run:ended) and a
    // victory (a terminal phase transition, which emits no run:ended).
    this.bus.on('band:swarmBuildAnnounced', ({ name } = {}) => {
      const build = this.state.settings?.bestSwarmBuild;
      if (!build || build.name !== name) return;
      this.state.settings.bestSwarmBuild = { ...build, pending: false };
      laneWriteSetting(this.state, 'settings.bestSwarmBuild', this.state.settings.bestSwarmBuild);
      this.bus.emit('settings:changed', { section: null, key: 'bestSwarmBuild' });
    });
    wireRunResultsPlate(this);
    this.bus.on('game:over:dismissed', () => {
      this._cancelPendingScreenRetry();
      this._gameOverShown = false;
    });
    wireMenuExit(this);
    this.bus.on('game:new', () => { invalidateDockedStationPresentation(this); });
    this.bus.on('game:started', () => { this._gameOverShown = false; });
    this.bus.on('save:restoring', () => { invalidateDockedStationPresentation(this); });
    this.bus.on('save:loaded', () => {
      invalidateDockedStationPresentation(this);
      this._cancelPendingScreenRetry();
      // clear any stale modal restored from a save; HUD returns
      clearDockedUiState(this.state);
      this.screenManager.closeAll();
      // closeAll does not emit game:over:dismissed, so the one-shot latch must reset here — a stale
      // 'already shown' would otherwise swallow the next death's after-action surface.
      this._gameOverShown = false;
      // Same release as game:started — the Load screen's stage hull is the other Launch-path leak.
      this.screenManager.releaseScreen('newGame');
      this.screenManager.releaseScreen('saveLoad');
      this.screenManager.syncVisibility();
      boardingFence.sync(this.state && this.state.factionPresence && this.state.factionPresence.boarding);
      refreshFlightUI();
      // SF-285: a save written mid-defeat restores the wreck with its durable defeat intact — the
      // after-action surface is the only recovery affordance for that hull. Re-present it AFTER
      // closeAll so the same boundary cannot immediately unmount it.
      if (restoredDefeatIntent(this.state) && !this._survivalRunLive()) {
        this._gameOverShown = true;
        this._pushScreenWhenRegistered('gameOver', 60);
      }
    });

    // register all modal screens (dynamic + per-screen guarded). The Main Menu is shown by the
    // registerScreens() resolution path IF state.mode is still 'menu' when it loads — this avoids
    // a race: main.js flips mode→'flight' synchronously after registry.init(), before the screen
    // import promises resolve, so on a normal flight boot the menu is (correctly) not shown.
    this.registerScreens();
    this.screenManager.syncVisibility();
  },

  /** True while a Survival run is live — used to route death to the Crucible results surface. */
  _survivalRunLive() {
    const run = this.state && this.state.run;
    return !!(run && run.kind === 'survival' && run.phase !== 'inactive');
  },

  // Dynamically import + register the automatic screen waves; station is demand-loaded at dock.
  registerScreens() {
    const registrationCycle = this._screenRegistrationCycle;
    const registerOne = ({ path, load, name }) => load()
      .then((mod) => {
        if (!isScreenRegistrationCycleCurrent(registrationCycle)) return;
        const def = mod && (mod[name] || mod.default);
        if (!def || !def.id) { console.warn(`[ui] screen "${name}" missing valid export`); return; }
        // The title chunk registered the main menu and it is on the stack: registering it again
        // would replace the live screen under the player's hands.
        const alreadyLive = def.id === 'mainMenu' && this.screenManager.hasScreen('mainMenu');
        try { if (!alreadyLive) this.screenManager.register(def); }
        catch (err) { console.error(`[ui] register("${def.id}") failed:`, err); return; }
        if (!this._registeredScreens) this._registeredScreens = new Set();
        this._registeredScreens.add(def.id);
        // Registration stays available for immediate opens. The optional hidden mount
        // and layout run only when loading, at the title, docked or explicitly paused.
        if (!SCREEN_PREWARM_DEFER.has(def.id)) {
          (this._screenPrewarmQueue || (this._screenPrewarmQueue = [])).push(def.id);
          this._drainScreenPrewarmQueue(registrationCycle);
        }
        if (this.state.mode === 'menu' && this.screenManager.top && this.screenManager.top() === 'mainMenu') {
          try { this.screenManager.refreshTop(); } catch (e) { console.error(e); }
        }
        // If we are in menu mode and the title flow just became usable, show it. The title screen
        // waits for both primary door targets (New Game + Swarm) so players never click a half-registered menu.
        if ((def.id === 'mainMenu' || def.id === 'newGame' || def.id === 'crucible') &&
          this.state.mode === 'menu' && (this._pendingMainMenu || !this.screenManager.isOpen())) {
          try { if (this._showMainMenuWhenReady) this._showMainMenuWhenReady(); }
          catch (e) { console.error(e); }
        }
        // A docked arrival may have requested this module while the dock veil was running. Warm
        // its owner-scheduled mount before the deferred first open; the pending screen retry still
        // owns the public action and survives a slower import.
        if (def.id === 'station' && isDockedStationState(this.state)
          && this.state.mode !== 'menu' && this.state.mode !== 'loading'
          && this.screenManager.top() !== 'station') {
          try { this._warmScreen('station'); } catch (e) { console.error(e); }
          try { this.screenManager.pushScreen('station'); } catch (e) { console.error(e); }
          if (this.screenManager.top() !== 'station') {
            releaseFailedDock(this, this._dockedStationPresentationToken, this.state.ui.dockedStationId);
          }
        }
      })
      .catch((err) => {
        console.warn(`[ui] screen module "${path}" unavailable:`, err && err.message ? err.message : err);
        if (name === 'crucibleScreen') {
          this._crucibleBootFailed = true;
          if (this.state && this.state.mode === 'menu' && (this._pendingMainMenu || !this.screenManager.isOpen())) {
            try { if (this._showMainMenuWhenReady) this._showMainMenuWhenReady(); } catch (e) { console.error(e); }
          }
        }
      });
    this._registerScreenEntry = registerOne;

    const boot = [];
    const rest = [];
    for (const entry of SCREEN_MODULES) {
      (BOOT_SCREEN_EXPORTS.has(entry.name) ? boot : rest).push(entry);
    }
    const REST_BATCH = 3;
    this._screenRegistrationPromise = Promise.allSettled(boot.map(registerOne)).then(async () => {
      if (!isScreenRegistrationCycleCurrent(registrationCycle)) return;
      await yieldPresentationFrame();
      for (let i = 0; i < rest.length; i += REST_BATCH) {
        if (!isScreenRegistrationCycleCurrent(registrationCycle)) return;
        await Promise.allSettled(rest.slice(i, i + REST_BATCH).map(registerOne));
        await yieldPresentationFrame();
      }
    }).then(() => {
      if (isScreenRegistrationCycleCurrent(registrationCycle)) {
        this._screenRegistrationSettledGeneration = registrationCycle.generation;
        // The title chunk's doors were live while the graph streamed in; from here a missing screen is a
        // real failure and the title's ordinary ready/loading states apply again.
        if (this.ctx) this.ctx.gameStreaming = false;
      }
    });
    return this._screenRegistrationPromise;
  },

  _warmScreen(id) {
    if (this.screenManager && typeof this.screenManager.prewarm === 'function') {
      this.screenManager.prewarm(id);
    }
    if (this.screenManager && typeof this.screenManager.paintWarm === 'function') {
      this.screenManager.paintWarm(id);
    }
  },

  _bindScreenPrewarmWake(registrationCycle) {
    // ScreenManager publishes the top before onShow commits a direct Pause mode write.
    const wake = () => queueMicrotask(() => this._drainScreenPrewarmQueue(registrationCycle));  // re-offers the lane; the runner wakes
    const offMode = this.bus.on('mode:changed', wake);
    const offScreen = this.bus.on('ui:screenTop', wake);
    this._screenPrewarmWakeOff = () => {
      offMode();
      offScreen();
    };
  },

  _canPrewarmScreens(screenManager) {
    const mode = this.state?.mode;
    if (mode === 'loading') return true;
    // New Game owns its form dwell and embark preparation.
    const top = screenManager.top();
    if (top === 'newGame') return false;
    return mode === 'menu' || this.state?.ui?.docked === true || (mode === 'paused' && !!top);
  },

  // The optional screen mount/layout warm is a lane on the title dwell runner: one operation per
  // runner tick (mount hidden, then, only for screens the static door-path table lists on the
  // title, the forced layout as its own step), measured against the one 4 ms ledger. The
  // `_canPrewarmScreens` gate and the wake events decide when it may run; nothing here yields on
  // its own clock.
  _drainScreenPrewarmQueue(registrationCycle = this._screenRegistrationCycle) {
    if (!this._screenPrewarmQueue?.length || !isScreenRegistrationCycleCurrent(registrationCycle)) return;
    const runner = getTitleDwellRunner();
    if (this._screenPrewarmLaneCycle === registrationCycle) { runner.wake(); return; }
    this._screenPrewarmLaneCycle = registrationCycle;
    const { screenManager } = registrationCycle;
    runner.registerLane(createScreenPrewarmLane({
      peek: () => (isScreenRegistrationCycleCurrent(registrationCycle) ? this._screenPrewarmQueue?.[0] ?? null : null),
      shift: () => { this._screenPrewarmQueue.shift(); },
      mount: (id) => {
        try { screenManager.prewarm(id); }
        catch (e) { dedupError('ui.screen-prewarm', '[ui] screen mount prewarm', e); }
      },
      paint: (id) => {
        try { screenManager.paintWarm(id); }
        catch (e) { dedupError('ui.screen-paintwarm', '[ui] screen layout prewarm', e); }
      },
      canRun: () => isScreenRegistrationCycleCurrent(registrationCycle) && this._canPrewarmScreens(screenManager),
      mode: () => this.state?.mode,
    }));
  },

  // Push a screen that may still be in a deferred registration wave: retry until it registers or
  // give up with a warning. Use for pushes issued from outside the screens themselves (dock,
  // game-over) so an early lifecycle event never becomes a dead press.
  _cancelPendingScreenRetry() {
    const pending = this._pendingScreenRetry;
    this._screenRetryToken = (Number(this._screenRetryToken) || 0) + 1;
    if (!pending) return false;
    pending.cancelled = true;
    if (pending.timerId != null) clearTimeout(pending.timerId);
    pending.timerId = null;
    if (this._pendingScreenRetry === pending) this._pendingScreenRetry = null;
    pending.onSettled?.(false, 'cancelled');
    return true;
  },

  _pushScreenWhenRegistered(id, maxAttempts = 60, options = {}) {
    this._cancelPendingScreenRetry();
    const registrationCycle = this._screenRegistrationCycle;
    const screenManager = this.screenManager;
    const request = {
      id,
      maxAttempts,
      registrationCycle,
      screenManager,
      token: (Number(this._screenRetryToken) || 0) + 1,
      isLive: (owner) => screenPushRequestIsLive(owner, id),
      timerId: null,
      cancelled: false,
      onSettled: options.onSettled,
    };
    this._screenRetryToken = request.token;
    this._pendingScreenRetry = request;
    const finish = (opened) => {
      request.timerId = null;
      if (this._pendingScreenRetry === request) this._pendingScreenRetry = null;
      request.onSettled?.(opened, opened ? 'opened' : 'failed');
    };
    const tryOpen = (attempts) => {
      if (!isCurrentScreenPushRequest(this, request)) {
        request.cancelled = true;
        if (this._pendingScreenRetry === request) this._pendingScreenRetry = null;
        request.onSettled?.(false, 'cancelled');
        return;
      }
      if (this._registeredScreens && this._registeredScreens.has(id)) {
        try {
          if (!(screenManager && typeof screenManager.top === 'function' && screenManager.top() === id)) screenManager.pushScreen(id);
          finish(typeof screenManager.top !== 'function' || screenManager.top() === id);
        } catch (e) { console.error(`[ui] open ${id}`, e); finish(false); }
        return;
      }
      if (id === 'station' && typeof this._ensureStationScreenRegistered === 'function') {
        this._ensureStationScreenRegistered();
      }
      if (attempts > maxAttempts) { finish(false); console.warn(`[ui] ${id} screen never registered`); return; }
      request.timerId = setTimeout(() => {
        request.timerId = null;
        tryOpen(attempts + 1);
      }, 50);
    };
    tryOpen(0);
    return request.token;
  },

  _cancelShipScreenOpenRequest({ cue = true } = {}) {
    const request = this._shipScreenOpenRequest;
    if (!request) return false;
    request.cancelled = true;
    this._shipScreenOpenRequest = null;
    if (cue) this.bus?.emit?.('audio:cue', { id: 'ui_back' });
    return true;
  },

  _bindShipScreenRequestInvalidation() {
    this._shipModeOff?.();
    this._shipModeOff = this.bus?.on?.('mode:changed', ({ mode } = {}) => {
      // Shipworks is a pause-stack screen: pause.onShow publishes mode 'paused' while its sheet is
      // up, and the worker-lane ACK for that write can land after a paused-row request starts. Keep
      // the request alive across both open modes; any other mode still cancels it.
      const allowed = mode === 'flight' || mode === 'paused';
      const live = this.state?.mode === 'flight' || this.state?.mode === 'paused';
      if ((mode && !allowed) || !live) {
        this._cancelShipScreenOpenRequest({ cue: false });
      }
    }) || null;
    this._shipScreenTopOff?.();
    this._shipScreenTopOff = this.bus?.on?.('ui:screenTop', ({ id } = {}) => {
      const request = this._shipScreenOpenRequest;
      if (request && id !== 'ship' && id !== request.initiatingTop) {
        this._cancelShipScreenOpenRequest({ cue: false });
      }
    }) || null;
  },

  _isCurrentShipScreenOpenRequest(request) {
    const currentStack = Array.isArray(this.state?.ui?.screenStack) ? this.state.ui.screenStack : null;
    const sameStack = request?.stackSnapshot == null || (currentStack != null
      && currentStack.length === request.stackSnapshot.length
      && currentStack.every((id, index) => id === request.stackSnapshot[index]));
    const currentTop = this.screenManager?.top?.() ?? null;
    return !!(request
      && this._shipScreenOpenRequest === request
      && !request.cancelled
      && request.registrationCycle === this._screenRegistrationCycle
      && request.screenManager === this.screenManager
      && isScreenRegistrationCycleCurrent(request.registrationCycle)
      && sameStack
      && currentTop === request.initiatingTop
      && (this.state?.mode === 'flight' || this.state?.mode === 'paused'));
  },

  _toggleShipScreenOpenRequest() {
    if (this._shipScreenOpenRequest) {
      this._cancelShipScreenOpenRequest();
      return 'cancelled';
    }
    // Flight's F2 and the pause sheet's My Ship row both open Shipworks; pause publishes
    // mode 'paused' while its screen is the top of the stack.
    const mode = this.state?.mode;
    if ((mode !== 'flight' && mode !== 'paused') || !this.screenManager) return 'ignored';
    if (this._registeredScreens?.has('ship')) {
      try {
        if (this.screenManager.top?.() !== 'ship') this.screenManager.pushScreen('ship');
        if (this.screenManager.top?.() === 'ship') {
          this.bus?.emit?.('audio:cue', { id: 'ui_open' });
          return 'opened';
        }
      } catch (error) {
        console.error('[ui] open ship', error);
      }
      this.bus?.emit?.('toast', { text: 'Shipworks could not open. Press F2 to retry.', kind: 'warn', ttl: 4200 });
      return 'failed';
    }

    const request = {
      registrationCycle: this._screenRegistrationCycle,
      screenManager: this.screenManager,
      initiatingTop: this.screenManager.top?.() ?? null,
      stackSnapshot: Array.isArray(this.state?.ui?.screenStack) ? [...this.state.ui.screenStack] : null,
      cancelled: false,
    };
    this._shipScreenOpenRequest = request;
    this.bus?.emit?.('audio:cue', { id: 'ui_open' });
    this._ensureShipScreenRegistered().then(() => {
      if (!this._isCurrentShipScreenOpenRequest(request)) return;
      if (!this._registeredScreens?.has('ship')) throw new Error('Shipworks module did not register');
      this.screenManager.pushScreen('ship');
      if (this.screenManager.top?.() !== 'ship') throw new Error('Shipworks screen did not open');
      this._shipScreenOpenRequest = null;
    }).catch((error) => {
      if (!this._isCurrentShipScreenOpenRequest(request)) return;
      this._shipScreenOpenRequest = null;
      console.warn('[ui] Shipworks request failed', error);
      this.bus?.emit?.('toast', { text: 'Shipworks could not open. Press F2 to retry.', kind: 'warn', ttl: 4200 });
    });
    return 'requested';
  },

  _ensureShipScreenRegistered() {
    const registrationCycle = this._screenRegistrationCycle;
    if (this._registeredScreens?.has('ship')) return Promise.resolve(true);
    if (!isScreenRegistrationCycleCurrent(registrationCycle)
      || typeof this._registerScreenEntry !== 'function') return Promise.resolve(false);
    const generation = registrationCycle.generation;
    const existing = this._shipScreenRegistration;
    if (existing?.generation === generation) return existing.promise;
    const record = { generation, promise: null };
    const clearFailedRegistration = () => {
      if (this._shipScreenRegistration === record && !this._registeredScreens?.has('ship')) {
        this._shipScreenRegistration = null;
      }
    };
    record.promise = Promise.resolve()
      .then(() => this._registerScreenEntry(SHIP_SCREEN_MODULE))
      .then((value) => {
        if (!isScreenRegistrationCycleCurrent(registrationCycle)) return false;
        if (!this._registeredScreens?.has('ship')) {
          clearFailedRegistration();
          throw new Error('Shipworks module failed to register');
        }
        return value;
      }, (error) => {
        clearFailedRegistration();
        throw error;
      });
    this._shipScreenRegistration = record;
    return record.promise;
  },

  _ensureStationScreenRegistered() {
    const registrationCycle = this._screenRegistrationCycle;
    if (this._registeredScreens && this._registeredScreens.has('station')) return Promise.resolve(true);
    if (!isScreenRegistrationCycleCurrent(registrationCycle)
      || typeof this._registerScreenEntry !== 'function') return Promise.resolve(false);
    const generation = registrationCycle.generation;
    const existing = this._stationScreenRegistration;
    if (existing && existing.generation === generation) return existing.promise;
    const record = { generation, promise: null };
    const clearFailedRegistration = () => {
      if (this._stationScreenRegistration !== record
        || this._screenRegistrationCycle !== registrationCycle
        || !isScreenRegistrationCycleCurrent(registrationCycle)
        || registrationCycle.generation !== generation
        || (this._registeredScreens && this._registeredScreens.has('station'))) return;
      this._stationScreenRegistration = null;
    };
    record.promise = Promise.resolve()
      .then(() => this._registerScreenEntry(STATION_SCREEN_MODULE))
      .then((value) => {
        clearFailedRegistration();
        return value;
      }, (error) => {
        clearFailedRegistration();
        throw error;
      });
    this._stationScreenRegistration = record;
    return record.promise;
  },

  _ensureDrillScreenRegistered() {
    const registrationCycle = this._screenRegistrationCycle;
    if (this._registeredScreens?.has('drill')) return Promise.resolve(true);
    if (!isScreenRegistrationCycleCurrent(registrationCycle)
      || typeof this._registerScreenEntry !== 'function') return Promise.resolve(false);
    const generation = registrationCycle.generation;
    const existing = this._drillScreenRegistration;
    if (existing?.generation === generation) return existing.promise;
    const record = { generation, promise: null };
    const clearFailedRegistration = () => {
      if (this._drillScreenRegistration === record && this._screenRegistrationCycle === registrationCycle
        && isScreenRegistrationCycleCurrent(registrationCycle) && !this._registeredScreens?.has('drill')) {
        this._drillScreenRegistration = null;
      }
    };
    record.promise = Promise.resolve().then(() => this._registerScreenEntry(DRILL_SCREEN_MODULE))
      .then(value => { clearFailedRegistration(); return value; }, error => { clearFailedRegistration(); throw error; });
    this._drillScreenRegistration = record;
    return record.promise;
  },

  isTitleCinematicActive() {
    return this._cinematicActive === true;
  },

  // Controller and touch navigation must still see presses while loading or capped.
  sampleInput(dt) {
    try { this.input?.tick(dt); }
    catch (err) {
      this._inputErrors = (this._inputErrors || 0) + 1;
      if (this._inputErrors <= 10) console.error('[ui] input error:', err);
    }
  },

  // Per-render-frame cheap HUD path (§5.5). The expensive HUD paint/update path only runs when
  // the flight HUD is visible; hidden modal/docked states keep toasts and safety alerts alive.
  frame(dt, state) {
    try {
      // Reads before writes: run the post-layout read batch while layout is still clean, so no
      // placement pass below forces a synchronous layout mid-frame. Avoid-plate rects refresh in
      // hudGeometry's own ResizeObserver callback / post-paint task.
      if (typeof document !== 'undefined') pullAfterLayout(document);
      if (this.worldObject && this.worldObject.tick) this.worldObject.tick(dt);

      const st = state || this.state;
      // Door backstop (FND-STRUCT-DOOR-UI): a run boundary that lands without its bus event
      // reaching this owner still unmounts the wrong door before any presenter ticks.
      if (this._syncUiDoorMounts && this._uiDoor !== uiDoorForState(st)) this._syncUiDoorMounts(st);
      reconcileDockedStationPresentation(this);
      const modalOpen = !!(this.screenManager && this.screenManager.isOpen && this.screenManager.isOpen());
      const externalModalOpen = !!this._fulfillmentBlackoutActive || isConfirmOpen()
        || !!(this.comms && this.comms.isModalOpen && this.comms.isModalOpen());
      // Live (non-pausing) overlays keep the HUD ticking visibly under a light dim instead of the
      // full modal blackout (FRONTEND_DIRECTION §3.5): no ui-modal-open, hud stays live.
      const liveOverlay = !!(this.screenManager && this.screenManager.isLiveOverlay
        && this.screenManager.isLiveOverlay());
      const modalChromeOpen = syncModalChrome(modalOpen, externalModalOpen, liveOverlay);
      if (typeof document !== 'undefined' && document.body && document.body.dataset) {
        const nextMode = String((st && st.mode) || '');
        if (document.body.dataset.gameMode !== nextMode) document.body.dataset.gameMode = nextMode;
      }
      const docked = !!(st && st.ui && st.ui.docked === true);
      if (this.screenManager && typeof this.screenManager.syncHudAccessibility === 'function') {
        this.screenManager.syncHudAccessibility(modalChromeOpen || liveOverlay || docked || !st || st.mode !== 'flight');
      }
      const hudVisible = !!(st && st.mode === 'flight' && !modalChromeOpen && !docked);
      this.hud?.projections?.begin(this.helpers?.worldToScreen, st);
      // The independent target cursor owns the pointer in flight. Screens restore their
      // native pointer; the aim marker stays alive under live overlays (second arg).
      if (this._syncFlightCursor) this._syncFlightCursor(hudVisible && !modalOpen, hudVisible);
      // BLACKBOX RUNS: the low-chrome expedition instrument mounts once the
      // registry can hand over its system (real same-lane, mirrored facade in
      // the worker lane), then repaints at 8 Hz under the shared flight gate.
      // Off-sector or behind chrome it hides on the very frame the gate closes.
      if (!this.derelictExpeditionHud && !this._derelictHudFailed) {
        const bbSystem = this.ctx?.registry?.get?.('derelictExpedition');
        if (bbSystem) {
          try {
            this.derelictExpeditionHud = createDerelictExpeditionHud({
              root: document.getElementById('ui-root'), system: bbSystem, helpers: this.helpers,
            });
          } catch (err) {
            this._derelictHudFailed = true;
            try { console.warn('[ui] BLACKBOX RUNS HUD mount failed:', err); } catch (_) {}
          }
        }
      }
      const derelictVisible = hudVisible && st.world?.currentSectorId === BLACKBOX_RUNS_SITE.sectorId;
      if (!derelictVisible && this._derelictHidden !== true) {
        this.derelictExpeditionHud?.update({ visible: false });
      }
      if (derelictVisible && this._derelictHidden !== false) this._derelictTask?.request();
      this._derelictHidden = !derelictVisible;
      if (this.hud) {
        if (hudVisible) {
          if (!this._hudVisibleLast && this.hud.forceRefresh) {
            this.hud.forceRefresh();
            // Moment 3 (Task B §2.3): the HUD arrives on undock — only when the HUD was hidden by
            // the dock, not by a pause screen or a menu.
            if (this._hudHiddenByDock && typeof this.hud.arrive === 'function') this.hud.arrive();
          }
          this._hudHiddenByDock = false;
        } else {
          this._hudHiddenByDock = docked;
        }
        this.hud.frame(dt, true, hudVisible, this._hudVisibleLast !== false);
        this._hudVisibleLast = hudVisible;
      }
      // Not gated on hudVisible: a paused, docked or finished Swarm run still has one current plate.
      this.swarmRunHud?.update(st);
      if (hudVisible && this.bandHud && typeof this.bandHud.update === 'function') this.bandHud.update();
      if (this.fieldBuild && typeof this.fieldBuild.frame === 'function') this.fieldBuild.frame(dt, { hudVisible });
      if (this.racingHud && typeof this.racingHud.frame === 'function') this.racingHud.frame(st);
      // Dormant presenters don't get a call: each exposes wantsFrame(st) — true while its
      // live condition holds OR its surface is still shown and owed the one hide pass that
      // retires it. Mounts without the API (tests, adapters) still frame as before.
      const presenterWants = (presenter) => typeof presenter?.wantsFrame !== 'function' || presenter.wantsFrame(st);
      if (this.physicsVenueHud && presenterWants(this.physicsVenueHud)) this.physicsVenueHud.frame(st);
      if (this.spectrumOverlay && presenterWants(this.spectrumOverlay)) this.spectrumOverlay.frame(st);
      if (this.physicalJobsPrompt && presenterWants(this.physicalJobsPrompt)) this.physicalJobsPrompt.frame();
      this.blackFlagPrompt?.frame();
      this.logbookRecap?.frame();
      this.proExperiences?.frame(dt, st, hudVisible);
      // Authored capital warnings draw over the flight picture and hold still while the sim is
      // frozen; the mount clears its canvas outside flight so menus never inherit a stale warning.
      if (this.capitalBossOverlay && typeof this.capitalBossOverlay.draw === 'function'
          && presenterWants(this.capitalBossOverlay)) {
        this.capitalBossOverlay.draw(st);
      }
      // TOWJAW's attack warnings project the fight's real danger geometry. Same-lane sims hand the
      // runtime over directly; in the worker lane the bounded towjawView mirror drives a read-only
      // adapter while the sim-side default presentation keeps owning audio/FX cues.
      const towjawReal = getActiveTowjawRuntime(st);
      const towjawRuntime = towjawReal || (st?.towjawView
        ? (this._towjawMirrorRuntime ??= { getView: () => this.state?.towjawView || null })
        : null);
      if (towjawRuntime !== this._towjawRuntime) {
        this.towjawOverlay?.destroy();
        this._towjawRuntime = towjawRuntime;
        this.towjawOverlay = towjawRuntime ? mountTowjawPresentation({
          root: document.getElementById('ui-root'),
          state: st, bus: this.bus, helpers: this.helpers, runtime: towjawRuntime,
        }) : null;
        if (this.towjawOverlay && towjawReal) towjawReal.setPresentation(this.towjawOverlay);
      }
      if (this.towjawOverlay && presenterWants(this.towjawOverlay)) this.towjawOverlay.draw();
      // An empty deck's tick() is a no-op; only fan it out while entries can expire or lay out.
      if (this.promptDeck && typeof this.promptDeck.tick === 'function'
          && (typeof this.promptDeck.size !== 'number' || this.promptDeck.size > 0)) this.promptDeck.tick();
      if (this.toasts && this.toasts.tick) this.toasts.tick();
      if (this.discoveryPlate && this.discoveryPlate.tick) this.discoveryPlate.tick();
      // The feed is flight-only. The speaker strip also handles settlement at the dock.
      if (hudVisible) this.comms?.tick();
      else this.comms?.tickLines();
      // Coalesce this paint's receipt, prompt, alert and caption mutations after their owners tick.
      if (hudVisible) (this.hud?.flushReceiptLaneAfterLayout || this.hud?.flushReceiptLane)?.();
    } catch (err) {
      this._fe = (this._fe || 0) + 1;
      if (this._fe <= 10) console.error('[ui] frame error:', err);
    } finally {
      this.hud?.projections?.end();
    }
  },

  destroy() {
    this.proExperiences?.destroy();
    this.proExperiences = null;
    this.blackFlagPrompt?.dispose();
    this.blackFlagPrompt = null;
    this.logbookRecap?.dispose();
    this.logbookRecap = null;
    this._cancelShipScreenOpenRequest({ cue: false });
    this._shipModeOff?.();
    this._shipModeOff = null;
    this._shipScreenTopOff?.();
    this._shipScreenTopOff = null;
    this._screenPrewarmWakeOff?.();
    this._screenPrewarmWakeOff = null;
    invalidateDockedStationPresentation(this);
    this._cancelPendingScreenRetry();
    if (this._destroyFlightCursor) this._destroyFlightCursor();
    this.windowTitle?.stop();
    this.windowTitle = null;
    if (typeof this._doorSyncOffs === 'function') { try { this._doorSyncOffs(); } catch (_) {} }
    this._doorSyncOffs = null;
    this._syncUiDoorMounts = null;
    // FIRST-PICTURE-1: the splash is gone, so re-init/destroy only needs
    // the title-flow stamp below — no capture listeners or timers remain.
    this._titleFlowDisposed = true;
    invalidateScreenRegistrationCycle(this);
    this._screenRegistrationCycle = null;
    this._screenRegistrationSettledGeneration = null;
    this._stationScreenRegistration = null;
    this._drillScreenRegistration = null;
    this._shipScreenRegistration = null;
    this._registerScreenEntry = null;
    if (this.input && typeof this.input.dispose === 'function') this.input.dispose();
    this.input = null;
    if (this.worldObject && typeof this.worldObject.destroy === 'function') this.worldObject.destroy();
    this.worldObject = null;
    this.toasts?.destroy?.();
    this.toasts = null;
    this.stage?.destroy?.();
    this.stage = null;
    this.swarmRunHud?.destroy();
    this.swarmRunHud = null;
    if (this.hud && typeof this.hud.destroy === 'function') this.hud.destroy();
    this.hud = null;
    if (this.markerCanvas && typeof this.markerCanvas.destroy === 'function') this.markerCanvas.destroy();
    this.markerCanvas = null;
    if (this.ctx) delete this.ctx.markerCanvas;
    if (this.bandHud && typeof this.bandHud.destroy === 'function') this.bandHud.destroy();
    this.bandHud = null;
    if (this.fieldBuild && typeof this.fieldBuild.destroy === 'function') this.fieldBuild.destroy();
    this.fieldBuild = null;
    if (typeof this._fieldBuildBusOff === 'function') { try { this._fieldBuildBusOff(); } catch (_) {} }
    this._fieldBuildBusOff = null;
    if (this.promptDeck && typeof this.promptDeck.destroy === 'function') this.promptDeck.destroy();
    this.promptDeck = null;
    if (this.aftermathChoicePrompt && typeof this.aftermathChoicePrompt.destroy === 'function') {
      this.aftermathChoicePrompt.destroy();
    }
    this.aftermathChoicePrompt = null;
    if (this.longBerthPrompt && typeof this.longBerthPrompt.destroy === 'function') {
      this.longBerthPrompt.destroy();
    }
    this.longBerthPrompt = null;
    if (this.crewPrompt && typeof this.crewPrompt.destroy === 'function') {
      this.crewPrompt.destroy();
    }
    this.crewPrompt = null;
    if (this.wingmanRadial && typeof this.wingmanRadial.destroy === 'function') this.wingmanRadial.destroy();
    this.wingmanRadial = null;
    destroyCommsOwner(this);
    destroyMarketNewsOwner(this);
    if (this.nemesisComms && typeof this.nemesisComms.dispose === 'function') this.nemesisComms.dispose();
    this.nemesisComms = null;
    if (this.capitalBossOverlay && typeof this.capitalBossOverlay.destroy === 'function') this.capitalBossOverlay.destroy();
    this.capitalBossOverlay = null;
    if (this.towjawOverlay && typeof this.towjawOverlay.destroy === 'function') this.towjawOverlay.destroy();
    this.towjawOverlay = null;
    this._towjawRuntime = null;
    this._towjawMirrorRuntime = null;
    this.derelictExpeditionHud?.dispose();
    this.derelictExpeditionHud = null;
    if (typeof this._fulfillmentBlackoutTeardown === 'function') this._fulfillmentBlackoutTeardown();
    this._fulfillmentBlackoutTeardown = null;
    if (typeof this._cinematicTeardown === 'function') this._cinematicTeardown();
    this._cinematicTeardown = null;
    if (this.entityLinks && typeof this.entityLinks.destroy === 'function') this.entityLinks.destroy();
    this.entityLinks = null;
    if (this.whyReveal && typeof this.whyReveal.destroy === 'function') this.whyReveal.destroy();
    this.whyReveal = null;
    if (this.watchlistHud && typeof this.watchlistHud.destroy === 'function') this.watchlistHud.destroy();
    this.watchlistHud = null;
    if (this.globalFind && typeof this.globalFind.destroy === 'function') this.globalFind.destroy();
    this.globalFind = null;
    if (this.screenManager && typeof this.screenManager.destroy === 'function') this.screenManager.destroy();
    this.screenManager = null;
    this.manager = null;
    if (typeof this._confirmBusOff === 'function') { try { this._confirmBusOff(); } catch (_) {} }
    this._confirmBusOff = null;
    this._cinematicActive = false;
    this._pendingMainMenu = false;
    this.disposeHudOverlays();
  },
  disposeHudOverlays() {
    if (this.racingHud && typeof this.racingHud.dispose === 'function') { try { this.racingHud.dispose(); } catch (_) {} }
    this.racingHud = null;
    this.physicsVenueHud?.dispose?.();
    this.physicsVenueHud = null;
    this.spectrumOverlay?.dispose?.();
    this.spectrumOverlay = null;
    this.agentFeedback?.dispose?.();
    this.agentFeedback = null;
  },
};

export function cycleTargetComponent(state, dir, bus) {
  const targetId = state.player && state.player.targetId;
  const target = targetId != null && state.entities && state.entities.get ? state.entities.get(targetId) : null;
  if (!target || target.alive === false) {
    setComponentSelection(state, null, null);
    if (bus) bus.emit('toast', { text: 'No target for component select', kind: 'info', ttl: 2 });
    return;
  }
  const components = listSelectableComponents(state, target);
  if (!components.length) {
    setComponentSelection(state, null, null);
    if (bus) bus.emit('toast', { text: targetLabel(target) + ': no targetable components', kind: 'info', ttl: 2 });
    return;
  }
  const prior = state.ui && state.ui.componentSelection;
  const currentId = prior && prior.targetId === target.id ? prior.componentId : null;
  const next = nextComponentSelection(components, currentId, dir);
  setComponentSelection(state, target, next);
  const label = (components.find((c) => c.componentId === (next && next.componentId)) || {}).label || next.componentId;
  if (bus) bus.emit('toast', { text: 'Component: ' + label, kind: 'info', ttl: 2 });
}

function setComponentSelection(state, target, next) {
  laneSetComponentSelection(state, target, next);
}

function targetLabel(e) {
  if (!e) return 'Contact';
  // Same presenter as the roster/panel: an unscanned wreck-like keeps its broadcast callsign but
  // reads 'Derelict' here too — never its scan label or private name. isWreckLike also catches
  // fx/prop wreck-likes, not only type:'wreck'.
  if (isWreckLike(e)) return targetDisplayName(e);
  if (e.type === 'station') {
    if (e.data && e.data.isGate) return e.data.name || 'Jump Gate';
    // A raw stationId is an internal key, not a name — never print it.
    return (e.data && (e.data.name || e.data.stationName)) || 'Station';
  }
  if (e.type === 'asteroid') return 'Asteroid';
  if (e.type === 'wreck') return 'Wreck';
  if (e.type === 'ship') return (e.data && e.data.name) || 'Ship';
  if (e.type === 'drone') {
    return (e.data && e.data.kind === 'excavation_robot')
      ? (e.data.callsign || e.data.name || 'Robot') : 'Drone';
  }
  return e.type || 'Contact';
}

// J07: the bracket recipe is shared with comms.js / sectorLawPresenter.js / onboarding.js.
// See src/ui/hudBrackets.js for why it is a string and not a class.

function syncModalChrome(screenOpen, externalModalOpen = false, liveOverlay = false) {
  // liveOverlay: screens are open but non-pausing over a running sim — no modal chrome, the body
  // class is `ui-live-screen` (owned by screenManager); only the shared backdrop still shows.
  const modalOpen = !!((screenOpen && !liveOverlay) || externalModalOpen);
  if (_lastModalOpen !== modalOpen || document.body.classList.contains('ui-modal-open') !== modalOpen) {
    document.body.classList.toggle('ui-modal-open', modalOpen);
    _lastModalOpen = modalOpen;
  }

  if (!_modalBackdropEl || !_modalBackdropEl.isConnected) _modalBackdropEl = document.getElementById('modal-backdrop');
  const backdrop = _modalBackdropEl;
  if (backdrop) {
    // Only screen-manager modals use the shared backdrop for interaction. Confirm/endgame mount
    // their own higher-z overlays; a stale body class must not leave an invisible click shield.
    const pointerEvents = screenOpen ? 'auto' : 'none';
    if (_lastBackdropPointerEvents !== pointerEvents || backdrop.style.pointerEvents !== pointerEvents) {
      backdrop.style.pointerEvents = pointerEvents;
      _lastBackdropPointerEvents = pointerEvents;
    }
  }
  return modalOpen;
}

let _lastModalOpen = null;
let _lastBackdropPointerEvents = null;
let _modalBackdropEl = null;
