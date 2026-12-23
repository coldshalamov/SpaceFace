import { createPauseFrame } from '../views/menuFrames.js';
// The frozen world, the pilot's choices and the current flight brief. The screen
// manager owns aggregate pause/resume and the time-effects request.
import { injectDeckplate } from '../deckplate/index.js';
import { playMechanical, stopMechanical } from '../deckplate/transition.js';
import { confirm, isConfirmOpen } from '../confirm.js';
import { installCarriedConfirmFence } from '../../core/inputCapture.js';
import { BINDINGS } from '../bindings.js';
import { openGalaxyMap } from '../mapAuthority.js';
import { coreText } from '../localizedCoreCopy.js';
import { canQuit, requestQuit } from '../quitGame.js';
import { laneSetMode } from '../../core/simLaneSharedCommands.js';
import { SF_DEV, devSurfacesOpen } from '../../core/devMode.js';
import { CREDITS } from '../../data/credits.js';
import { STATION_BY_ID } from '../../data/sectors.js';
import { leftoverVersionLabel, leftoverVersionDisplay, paintLeftoverVersion } from './mainMenu.js';
import { el, words, settle, cue, bindFocusLadder, stack, row } from '../kit/index.js';
import { createJournalStrip } from '../kit/journalStrip.js';
import { objectiveLines, pauseMapAction } from '../kit/objectiveLines.js';
import { postTaskAtBackgroundPriorityBounded } from '../../core/backgroundPost.js';
import { isPhoneLayout } from '../phoneLayout.js';
import { injectPauseLayouts } from '../orrery/pauseLayouts.js';
import { requestCodexTab } from '../codexRequests.js';
import { writtenEndingArchive } from '../../story/endings/index.js';
import { latestPlayerImpactFromTrace, pauseImpactCause } from '../../combat/presentationImpact.js';
import { createHeldRanksStrip, heldRanksLine, paintHeldRanksStrip } from '../pilotCards.js';
import { isTextEntryTarget } from '../../input/textEntry.js';
import { runToastAction } from '../toastAction.js';
import { swarmResumeFor } from '../../systems/survivalRecords.js';
import { focusFirstControl, trapOverlayTab } from '../overlayFocusTrap.js';
import { injectFrontDoorLayouts } from '../orrery/frontDoorLayouts.js';
import {
  PHOTO_EXPOSURE_DEFAULT,
  PHOTO_EXPOSURE_MAX,
  PHOTO_EXPOSURE_MIN,
  applyPhotoPresentation,
  createPhotoModeState,
  cyclePhotoFilterLook,
  restorePhotoPresentation,
  isPhotoModeActive,
} from '../../render/camera.js';

export const ACHIEVEMENTS_LABEL = 'Achievements';
export const ENDING_ARCHIVE_LABEL = 'Ending Archive';
export const PHOTO_LABEL = 'Photo';
export const PHOTO_CAPTURE_LABEL = 'Capture';
export const PHOTO_STORE_KIND = 'store';
/** Live store-page stills land here so PQ-159.03 captures are used for the store page. */
export const STORE_PAGE_REL = 'assets/store/page';
/** Canonical screenshot the store page consumes (PQ-033.03 uploads this slot). */
export const STORE_PAGE_SCREENSHOT = 'spaceface-store-headed.png';

export function storePagePath(filename) {
  return `${STORE_PAGE_REL}/${filename || STORE_PAGE_SCREENSHOT}`;
}

export function storePageScreenshotPath() {
  return storePagePath(STORE_PAGE_SCREENSHOT);
}

/** Remember a capture on the live game state so Capture always owns the store-page slot. */
export function bindStorePageStill(state, rel, dataUrl) {
  if (!state || !rel || !dataUrl) return false;
  if (!state.render) state.render = {};
  const slot = state.render.storePage || (state.render.storePage = {});
  slot[rel] = dataUrl;
  if (rel === storePageScreenshotPath() || String(rel).endsWith(STORE_PAGE_SCREENSHOT)) {
    slot.screenshot = dataUrl;
    slot.path = storePageScreenshotPath();
    slot.usedFor = 'store-page';
  }
  return true;
}

function resolveStorePageWriter(host) {
  const explicit = host && typeof host.writeStorePage === 'function' ? host.writeStorePage : null;
  const state = host && host.state;
  if (!explicit && !state) return null;
  return (rel, dataUrl) => {
    if (explicit) explicit(rel, dataUrl);
    bindStorePageStill(state, rel, dataUrl);
  };
}

/** Bind a photo-mode PNG onto the store page screenshot slot (and keep a dated archive). */
export function publishStoreStill(capture, writer) {
  if (!capture || capture.ok === false || !capture.dataUrl || typeof writer !== 'function') {
    return { ok: false, reason: 'no-store-writer' };
  }
  const archiveName = capture.filename || photoCaptureFilename();
  const archiveRel = storePagePath(archiveName);
  const canonicalRel = storePageScreenshotPath();
  writer(archiveRel, capture.dataUrl);
  if (archiveRel !== canonicalRel) writer(canonicalRel, capture.dataUrl);
  return {
    ok: true,
    path: canonicalRel,
    archive: archiveRel,
    filename: STORE_PAGE_SCREENSHOT,
    usedFor: 'store-page',
    slot: 'screenshot',
  };
}
export { isPhotoModeActive, PHOTO_EXPOSURE_DEFAULT };

/** Find the screen manager regardless of where uiRoot exposed it. Screens navigate
 *  by asking the manager to push/pop/replace; if it is not reachable we degrade to
 *  emitting ui:* navigation events that uiRoot can also honour. */
function getManager(ctx) {
  if (ctx && ctx.screenManager) return ctx.screenManager;
  if (ctx && ctx.screens && ctx.screens.pushScreen) return ctx.screens;
  const ui = ctx && ctx.registry && ctx.registry.get && ctx.registry.get('ui');
  if (ui && ui.screenManager) return ui.screenManager;
  if (ui && ui.manager) return ui.manager;
  return null;
}

// Prebuild the run menu between rounds to keep the first Escape free of DOM construction.
let pauseRunWarmBus = null;
let pauseRunWarmQueued = false;
function schedulePauseRunReseat(ctx) {
  if (pauseRunWarmQueued) return;
  pauseRunWarmQueued = true;
  postTaskAtBackgroundPriorityBounded(() => {
    pauseRunWarmQueued = false;
    const root = pauseRootEl;
    if (!root || root.isConnected === false || !ctx || !ctx.state) return;
    const mgr = getManager(ctx);
    // Open (or covered by its own sub-screen): onShow owns any re-seat.
    if (mgr && typeof mgr.top === 'function' && mgr.top() === 'pause') return;
    if (mgr && typeof mgr.isOpen === 'function' && mgr.isOpen()) return;
    if (pauseScreen._retireAtMount === pauseSurvivalRunActive(ctx.state)) return;
    pauseScreen.mount(root, ctx);
  }, 250);
}
function bindPauseRunWarm(ctx) {
  const bus = ctx && ctx.bus;
  if (!bus || typeof bus.on !== 'function' || pauseRunWarmBus === bus) return;
  pauseRunWarmBus = bus;
  bus.on('run:waveStarted', () => schedulePauseRunReseat(ctx));
}

function nav(ctx, method, arg) {
  const mgr = getManager(ctx);
  if (mgr && typeof mgr[method] === 'function') { mgr[method](arg); return; }
  // Fallback: let uiRoot handle navigation via events.
  ctx.bus.emit('ui:' + method, { id: arg });
}

// The same rule ui/input.js's private matchesBinding applies: the chart row next to this screen
// advertises M/N, so the sheet answers exactly the keys it names (key, printed label or code).
function mapKeyMatches(ev, binding) {
  if (!binding) return false;
  const shiftMatches = binding.shift == null || !!ev.shiftKey === !!binding.shift;
  return shiftMatches && (ev.key === binding.key || ev.key === binding.label || ev.code === binding.code);
}

/** Open the pause map review CTA through mapAuthority (never pushScreen localmap|starmap). */
function openPauseMapReview(ctx, mapAction) {
  if (!mapAction) return false;
  return openGalaxyMap(ctx, {
    focus: mapAction.focus,
    sectorId: mapAction.sectorId,
    stationId: mapAction.stationId,
    pos: mapAction.pos,
    missionId: mapAction.missionId,
    label: mapAction.label,
    source: (mapAction.source) || 'pause',
  });
}

function slotLabel(id) {
  if (!id) return '';
  if (id === 'quick') return 'the quick slot';
  if (id === 'autosave' || id === 'auto') return 'autosave';
  return 'slot ' + id;
}

function fmtSavedAt(value) {
  if (!value) return '';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '';
  // a reading, not a machine timestamp: "just now", "12 min ago", "3 h ago", else "Sep 15"
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins >= 0 && mins < 1) return 'just now';
  if (mins >= 1 && mins < 60) return mins + ' min ago';
  if (mins >= 60 && mins < 24 * 60) return Math.round(mins / 60) + ' h ago';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// What the autosave setting really does, in the pause brief's voice. The old line was a fixed list
// of triggers that ignored the Autosave row: a player on 120 s was told something else, and a
// player on Off was never warned that quitting loses the run. Off stops only the timer
// (saveSystem.update): docking, undocking, finishing a job and paying or spending 5,000 cr or more
// still save, and the Off line says exactly that rather than claiming nothing saves. Missing or
// corrupt settings read as the shipped default of 300 s (the save loader normalizes them to it).
const SHIPPED_AUTOSAVE_INTERVAL_S = 300;

function autosaveIntervalOf(state) {
  const gameplay = state && state.settings && state.settings.gameplay;
  const value = gameplay ? Number(gameplay.autosaveIntervalS) : NaN;
  return Number.isFinite(value) && value >= 0 ? value : SHIPPED_AUTOSAVE_INTERVAL_S;
}

export function saveLine(state) {
  // No F5 in a run: the save system refuses it. What a Swarm run does keep is its last break, so say
  // which round a closed window comes back to, and only once that break is really written.
  const run = state && state.run;
  if (run && run.phase !== 'inactive' && (run.kind === 'survival' || run.kind === 'lab')) {
    const kept = run.kind === 'survival' ? swarmResumeFor() : null;
    return kept && kept.seed === run.seed
      ? `Close the game and this run waits at Round ${kept.wave}. End run finishes it.`
      : 'Nothing is kept until you clear this round.';
  }
  const slot = state && state.save && state.save.currentSlot;
  const savedAt = state && state.meta && state.meta.lastSavedAt;
  const savedWhen = fmtSavedAt(savedAt);
  if (savedWhen) {
    return 'Saved ' + savedWhen + (slot ? ' to ' + slotLabel(slot) : '') + '.';
  }
  const everyS = autosaveIntervalOf(state);
  const saveControls = isPhoneLayout() ? 'Save' : 'Save or F5';
  const autosaveSentence = everyS > 0
    ? 'Use ' + saveControls + ' before quitting. Autosave runs about every ' + Math.round(everyS) + ' s and when you dock, jump or finish a contract.'
    : 'Timed autosave is off. It still saves when you dock, jump or finish a contract — use ' + saveControls + ' before quitting.';
  if (slot) {
    return 'Loaded ' + slotLabel(slot) + '. Nothing saved this session. ' + autosaveSentence;
  }
  return 'Unsaved run. ' + autosaveSentence;
}

// The combat trace (damage.routed / physics.impulse / collision.consequence) and the hull's
// scar list are the receipts that already record what hit the player. A gun's impulse row is
// written after its damage row and must stay a gun — only a later receipt may replace it.
const PAUSE_HIT_LINES = Object.freeze({
  gun: 'A shot hit you.',
  shove: 'You got shoved.',
  slam: 'You got slammed.',
  rock: 'A rock hit you.',
});

function causeFromScar(scar) {
  if (!scar || typeof scar !== 'object') return '';
  if (scar.cause === 'weapon') return 'gun';
  if (scar.cause === 'slam') return scar.surface === 'terrain' ? 'rock' : 'slam';
  return pauseImpactCause(scar.cause);
}

function newestTraceHit(state) {
  const trace = state && state.combat && state.combat.trace;
  const playerId = state && state.playerId;
  if (!trace || playerId == null) return null;
  const projected = trace.latestPlayerImpact;
  if (trace.playerId === playerId && projected && typeof projected === 'object') {
    const cause = pauseImpactCause(projected.cause);
    if (cause && Number.isFinite(projected.tick)) {
      return { tick: projected.tick, cause };
    }
  }
  // Compatibility path for in-process state, diagnostics, and malformed or
  // stale projected receipts. The authoritative full trace remains readable.
  return latestPlayerImpactFromTrace(trace, playerId);
}

function hullScarLists(state) {
  const lists = [];
  const playerId = state && state.playerId;
  const ent = playerId != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(playerId)
    : null;
  const entScars = ent && ent.data && ent.data.livingHull && ent.data.livingHull.scars;
  if (Array.isArray(entScars)) lists.push(entScars);
  const player = state && state.player;
  const index = player && Number.isInteger(player.activeShipIndex) ? player.activeShipIndex : 0;
  const owned = player && Array.isArray(player.ownedShips) ? player.ownedShips[index] : null;
  const ownedScars = owned && owned.livingHull && owned.livingHull.scars;
  if (Array.isArray(ownedScars) && ownedScars !== entScars) lists.push(ownedScars);
  return lists;
}

function newestScarHit(state) {
  let best = null;
  for (const list of hullScarLists(state)) {
    for (let i = list.length - 1; i >= 0; i--) {
      const cause = causeFromScar(list[i]);
      if (!cause) continue;
      const tick = Number.isFinite(list[i].tick) ? list[i].tick : 0;
      if (!best || tick > best.tick) best = { tick, cause };
      break;
    }
  }
  return best;
}

/** One plain line for the newest thing that hit the player, or '' when nothing has. */
export function pauseLastImpactLine(state) {
  const traced = newestTraceHit(state);
  const scarred = newestScarHit(state);
  const hit = scarred && (!traced || scarred.tick > traced.tick) ? scarred : traced;
  return hit ? (PAUSE_HIT_LINES[hit.cause] || '') : '';
}

export function pauseStatusLines(state) {
  return { hit: pauseLastImpactLine(state), ...objectiveLines(state), save: saveLine(state) };
}

// fh2-wayfinding-pause-resume-destination-word: the resume verb names where popping this sheet
// lands. `ui.docked` alone decides it — uiRoot commits it on dock (commitDockedUiState) and
// clears it on the committed undock, and screenManager reads the same field alone to stay
// paused over the station under this sheet — so this screen reads it and never writes a copy.
// A load in flight, or the fulfillment transit uiRoot's boarding fence flags on
// ui.fulfillmentBlackoutActive, is already in progress: the verb names that pending action
// and refuses instead of promising a return that is not yet available.
export function pauseResumeDestination(state, uiOwner) {
  if (state && state.mode === 'loading') return { id: 'loading', label: 'Loading…', disabled: true };
  const ui = state && state.ui;
  if (uiOwner?._departingBerth != null || ui?.fulfillmentBlackoutActive === true) return { id: 'departing', label: 'Departing…', disabled: true };
  if (ui && ui.docked === true) return { id: 'station', label: 'Return to station', disabled: false };
  return { id: 'flight', label: 'Resume flight', disabled: false };
}

// SHIFT-52: the subtitle under the pause title names the berth while docked. The docked fact is
// the same one above — ui.docked (commitDockedUiState) plus ui.dockedStationId naming where.
// The name comes from the live station entity (runtime-registered berths) or the authored sector
// table (STATION_BY_ID, the same table the station shell resolves), never from the id alone:
// an id with no known name carries no line rather than an invented one. Airborne, no line —
// what was there before (nothing under the title) stays.
function dockedStationName(state, stationId) {
  const byStationId = state && state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && typeof byStationId.get === 'function' ? byStationId.get(stationId) : null;
  const list = (state && state.entityIndex && state.entityIndex.stations) || (state && state.entityList) || [];
  const scanned = Array.isArray(list)
    ? list.find((e) => e && e.alive !== false && e.type === 'station' && e.data && e.data.stationId === stationId)
    : null;
  for (const entity of [indexed, scanned]) {
    const data = (entity && entity.data) || {};
    const name = String(data.displayName || data.name || data.callsign || (entity && entity.name) || '').trim();
    if (name) return name;
  }
  const authored = STATION_BY_ID.get(stationId);
  return authored && authored.name ? String(authored.name).trim() : '';
}

export function pauseBerthLine(state) {
  const ui = state && state.ui;
  if (!ui || ui.docked !== true) return '';
  const stationId = ui.dockedStationId;
  if (typeof stationId !== 'string' || !stationId) return '';
  const name = dockedStationName(state, stationId);
  return name ? 'Docked at ' + name : '';
}

/** Repaint the resume verb (and the foot's Esc caption) for the destination the live docked
 *  state names now. The sheet stays mounted across opens, so mount alone would keep naming
 *  the flight the player left an hour ago; onShow/refresh repaint it in place — no remount,
 *  no polling, no second copy of the docked fact. */
function paintPauseResumeVerb(ctx) {
  const dest = pauseResumeDestination(ctx?.state, ctx?.registry?.get?.('ui'));
  const btn = els && els.bResume;
  if (btn) {
    if (btn.textContent !== dest.label) btn.textContent = dest.label;
    if (dest.disabled) {
      if (btn.getAttribute('aria-disabled') !== 'true') btn.setAttribute('aria-disabled', 'true');
    } else if (btn.getAttribute('aria-disabled') === 'true' && typeof btn.removeAttribute === 'function') {
      btn.removeAttribute('aria-disabled');
    }
  }
  if (els && els.escResumeVerb && els.escResumeVerb.textContent !== dest.label) els.escResumeVerb.textContent = dest.label;
  return dest;
}

/** Repaint the berth subtitle for the live docked state (same mounted-sheet rule as the resume
 *  verb: mount alone would keep naming the berth — or the flight — the player left). */
function paintPauseBerthLine(ctx) {
  const node = els && els.berthLine;
  if (!node) return '';
  const line = pauseBerthLine(ctx && ctx.state);
  if (node.textContent !== line) node.textContent = line;
  node.hidden = !line;
  return line;
}

// The exit gate carries facts, not coaching: one consequence sentence, the save fact, and the
// loss line separate (`confirm`'s note). Objective and next-step guidance stay on the flight
// brief behind the dialog — reading them here taught the player nothing they couldn't already see.
function pauseSurvivalRunActive(state) {
  const run = state?.run;
  return run?.kind === 'survival' && !['inactive', 'ended', 'victory'].includes(run.phase);
}

export function pauseRetireToken(state) {
  const run = state?.run;
  if (!pauseSurvivalRunActive(state)) return null;
  const token = run.retireToken;
  return Number.isSafeInteger(token) && token > 0 ? token : null;
}

export function pauseExitSaveFact(state) {
  const run = state && state.run;
  if (run && run.phase !== 'inactive' && (run.kind === 'survival' || run.kind === 'lab')) {
    return 'Arena runs are never saved.';
  }
  const slot = state && state.save && state.save.currentSlot;
  const savedWhen = fmtSavedAt(state && state.meta && state.meta.lastSavedAt);
  if (savedWhen) {
    return 'Saved ' + savedWhen + (slot ? ' to ' + slotLabel(slot) : '') + '.';
  }
  if (slot) return 'Loaded ' + slotLabel(slot) + '. Nothing saved this session.';
  return 'Nothing saved this session.';
}

export function pauseExitConfirmNote(state) {
  const run = state && state.run;
  if (run && run.phase !== 'inactive' && (run.kind === 'survival' || run.kind === 'lab')) {
    return 'Leaving ends the run; your campaign save is untouched.';
  }
  const savedWhen = fmtSavedAt(state && state.meta && state.meta.lastSavedAt);
  return savedWhen ? 'Progress since then will be lost.' : 'All progress this session will be lost.';
}

export function pauseExitConfirmBody(state, target = 'menu') {
  const opening = target === 'load'
    ? 'Opening Load lets you review saves; choosing a slot replaces this session.'
    : 'Returning to the main menu ends this session.';
  return opening + '\n' + pauseExitSaveFact(state);
}

// PRO-19 — the pause footer names the running session's seed beside the build mark so a bug
// report can quote it. The session seed only: state.meta.seed, never rng internals
// (state.rng continuation state / draws stay out of the DOM).
export function pauseRunSeedOf(state) {
  const raw = state && state.meta ? Number(state.meta.seed) : NaN;
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return (raw >>> 0) || 0;
}

export function pauseRunSeedLine(state) {
  const seed = pauseRunSeedOf(state);
  return seed ? 'Run ' + seed : '';
}

/** Write the seed line onto its footer span. Sync: the seed is known at mount. */
export function paintPauseRunSeed(target, state) {
  if (!target) return '';
  const line = pauseRunSeedLine(state);
  const text = line ? ' · ' + line : '';
  if (target.textContent !== text) target.textContent = text;
  return text;
}

function syncPauseRunSeed(ctx) {
  if (!els || !els.seedText) return;
  paintPauseRunSeed(els.seedText, ctx && ctx.state);
}

// ---- Tab order: Resume, the verbs top to bottom, then the flight-brief pin; wraps both ways ----
const pauseVerbButtons = (root) => Array.from(root.querySelectorAll('button'))
  .filter((b) => b.getAttribute('data-action') != null && !b.hidden);
/** The sheet's Tab stops in the order the player sees them (not document order: the phone column puts the brief first). */
export function pauseTabStops(root) {
  const pins = Array.from(root.querySelectorAll('[role="link"]')).filter((n) => !n.hidden);
  return [...pauseVerbButtons(root), ...pins];
}
/** The kit's one Tab ladder for the pause sheet (bound in mount, dropped on remount). */
let pauseTabLadder = null;

/* ---------- photo mode (Task B §1.7, sheet moment 12, PQ-159.03) ---------- */
// Photo is a sub-state of this screen: the pause root goes invisible under body.k-photo
// (styles/kit.css hides #hud/#toasts/#alerts there) while the stack and the sim pause are
// unchanged. Restored 2026-12-11 (fh2-converge-photo-mode-way-in): the Photo verb is an
// ordinary kit word in the column below, so the pad reaches it like every other verb, and
// its bar takes focus through the overlay trap. P only works while this screen is top and
// the sim is paused; Esc or P leaves back to the pause bar.

/** The photo-mode hint fades after this long (Task B §1.7: two seconds). */
const PHOTO_HINT_MS = 2000;
// The Capture button's acknowledgement label reverts after this long (the result is a saved
// file the page cannot show — photo mode hides the receipt rails, kit.css body.k-photo).
const PHOTO_ACK_MS = 1400;
let photoCaptureAckTimer = 0;
let photo = null;
let photoOpener = null;
// The pause route owns P (BINDINGS.photo) — the handler lives while this screen is top.
let pausePhotoKeyHandler = null;

function photoHintText() {
  // Esc is the modal-close key uiInput owns; inside photo it returns to this screen.
  if (isPhoneLayout()) return 'Capture saves the photo · Close returns to Pause';
  return 'Esc or P to return · WASD pan · wheel zoom · Capture saves the photo';
}

/** True when the keydown is the photo binding's key (the one binding the pause route owns). */
function isPhotoBindingKey(ev) {
  const binding = BINDINGS.photo;
  if (!binding) return false;
  return ev.key === binding.key || ev.key === binding.label || ev.code === binding.code;
}

export function photoCaptureFilename(kind = PHOTO_STORE_KIND, now = new Date()) {
  const stamp = now && typeof now.toISOString === 'function'
    ? now.toISOString().replace(/[:.]/g, '-').slice(0, 19)
    : 'shot';
  return 'spaceface-' + (kind || PHOTO_STORE_KIND) + '-' + stamp + '.png';
}

export function photoModeFlags(overrides = {}) {
  return {
    active: true,
    hideHud: true,
    freeCamera: overrides.freeCamera !== false,
    // A photo starts with the first Look (chrome) applied; only an explicit off starts clean.
    filters: overrides.filters === false || overrides.filterLook === 'off' ? false : true,
    filterLook: typeof overrides.filterLook === 'string' ? overrides.filterLook : undefined,
    exposure: Number.isFinite(overrides.exposure) ? overrides.exposure : PHOTO_EXPOSURE_DEFAULT,
    kind: overrides.kind || PHOTO_STORE_KIND,
  };
}

export function enterPhotoMode(state, overrides = {}) {
  const flags = photoModeFlags(overrides);
  const photoState = createPhotoModeState(state, flags);
  applyPhotoPresentation(state, photoState);
  if (state && state.bus && typeof state.bus.emit === 'function') {
    state.bus.emit('settings:changed', { section: 'video', key: 'exposure', source: 'photo' });
  }
  return photoState;
}

export function exitPhotoMode(state) {
  restorePhotoPresentation(state);
  if (state && state.bus && typeof state.bus.emit === 'function') {
    state.bus.emit('settings:changed', { section: 'video', key: 'exposure', source: 'photo-exit' });
  }
  return state && state.render && state.render.photoMode;
}

export function capturePhotoPng(source, opts = {}) {
  if (!source || typeof source.toDataURL !== 'function') {
    return { ok: false, reason: 'no-canvas', mime: 'image/png', filename: photoCaptureFilename(opts.kind) };
  }
  let dataUrl;
  try {
    dataUrl = source.toDataURL('image/png');
  } catch {
    return { ok: false, reason: 'capture-failed', mime: 'image/png', filename: photoCaptureFilename(opts.kind) };
  }
  if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/png') !== 0) {
    return { ok: false, reason: 'not-png', mime: 'image/png', filename: photoCaptureFilename(opts.kind) };
  }
  return {
    ok: true,
    mime: 'image/png',
    dataUrl,
    filename: photoCaptureFilename(opts.kind || PHOTO_STORE_KIND),
    kind: opts.kind || PHOTO_STORE_KIND,
  };
}

// Async twin of capturePhotoPng for click paths: canvas.toBlob moves the PNG readback
// + encode off the calling task (toDataURL pays both synchronously), then a FileReader
// makes the same data URL stampSlotCard expects. Falls back to the sync capture where
// toBlob/FileReader are unavailable (non-DOM test hosts).
export function capturePhotoPngAsync(source, opts = {}) {
  const kind = opts.kind || PHOTO_STORE_KIND;
  if (!source || typeof source.toBlob !== 'function' || typeof FileReader !== 'function') {
    return Promise.resolve(capturePhotoPng(source, opts));
  }
  const filename = photoCaptureFilename(kind);
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => { if (!settled) { settled = true; resolve(result); } };
    try {
      source.toBlob((blob) => {
        if (!blob) {
          done({ ok: false, reason: 'capture-failed', mime: 'image/png', filename });
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : null;
          if (!dataUrl || dataUrl.indexOf('data:image/png') !== 0) {
            done({ ok: false, reason: 'not-png', mime: 'image/png', filename });
            return;
          }
          done({ ok: true, mime: 'image/png', dataUrl, filename, kind });
        };
        reader.onerror = () => done({ ok: false, reason: 'capture-failed', mime: 'image/png', filename });
        try { reader.readAsDataURL(blob); }
        catch { done({ ok: false, reason: 'capture-failed', mime: 'image/png', filename }); }
      }, 'image/png');
    } catch {
      done({ ok: false, reason: 'capture-failed', mime: 'image/png', filename });
    }
  });
}

export function writePhotoCapture(capture, host = globalThis) {
  if (!capture || capture.ok === false || !capture.dataUrl) {
    return { ok: false, reason: (capture && capture.reason) || 'no-image' };
  }
  const electron = host && (host.sfDesktop || host.electronAPI || host.spaceface);
  const writer = resolveStorePageWriter(host);
  const store = typeof host.publishStoreStill === 'function'
    ? host.publishStoreStill(capture)
    : (writer ? publishStoreStill(capture, writer) : null);
  if (electron && typeof electron.savePhoto === 'function') {
    const result = electron.savePhoto({ filename: capture.filename, dataUrl: capture.dataUrl });
    return { ok: true, via: 'electron', filename: capture.filename, result, storePage: store };
  }
  const doc = host && host.document;
  if (doc && typeof doc.createElement === 'function') {
    const a = doc.createElement('a');
    a.href = capture.dataUrl;
    a.download = capture.filename;
    a.rel = 'noopener';
    if (typeof a.click === 'function') a.click();
    else if (doc.body && typeof doc.body.appendChild === 'function') {
      doc.body.appendChild(a);
      if (typeof a.click === 'function') a.click();
      if (a.remove) a.remove();
    }
    return { ok: true, via: 'download', filename: capture.filename, storePage: store };
  }
  if (store && store.ok) return { ok: true, via: 'store-page', filename: capture.filename, storePage: store };
  return { ok: false, reason: 'no-host', filename: capture.filename };
}

function resolvePhotoCanvas(ctx) {
  const state = ctx && ctx.state;
  const renderer = state && state.render && state.render.renderer;
  if (renderer && renderer.domElement) return renderer.domElement;
  const doc = globalThis.document;
  if (doc && typeof doc.querySelector === 'function') {
    return doc.querySelector('canvas');
  }
  return null;
}

function syncPhotoExposure(ctx, value) {
  const state = ctx && ctx.state;
  const photoState = state && state.render && state.render.photoMode;
  if (!photoState || !photoState.active) return;
  const next = Math.max(PHOTO_EXPOSURE_MIN, Math.min(PHOTO_EXPOSURE_MAX, Number(value)));
  if (!Number.isFinite(next)) return;
  photoState.exposure = next;
  applyPhotoPresentation(state, photoState);
  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('settings:changed', { section: 'video', key: 'exposure', source: 'photo' });
  }
}

// FB-085 — the photo overlay owns the authored looks' SELECTION (the grades themselves live in
// spaceRenderGraph.js PHOTO_FILTER_LOOKS): picking a look flips the filter flag on, and the
// camera's per-frame sync hands the pair to the render graph. 'off' is the cycle's last stop:
// the flag goes down and the grade leaves with it. Exported for the focused pin.
export function setPhotoLook(ctx, lookId) {
  const state = ctx && ctx.state;
  const photoState = state && state.render && state.render.photoMode;
  if (!photoState || !photoState.active || typeof lookId !== 'string') return null;
  photoState.filters = lookId !== 'off';
  photoState.filterLook = lookId;
  return photoState.filterLook;
}

/** Advance the photo look to the next stop (chrome → warm → mono → off → chrome). */
export function cyclePhotoLook(ctx) {
  const state = ctx && ctx.state;
  const photoState = state && state.render && state.render.photoMode;
  if (!photoState || !photoState.active) return null;
  return setPhotoLook(ctx, cyclePhotoFilterLook(photoState.filterLook));
}

/** FB-085 — photo FOV reads/writes the one video.fov setting the chase camera already reads. */
export function syncPhotoFov(ctx, value) {
  const state = ctx && ctx.state;
  if (!state || !state.settings) return null;
  const next = Math.max(35, Math.min(90, Math.round(Number(value))));
  if (!Number.isFinite(next)) return null;
  if (!state.settings.video) state.settings.video = {};
  state.settings.video.fov = next;
  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('settings:changed', { section: 'video', key: 'fov', source: 'photo' });
  }
  return next;
}

export async function runPhotoCapture(ctx, host = globalThis) {
  const state = ctx && ctx.state;
  const render = ctx?.registry?.get?.('render');
  const canvas = resolvePhotoCanvas(ctx);
  // Pause retains the last composited picture, but WebGL may discard its drawing buffer after
  // presentation. Submit the current prepared scene and begin readback in the same task.
  // This runs from the Capture click/key handler, never from a sim step: the world is paused,
  // and drawPreparedFrame only presents the held frame.
  if (!state?.render?.photoMode?.active || !canvas || !render
    || render.state !== state || render.renderer !== state.render.renderer || render.renderer?.domElement !== canvas
    || typeof render.drawPreparedFrame !== 'function') return { ok: false, reason: 'no-frame' };
  try {
    if (render.drawPreparedFrame() !== true) return { ok: false, reason: 'no-frame' };
    const capture = await capturePhotoPngAsync(canvas, { kind: PHOTO_STORE_KIND });
    return writePhotoCapture(capture, {
      document: host.document, sfDesktop: host.sfDesktop, electronAPI: host.electronAPI,
      spaceface: host.spaceface, writeStorePage: ctx.writeStorePage,
      publishStoreStill: ctx.publishStoreStill, state,
    });
  } catch {
    return { ok: false, reason: 'capture-failed' };
  }
}

function isInteractivePhotoTarget(target) {
  const tag = target && String(target.tagName || '').toUpperCase();
  return tag === 'BUTTON' || tag === 'INPUT' || tag === 'A' || tag === 'SELECT' || tag === 'TEXTAREA';
}

function pauseIsCurrent(ctx) {
  const mgr = getManager(ctx);
  if (!mgr || typeof mgr.top !== 'function') return true;
  return mgr.top() === 'pause';
}

function bindPhotoKeys(photoState) {
  return (ev) => {
    if (!photo || !photoState || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const key = ev.key;
    if (key === 'Escape' || isPhotoBindingKey(ev)) return; // owned by onKey
    // A focused range slider owns its arrow keys (native step); the free camera keeps WASD.
    const target = ev.target;
    const onRange = target && target.tagName === 'INPUT' && target.type === 'range';
    if (onRange && typeof key === 'string' && key.startsWith('Arrow')) return;
    const down = ev.type === 'keydown';
    const pressed = down ? 1 : 0;
    if (key === 'w' || key === 'W' || key === 'ArrowUp') photoState.inputZ = down ? -pressed : (photoState.inputZ < 0 ? 0 : photoState.inputZ);
    else if (key === 's' || key === 'S' || key === 'ArrowDown') photoState.inputZ = down ? pressed : (photoState.inputZ > 0 ? 0 : photoState.inputZ);
    else if (key === 'a' || key === 'A' || key === 'ArrowLeft') photoState.inputX = down ? -pressed : (photoState.inputX < 0 ? 0 : photoState.inputX);
    else if (key === 'd' || key === 'D' || key === 'ArrowRight') photoState.inputX = down ? pressed : (photoState.inputX > 0 ? 0 : photoState.inputX);
    else if (down && (key === '+' || key === '=')) photoState.zoomInput = -1;
    else if (down && (key === '-' || key === '_')) photoState.zoomInput = 1;
    else if (down && !ev.repeat && (key === 'c' || key === 'C' || (key === 'Enter' && !isInteractivePhotoTarget(target)))) {
      if (isTextEntryTarget(target)) return;
      ev.preventDefault();
      runPhotoCapture(photo.ctx);
    }
  };
}

/** Enter photo mode: the pause root goes invisible, body.k-photo hides the HUD (kit.css), free
 *  camera + exposure + capture. The screen stack — and so the sim pause — is untouched, so
 *  neither simTime nor the sim RNG advances while framing a shot. */
function enterPhoto(rootEl, ctx) {
  if (photo) return;
  const doc = globalThis.document;
  const win = globalThis.window;
  // WS6: remember who opened Photo so exit returns focus to the very control they used.
  photoOpener = doc ? doc.activeElement || null : null;
  const state = ctx && ctx.state;
  const photoState = enterPhotoMode(state);
  if (state && !state.bus && ctx.bus) state.bus = ctx.bus;
  const host = (rootEl && rootEl.parentElement) || (doc && doc.body);
  const hint = el('p', 'k-fine sf-photo-hint', photoHintText());
  hint.setAttribute('role', 'status');
  const bar = el('div', 'sf-photo-bar');
  bar.setAttribute('role', 'dialog');
  bar.setAttribute('aria-modal', 'true');
  bar.setAttribute('aria-label', 'Photo mode controls');
  // The scales ride the kit's .k-range instrument (bone hairline + tick thumb), the same slider
  // the settings Scales use, with the same explicit slider ARIA (views/settingsControls.js).
  const exposure = el('input', 'k-range');
  exposure.type = 'range';
  exposure.min = String(PHOTO_EXPOSURE_MIN);
  exposure.max = String(PHOTO_EXPOSURE_MAX);
  exposure.step = '0.05';
  exposure.value = String(photoState && Number.isFinite(photoState.exposure) ? photoState.exposure : PHOTO_EXPOSURE_DEFAULT);
  exposure.setAttribute('aria-label', 'Exposure');
  exposure.setAttribute('role', 'slider');
  exposure.setAttribute('aria-valuemin', String(PHOTO_EXPOSURE_MIN));
  exposure.setAttribute('aria-valuemax', String(PHOTO_EXPOSURE_MAX));
  const paintExposureAria = () => {
    const v = Number(exposure.value);
    exposure.setAttribute('aria-valuenow', String(v));
    exposure.setAttribute('aria-valuetext', (Number.isFinite(v) ? v : PHOTO_EXPOSURE_DEFAULT).toFixed(2) + '×');
  };
  paintExposureAria();
  exposure.addEventListener('input', () => {
    paintExposureAria();
    syncPhotoExposure(ctx, exposure.value);
  });
  // FB-085: the Look control cycles chrome, warm, mono, off (the grade stage itself lives on
  // the render graph; selection lives here). It always exists: a photo starts with chrome
  // applied, and the button names the look that is live.
  const lookBtn = el('button', 'k-word k-word--fine fh-key fh-key--small', `Look · ${photoState ? photoState.filterLook : 'chrome'}`);
  lookBtn.type = 'button';
  lookBtn.setAttribute('aria-label', 'Cycle photo filter look');
  lookBtn.addEventListener('click', () => {
    const next = cyclePhotoLook(ctx);
    if (next) lookBtn.textContent = `Look · ${next}`;
  });
  // Photo FOV rides the one video.fov setting the chase camera already reads (settings slider
  // bounds 35–90); nothing new to persist — the settings route owns it.
  const fov = el('input', 'k-range');
  fov.type = 'range';
  fov.min = '35';
  fov.max = '90';
  fov.step = '1';
  const currentFov = state && state.settings && state.settings.video && Number(state.settings.video.fov);
  fov.value = String(Number.isFinite(currentFov) ? Math.round(currentFov) : 50);
  fov.setAttribute('aria-label', 'Photo field of view');
  fov.setAttribute('role', 'slider');
  fov.setAttribute('aria-valuemin', '35');
  fov.setAttribute('aria-valuemax', '90');
  const paintFovAria = () => {
    fov.setAttribute('aria-valuenow', fov.value);
    fov.setAttribute('aria-valuetext', fov.value + ' degrees');
  };
  paintFovAria();
  fov.addEventListener('input', () => {
    paintFovAria();
    syncPhotoFov(ctx, fov.value);
  });
  const captureBtn = el('button', 'k-word k-word--fine fh-key fh-key--small', PHOTO_CAPTURE_LABEL);
  captureBtn.type = 'button';
  // The capture's result is a saved file off-page (a download or the desktop photo folder), and
  // photo mode hides the receipt rails — so the key itself names the outcome, then reverts.
  captureBtn.addEventListener('click', async () => {
    if (captureBtn.disabled) return;
    captureBtn.disabled = true;
    const result = await runPhotoCapture(ctx);
    if (!photo || photo.captureBtn !== captureBtn) return;
    captureBtn.disabled = false;
    if (photoCaptureAckTimer) clearTimeout(photoCaptureAckTimer);
    captureBtn.textContent = result && result.ok ? 'Captured' : 'No frame';
    photoCaptureAckTimer = setTimeout(() => {
      photoCaptureAckTimer = 0;
      if (photo && photo.captureBtn === captureBtn) captureBtn.textContent = PHOTO_CAPTURE_LABEL;
    }, PHOTO_ACK_MS);
  });
  const exposureControl = el('label', 'sf-photo-control');
  exposureControl.appendChild(el('span', 'k-t-fine', 'Exposure'));
  exposureControl.appendChild(exposure);
  bar.appendChild(exposureControl);
  bar.appendChild(lookBtn);
  const fovControl = el('label', 'sf-photo-control');
  fovControl.appendChild(el('span', 'k-t-fine', 'FOV'));
  fovControl.appendChild(fov);
  bar.appendChild(fovControl);
  bar.appendChild(captureBtn);
  const closeBtn = el('button', 'k-word k-word--fine fh-key fh-key--small', 'Close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close photo mode');
  closeBtn.addEventListener('click', () => exitPhoto(rootEl, ctx));
  bar.appendChild(closeBtn);
  // The hint shares the deck's flow, so wrapped phone controls and 44px keys reserve their
  // actual height instead of painting over an independently positioned bottom caption.
  // Seat without a transform: kit settle animates transform back to none.
  bar.style.position = 'absolute';
  bar.style.left = 'var(--sf-safe-left, 0px)';
  bar.style.right = 'var(--sf-safe-right, 0px)';
  bar.style.width = 'fit-content';
  bar.style.marginInline = 'auto';
  bar.style.bottom = 'calc(var(--k-margin, 24px) + var(--sf-safe-bottom, 0px))';
  bar.dataset.activeSurface = 'photo';
  bar.appendChild(hint);
  if (host && typeof host.appendChild === 'function') host.appendChild(bar);
  const handles = [
    settle(hint, { from: 'bottom', state: 'photo-hint' }),
    settle(bar, { from: 'bottom', delay: 60, state: 'photo-bar' }),
  ].filter(Boolean);
  const offFence = win && typeof win.addEventListener === 'function'
    ? installCarriedConfirmFence(win, ['Enter', 'NumpadEnter', 'Space', 'KeyP', 'Escape'])
    : null;
  const onKey = (ev) => {
    if (trapOverlayTab(bar, ev)) { ev.stopImmediatePropagation(); return; }
    if (ev.key !== 'Escape' && !isPhotoBindingKey(ev)) return;
    if (ev.repeat) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      return;
    }
    ev.preventDefault();
    ev.stopImmediatePropagation();
    exitPhoto(rootEl, ctx);
  };
  const onMove = bindPhotoKeys(photoState);
  const onWheel = (ev) => {
    if (!photoState) return;
    photoState.zoomInput = ev.deltaY > 0 ? 1 : -1;
  };
  // Capture phase on window: runs ahead of uiInput's document-level handler, which would otherwise
  // pop the pause screen (and unpause the sim) on the same Esc.
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('keydown', onKey, true);
    win.addEventListener('keydown', onMove, true);
    win.addEventListener('keyup', onMove, true);
    win.addEventListener('wheel', onWheel, { passive: true });
  }
  const fade = setTimeout(() => { if (photo && photo.hint === hint) hint.classList.add('k-out'); }, PHOTO_HINT_MS);
  if (doc && doc.body && doc.body.classList) doc.body.classList.add('k-photo');
  if (rootEl) {
    rootEl.style.visibility = 'hidden';
    rootEl.setAttribute('aria-hidden', 'true');
    rootEl.inert = true;
    rootEl.dataset.activeSurface = 'photo';
  }
  focusFirstControl(bar, captureBtn);
  photo = { hint, bar, onKey, onMove, onWheel, fade, rootEl, ctx, exposure, captureBtn, handles, offFence };
  cue('open');
}

function exitPhoto(rootEl, ctx) {
  if (!photo) return;
  clearTimeout(photo.fade);
  if (photoCaptureAckTimer) { clearTimeout(photoCaptureAckTimer); photoCaptureAckTimer = 0; }
  for (const h of photo.handles || []) { try { h.cancel?.(); } catch (_) {} }
  if (photo.offFence) { try { photo.offFence(); } catch (_) {} }
  const win = globalThis.window;
  if (win && typeof win.removeEventListener === 'function') {
    win.removeEventListener('keydown', photo.onKey, true);
    if (photo.onMove) {
      win.removeEventListener('keydown', photo.onMove, true);
      win.removeEventListener('keyup', photo.onMove, true);
    }
    if (photo.onWheel) win.removeEventListener('wheel', photo.onWheel);
  }
  if (photo.hint) photo.hint.textContent = '';
  if (photo.hint && photo.hint.parentNode) photo.hint.parentNode.removeChild(photo.hint);
  if (photo.bar && photo.bar.parentNode) photo.bar.parentNode.removeChild(photo.bar);
  const doc = globalThis.document;
  if (doc && doc.body && doc.body.classList) doc.body.classList.remove('k-photo');
  const root = photo.rootEl || rootEl;
  if (root) {
    if (root.style && typeof root.style.removeProperty === 'function') root.style.removeProperty('visibility');
    else if (root.style) root.style.visibility = '';
    root.removeAttribute('aria-hidden');
    root.inert = false;
    root.dataset.activeSurface = 'pause';
  }
  exitPhotoMode(ctx && ctx.state);
  photo = null;
  cue('close');
  // Focus returns to the control that opened Photo when it still lives, else the resume key.
  const canFocus = (node) => !!(node && (typeof node.isConnected === 'boolean' ? node.isConnected : !!node.parentNode) && !node.disabled && !node.hidden && node.getAttribute?.('aria-disabled') !== 'true');
  const restoreTo = canFocus(photoOpener) ? photoOpener : (canFocus(els && els.bResume) ? els.bResume : pauseVerbButtons(root).find(canFocus));
  photoOpener = null;
  if (restoreTo && !isConfirmOpen()) try { restoreTo.focus({ preventScroll: true }); } catch (e) { try { restoreTo.focus(); } catch (_) {} }
  renderFlightBrief(ctx);
}

let els = null;
// Dirty-checked brief writes: periodic refresh passes recompute the lines but only touch the DOM
// when a value actually changed.
const briefLast = { save: undefined, hit: undefined, held: undefined };
let briefStrip = null;
let briefHeldStrip = null;

function ensurePauseHitLine() {
  if (!els || els.briefHit || !els.briefObjective) return els && els.briefHit;
  const parent = els.briefObjective.parentElement;
  if (!parent) return null;
  const node = el('p', 'dp-copy sf-muted');
  node.dataset.role = 'last-hit';
  node.hidden = true;
  // a headless shim (the pause tests) may offer appendChild only: the line then simply joins the end
  if (els.briefNext && els.briefNext.parentElement === parent && typeof parent.insertBefore === 'function') parent.insertBefore(node, els.briefNext);
  else parent.appendChild(node);
  els.briefHit = node;
  return node;
}

// The held-ranks strip (fh2-feel-swarm-curve-31): one line below the brief's stats naming the
// ranked build held in this Swarm run. Created lazily on the first line worth showing (the sheet
// is warm-mounted outside any run), then repainted dirty-checked like the save line above.
function ensurePauseHeldRanks() {
  if (briefHeldStrip) return briefHeldStrip;
  if (!els || !els.briefSave) return null;
  const parent = els.briefSave.parentElement;
  if (!parent) return null;
  const doc = els.briefSave.ownerDocument || globalThis.document;
  const node = createHeldRanksStrip(doc, null);
  if (typeof parent.insertBefore === 'function') parent.insertBefore(node, els.briefSave.nextSibling || null);
  else parent.appendChild(node);
  briefHeldStrip = node;
  els.briefHeld = node;
  return node;
}

function renderFlightBrief(ctx) {
  if (!els || !els.briefObjective) return;
  paintPauseBerthLine(ctx);
  const lines = pauseStatusLines(ctx && ctx.state);
  const hitLine = ensurePauseHitLine();
  if (hitLine && lines.hit !== briefLast.hit) {
    briefLast.hit = lines.hit;
    hitLine.textContent = lines.hit || '';
    hitLine.hidden = !lines.hit;
  }
  // the objective and the next step are the journal strip, the same words the concourse and the chart show
  if (!briefStrip) {
    briefStrip = createJournalStrip({ tag: 'span', surface: 'pause' });
    if (typeof els.briefObjective.replaceChildren === 'function') els.briefObjective.replaceChildren(briefStrip.el);
    else { els.briefObjective.textContent = ''; els.briefObjective.appendChild(briefStrip.el); }
    if (els.briefNext) els.briefNext.hidden = true;
  }
  briefStrip.update(ctx && ctx.state, lines);
  if (lines.save !== briefLast.save) {
    briefLast.save = lines.save;
    // the quick keys are printed in the foot already; the brief keeps the save fact only
    els.briefSave.textContent = String(lines.save).replace(/\s*F5 quick-saves; F9 loads quick\.?$/, '');
  }
  // Below the stats, in a Swarm run only: what the run's ranked picks add up to, sayable in one
  // line. Adventure holds its pilot tree outright (the Pilot Tree verb is right there), so no strip.
  const run = ctx && ctx.state ? ctx.state.run : null;
  const heldLine = pauseSurvivalRunActive(ctx && ctx.state) ? heldRanksLine(run) : '';
  if (heldLine !== briefLast.held) {
    briefLast.held = heldLine;
    if (heldLine) {
      const strip = ensurePauseHeldRanks();
      if (strip) paintHeldRanksStrip(strip, run);
    } else if (briefHeldStrip) {
      paintHeldRanksStrip(briefHeldStrip, null);
    }
  }
}

let pauseRootEl = null;
let pauseShowToken = 0;
let pauseConfirmFence = null;
function cancelPauseSettle() {
  stopMechanical(els?.title);
  stopMechanical(els?.stage);
}
export const pauseScreen = {
  id: 'pause',

  mount(rootEl, ctx) {
    injectDeckplate();
    rootEl.innerHTML = '';
    rootEl.classList.remove('panel', 'sf-menu', 'sf-menu-narrow');
    rootEl.classList.add('screen');
    rootEl.dataset.screen = 'pause';
    rootEl.dataset.activeSurface = 'pause';
    delete rootEl.dataset.stamp;
    pauseRootEl = rootEl;
    bindPauseRunWarm(ctx);

    const { title, briefKicker, briefObjective, briefNext, briefSave, column } = createPauseFrame(rootEl, {
      titleText: coreText('paused'),
    });
    // The brief's kicker is this screen's copy and comes from the same localized core copy as the
    // title and every verb (check:pause-brief asserts this call).
    briefKicker.textContent = coreText('flightBrief');
    // SHIFT-52: the berth subtitle seated under the title (after the h1 and its rule, in the
    // title's column). Hidden unless docked; paintPauseBerthLine owns its text from then on.
    const berthLine = el('p', 'dp-copy sf-muted sf-pause-berth', '');
    berthLine.dataset.role = 'pause-berth';
    berthLine.hidden = true;
    const titleBox = (title.children && title.children[0]) || title;
    titleBox.appendChild(berthLine);


    // The same list drives arrow keys, Tab, touch and pad at every width.
    const stage = stack([], { gap: 'sm' });
    stage.classList.add('dp-frame__col--tight');
    stage.setAttribute('role', 'navigation');
    stage.setAttribute('aria-label', coreText('paused'));
    const items = [];
    const handlers = new Map();
    const mk = (label, fn, options = {}) => {
      const action = 'pause-' + items.length;
      items.push({ label, action, ...options });
      handlers.set(action, fn);
      return action;
    };
    // `hint` draws a keycap at the row's right edge; only keys that are live over this modal get
    // one — Esc resumes (this screen's own onKey), F5/F9 quick save/load through the modal input
    // branch, and the flight bindings the label already names (J, M) come through `keycap`.
    // OVH-04b: inside a run the sheet is the Bench's menu (design/overhaul/04 §6.1): no save, no
    // Adventure screens. Same predicate End run already reads.
    const inRun = pauseSurvivalRunActive(ctx && ctx.state);
    const resumeDest = pauseResumeDestination(ctx?.state, ctx?.registry?.get?.('ui'));
    const resumeAction = mk(resumeDest.label, () => this._resume(ctx), { primary: true, current: true, hint: 'Esc', keys: 'Escape', disabled: resumeDest.disabled });
    mk(coreText('settings'), () => nav(ctx, 'pushScreen', 'settings'), { icon: 'settings' });
    // A Swarm fight that ran slowly says so here, once, instead of over the fight (slowFrameOffer.js).
    this._slowOfferAtMount = ctx?.state?.render?.slowOffer || null;
    if (this._slowOfferAtMount) mk('Make it run faster', () => {
      runToastAction({ id: this._slowOfferAtMount });
      this.mount(pauseRootEl, ctx);
    }, { icon: 'spark' });
    if (!inRun) mk(coreText('save'), () => nav(ctx, 'pushScreen', 'saveLoad'), { icon: 'install', hint: 'F5', keys: 'F5' });
    // Load discards unsaved current progress after a slot is chosen — confirm with the live run context first.
    if (!inRun) mk(coreText('load'), async () => {
      const showToken = pauseShowToken;
      const ok = await confirm({
        title: 'Open load screen?',
        body: pauseExitConfirmBody(ctx && ctx.state, 'load'),
        note: pauseExitConfirmNote(ctx && ctx.state),
        confirmLabel: 'Open Load', danger: true,
      });
      if (ok && showToken === pauseShowToken) {
        if (pauseRootEl) pauseRootEl.dataset.acceptedOutcome = 'load';
        nav(ctx, 'pushScreen', 'saveLoad');
      }
    }, { icon: 'remove', hint: 'F9', keys: 'F9' });
    if (!inRun) mk(coreText('missionLog', { key: BINDINGS.missionLog.label }), () => nav(ctx, 'pushScreen', 'missionLog'), { icon: 'missions', keycap: true });
    // THE SHIP (F2 in flight; SCREENS_B §1.2 route wiring). Shipworks is not a startup preload, so
    // a plain push here warned "unknown screen" until F2 had registered it once. From pause the row
    // makes the same open request F2 does: uiRoot loads and registers the module, then pushes it on
    // top of pause. A context with no ui owner keeps the plain navigation seam.
    if (!inRun) mk('My Ship', () => {
      const uiOwner = ctx.registry?.get('ui');
      if (uiOwner && typeof uiOwner._toggleShipScreenOpenRequest === 'function') {
        uiOwner._toggleShipScreenOpenRequest();
        return;
      }
      nav(ctx, 'pushScreen', 'ship');
    }, { icon: 'shipworks' });
    // The Pilot Tree (T): in Adventure where points are spent; in a Swarm run, this run so far (read-only).
    mk('Pilot Tree', () => nav(ctx, 'pushScreen', 'pilotTree'), { icon: 'spark', hint: BINDINGS.techTree.label, keys: BINDINGS.techTree.key || BINDINGS.techTree.label });
    // Automation (Operations) is retired. The pause sheet does not link to it.
    const mapAction = pauseMapAction(ctx && ctx.state);
    if (mapAction && !inRun) mk(mapAction.label, () => openPauseMapReview(ctx, mapAction), { icon: 'route', keycap: true });
    // On a phone the keyboard reference means nothing: Help opens the touch guide the deck carries instead.
    mk(coreText('helpControls'), () => { if (isPhoneLayout() && ctx.bus && ctx.bus.emit) ctx.bus.emit('touch:guide', {}); else nav(ctx, 'pushScreen', 'help'); }, { icon: 'help' });
    // Hold-Alt has no equivalent on a pad or touchscreen. Offer the same
    // contact fan from Pause when there is someone in range.
    const hailAction = !inRun && mk('Resume and hail', () => {
      const owner = ctx.registry?.get?.('ui');
      if (pauseResumeDestination(ctx.state, owner).id !== 'flight') return;
      owner.comms.commsRadial.hailAfterPause();
      this._resume(ctx);
    }, { icon: 'hail' });
    if (!inRun) mk('Find', () => ctx.bus.emit('ui:globalFind', {}), { icon: 'find', hint: BINDINGS.find.label, keys: BINDINGS.find.key });
    if (!inRun) mk(coreText('codex'), () => nav(ctx, 'pushScreen', 'codex'), { icon: 'info' });
    // Achievements (PQ-033.03): the local ledger — the same screen the title's fine line opens.
    if (!inRun) mk(ACHIEVEMENTS_LABEL, () => nav(ctx, 'pushScreen', 'achievements'), { icon: 'ready' });
    mk('Records Wall', () => nav(ctx, 'pushScreen', 'statistics'), { icon: 'ledger' });
    // Ending Archive (B7): once the story owner has filed the written ending
    // (state.story.writtenFinale — the same record its ui:endingArchiveOpen handler serves), the
    // manuscript re-opens on demand. The codex deep-links to its Archive tab and the story owner
    // re-emits `endgame:archive`, so the just-opened codex refreshes to the filed ending.
    const endingArchive = writtenEndingArchive(ctx && ctx.state && ctx.state.story ? ctx.state.story.writtenFinale : null);
    // The sheet stays mounted across pause opens, so the row's gate must be re-checkable later:
    // onShow remounts once if a finale gets filed after this mount.
    this._endingArchiveAtMount = !!endingArchive;
    if (endingArchive && !inRun) mk(ENDING_ARCHIVE_LABEL, () => {
      requestCodexTab('Archive');
      nav(ctx, 'pushScreen', 'codex');
      if (ctx.bus && typeof ctx.bus.emit === 'function') ctx.bus.emit('ui:endingArchiveOpen');
    }, { icon: 'ledger' });
    // Photo (fh2-converge-photo-mode-way-in): an ordinary action in the list, so the
    // pad and keyboard reach it exactly like every other verb — the reason it was taken off the
    // sheet in 12-06 was that its overlay had no pad focus; the bar now traps focus itself.
    mk(PHOTO_LABEL, () => enterPhoto(rootEl, ctx), { icon: 'scan', hint: 'P', keys: 'P' });
    // DEV ONLY — Sandbox testing harness (grant weapon now, spawn enemy now, etc.). Never appears
    // in packaged builds. Same screen as the main-menu Sandbox button.
    // TITLE-02: practice and test modes (Physics challenges, Circuits, Sandbox) are not on a player's
    // pause menu; the one dev predicate (devSurfacesOpen, devMode.js — the same ?titleLab=1 ask that
    // shows them on the title) shows them here, and SF_DEV keeps the rows out of a player build.
    const labOpen = SF_DEV && devSurfacesOpen();
    if (labOpen && !inRun) mk('Physics challenges', () => nav(ctx, 'pushScreen', 'physicsVenues'), { icon: 'utility' });
    // MOB-02: the phone flight HUD dropped its "View & circuits" chip; the board (routes, best times, chase/overhead)
    // is reached from here instead, so the phone loses no verb.
    if (labOpen && isPhoneLayout() && !inRun) mk('Circuits', () => nav(ctx, 'pushScreen', 'raceBoard'), { icon: 'utility' });
    if (!inRun && ctx.state?.mercyServicePublic?.bodies?.length) mk('Rescue tools', () => { nav(ctx, 'popScreen'); ctx.registry?.get('ui')?.physicalJobsPrompt?.mercy(); }, { icon: 'utility' });
    if (!inRun && ctx.state?.wreckCourtPublic?.bodies?.length) mk('Wreck Court notebook', () => { nav(ctx, 'popScreen'); ctx.registry?.get('ui')?.physicalJobsPrompt?.court(); }, { icon: 'utility' });
    if (labOpen && !inRun) mk('Sandbox', () => nav(ctx, 'pushScreen', 'sandbox'), { icon: 'utility' });
    // Main Menu discards the current session entirely — confirm with the live run context first.
    this._retireAtMount = pauseSurvivalRunActive(ctx && ctx.state);
    mk(this._retireAtMount ? 'End run' : coreText('mainMenu'), async () => {
      const showToken = pauseShowToken;
      const token = pauseRetireToken(ctx && ctx.state);
      if (pauseSurvivalRunActive(ctx && ctx.state)) {
        if (token == null) { ctx.bus?.emit?.('ui:toast', { text: 'Run is still preparing. Try again shortly.', kind: 'info' }); return; }
        const generation = ctx.helpers?.workerReadGeneration?.();
        const ok = await confirm({
          title: 'End this run?',
          body: 'Retire and see your flight record. Only completed rounds count as cleared.',
          note: 'Retired runs are unranked. Unbanked salvage does not carry back to the hangar.',
          confirmLabel: 'Retire run', danger: true, holdToConfirm: true,
        });
        if (ok && showToken === pauseShowToken && pauseRetireToken(ctx && ctx.state) === token
          && ctx.helpers?.workerReadGeneration?.() === generation) {
          if (pauseRootEl) pauseRootEl.dataset.acceptedOutcome = 'retire';
          ctx.bus?.emit?.('run:retireRequested', { token });
        }
        return;
      }
      const ok = await confirm({
        title: 'Return to main menu?',
        body: pauseExitConfirmBody(ctx && ctx.state, 'menu'),
        note: pauseExitConfirmNote(ctx && ctx.state),
        confirmLabel: 'Main Menu', danger: true,
      });
      if (ok && showToken === pauseShowToken && !pauseSurvivalRunActive(ctx && ctx.state)) {
        if (pauseRootEl) pauseRootEl.dataset.acceptedOutcome = 'mainMenu';
        this._toMenu(ctx);
      }
    }, { danger: true });

    // Web build: Main Menu above is the way out; Quit Game is offered only where the shell can quit.
    if (canQuit() && !inRun) mk(coreText('quitGame'), async () => {
      const showToken = pauseShowToken;
      const ok = await confirm({
        title: 'Quit game?',
        body: 'Quitting closes the game.\n' + pauseExitSaveFact(ctx && ctx.state),
        note: pauseExitConfirmNote(ctx && ctx.state),
        confirmLabel: coreText('quitGame'), danger: true,
      });
      if (ok && showToken === pauseShowToken) {
        if (pauseRootEl) pauseRootEl.dataset.acceptedOutcome = 'quit';
        requestQuit(ctx);
      }
    }, { danger: true });

    // A single list keeps pointer, keyboard and pad in the same order at any width.
    const list = words(items, {
      ariaLabel: 'Pause',
      system: 'light',
      size: 'emph',
      onPick: (action) => {
        const run = handlers.get(action);
        if (typeof run === 'function') run();
      },
    });
    list.classList.add('sf-pause-words');
    list.dataset.typeInk = 'keep';
    list.setAttribute('data-pad-linear', '');
    list.style?.setProperty?.('--pause-actions', String(items.length));
    for (const item of items) {
      if (item.keys) list.querySelector('[data-action="' + item.action + '"]')?.setAttribute('aria-keyshortcuts', item.keys);
    }
    stage.appendChild(list);
    column.appendChild(stage);
    injectPauseLayouts();
    injectFrontDoorLayouts();
    rootEl.classList.add('orr-pause');
    rootEl.dataset.pauseMode = inRun ? 'swarm' : 'adventure';

    const foot = el('footer', 'sf-pause-foot dp-frame__foot');
    // The key strip is a kit Row: at phone widths the hints take lines instead of running off
    // the foot's edge (the p it replaces could only spill).
    const keysLine = row([], { gap: 'sm' });
    keysLine.classList.add('dp-bar', 'sf-pause-foot__keys');
    const keyHint = (cap, verb) => {
      keysLine.appendChild(el('span', 'dp-kbd sf-pause-key', cap));
      const verbSpan = el('span', 'dp-etch sf-pause-key-verb', verb);
      keysLine.appendChild(verbSpan);
      return verbSpan;
    };
    const escResumeVerb = keyHint('Esc', resumeDest.label);
    keyHint('P', 'Photo');
    if (!inRun) {
      keyHint('F5', 'Quick Save');
      keyHint('F9', 'Quick Load');
    }
    keyHint('↑↓', 'Move');
    keyHint('Enter', 'Select');
    foot.appendChild(keysLine);
    const version = el('p', 'dp-etch dp-bar--end');
    version.dataset.role = 'version';
    const versionText = el('span', '', leftoverVersionDisplay(CREDITS));
    versionText.title = leftoverVersionLabel(CREDITS);
    version.appendChild(versionText);
    // PRO-19: the active run seed beside the build mark. Same etched line, no restyle —
    // a plain span carrying only the session seed (never rng internals).
    const seedText = el('span', '', '');
    seedText.dataset.role = 'run-seed';
    paintPauseRunSeed(seedText, ctx && ctx.state);
    version.appendChild(seedText);
    foot.appendChild(version);
    rootEl.appendChild(foot);
    rootEl.setAttribute('aria-keyshortcuts', 'Escape');

    // The sheet is a Tab document: every verb is its own stop (the kit's roving list parks all but
    // one at tabindex -1 and re-parks them on every focus), then the flight-brief pin, wrapping.
    for (const b of pauseVerbButtons(rootEl)) b.tabIndex = 0;
    const bResume = list.querySelector(`[data-action="${resumeAction}"]`);
    const bHail = hailAction && list.querySelector(`[data-action="${hailAction}"]`);
    if (bHail) bHail.hidden = bHail.disabled = true;
    stage.addEventListener('focusin', (event) => {
      if (event.target === bResume) column.scrollTop = 0;
      for (const b of pauseVerbButtons(rootEl)) b.tabIndex = 0;
    });
    if (pauseTabLadder) pauseTabLadder.dispose();
    pauseTabLadder = bindFocusLadder(rootEl, {
      stops: pauseTabStops,
      enabled: () => !photo && !isConfirmOpen() && !rootEl.inert && !ctx.globalFind?.isOpen() && !ctx.entityLinks?.isOpen(),
    });
    els = { bResume, bHail, title, stage, briefObjective, briefNext, briefSave, briefHeld: null, versionText, seedText, escResumeVerb, berthLine };
    briefStrip = null;
    briefHeldStrip = null;
    briefLast.save = undefined;
    briefLast.hit = undefined;
    briefLast.held = undefined;
    renderFlightBrief(ctx);
    this._loadVersion();
  },

  _resume(ctx) {
    // A load or departure already in flight owns the return: the verb names it and refuses,
    // whichever route (click, Enter, bus) asked.
    if (pauseResumeDestination(ctx?.state, ctx?.registry?.get?.('ui')).disabled) return;
    // A resume out of photo mode (bus-driven pop) must not strand the held frame: photo goes
    // off first, then the run resumes.
    if (photo) exitPhoto(photo.rootEl || pauseRootEl, ctx);
    if (ctx.state.mode === 'paused') laneSetMode(ctx.state, ctx.bus, 'flight');
    nav(ctx, 'popScreen');
  },

  onEscape(_ev, ctx) {
    // Photo Mode is an inner overlay over Pause: Pad B / Esc exits Photo back to Pause
    // without popping Pause or unpausing flight.
    if (photo) {
      exitPhoto(photo.rootEl || pauseRootEl, ctx);
      return true;
    }
    // Esc pops this sheet through uiInput (screenManager.popScreen), bypassing the verb
    // itself: while a load or departure is pending the sheet stays up until it lands.
    // Returning false keeps the ordinary pop back to flight — or to the station under us.
    return pauseResumeDestination(ctx?.state, ctx?.registry?.get?.('ui')).disabled === true;
  },

  _toMenu(ctx) {
    if (ctx && ctx.bus && typeof ctx.bus.emit === 'function') {
      ctx.bus.emit('game:exitToMenu', { source: 'pause' });
    } else {
      laneSetMode(ctx.state, ctx.bus, 'menu');
    }
    const mgr = getManager(ctx);
    if (mgr) {
      if (mgr.closeAll) mgr.closeAll();
      if (mgr.replaceScreen) mgr.replaceScreen('mainMenu');
      else if (mgr.pushScreen) mgr.pushScreen('mainMenu');
    } else {
      nav(ctx, 'replaceScreen', 'mainMenu');
    }
  },

  onShow(ctx) {
    pauseShowToken += 1;
    if (ctx.state.mode === 'flight') laneSetMode(ctx.state, ctx.bus, 'paused');
    if (pauseRootEl && (this._retireAtMount !== pauseSurvivalRunActive(ctx.state)
      || this._slowOfferAtMount !== (ctx.state.render?.slowOffer || null))) this.mount(pauseRootEl, ctx);
    // The Ending Archive row was gated at mount; a finale filed in a later session of this
    // mounted sheet must open the row. Remount once on the transition — mount owns the whole
    // sheet build, and the focus/settle work below lands on the fresh frame.
    if (!this._endingArchiveAtMount && pauseRootEl) {
      const finale = ctx && ctx.state && ctx.state.story ? ctx.state.story.writtenFinale : null;
      if (writtenEndingArchive(finale)) {
        this._endingArchiveAtMount = true;
        this.mount(pauseRootEl, ctx);
      }
    }
    if (pauseRootEl) {
      pauseRootEl.dataset.activeSurface = 'pause';
      delete pauseRootEl.dataset.acceptedOutcome;
    }
    renderFlightBrief(ctx);
    syncPauseRunSeed(ctx);
    const dest = paintPauseResumeVerb(ctx);
    if (els?.bHail) {
      const radial = ctx.registry?.get?.('ui')?.comms?.commsRadial;
      els.bHail.hidden = els.bHail.disabled = dest.id !== 'flight' || !radial?.canHailOnResume?.();
    }
    cancelPauseSettle();
    if (els) {
      // One quiet settle for the whole plate. The words are readable and live from the first frame.
      if (els.title) playMechanical(els.title, 'enter');
      if (els.stage) playMechanical(els.stage, 'enter');
      // The manager focuses the first enabled action on entry and the opener on return.
      // A second delayed focus on Resume here could steal the selection on the way back.
      if (!isConfirmOpen() && !pauseRootEl?.inert && getManager(ctx)?.getActiveScreenDef?.() !== this) {
        const first = pauseVerbButtons(pauseRootEl).find((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
        first?.focus?.({ preventScroll: true });
      }
    }
    // The world behind the pause is the live flight picture, not a mount of its own: the frame is
    // ready as soon as the words are (KIT_SPEC §11.7 capture contract).
    if (els && els.title && els.title.parentElement) els.title.parentElement.dataset.kReady = '1';
    const win = globalThis.window;
    if (pauseConfirmFence) { pauseConfirmFence(); pauseConfirmFence = null; }
    if (win && typeof win.addEventListener === 'function') {
      pauseConfirmFence = installCarriedConfirmFence(win);
    }
    // P (BINDINGS.photo) opens photo mode over this screen — capture phase, ahead of the
    // uiInput route that would read the same press as "open pause" again. It only works while
    // paused and this screen is top; the photo overlay's own Esc/P route returns here.
    if (!pausePhotoKeyHandler && win && typeof win.addEventListener === 'function') {
      pausePhotoKeyHandler = (ev) => {
        if (photo || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || !isPhotoBindingKey(ev)) return;
        if (isConfirmOpen() || pauseRootEl?.inert || !pauseIsCurrent(ctx) || ctx.globalFind?.isOpen() || ctx.entityLinks?.isOpen()) return;
        if (!ctx.state || ctx.state.mode !== 'paused') return;
        if (isTextEntryTarget(ev.target)) return;
        ev.preventDefault();
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        else if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (pauseRootEl) enterPhoto(pauseRootEl, ctx);
      };
      win.addEventListener('keydown', pausePhotoKeyHandler, true);
    }
    this._loadVersion();
    cue('open');
  },

  _loadVersion() {
    if (!els) return;
    const target = els.versionText;
    void paintLeftoverVersion(target, () => els && els.versionText === target);
  },

  onHide(ctx) {
    pauseShowToken += 1;
    cancelPauseSettle();
    if (pauseConfirmFence) { pauseConfirmFence(); pauseConfirmFence = null; }
    // Leaving the stack while in photo mode (a bus-driven exit) must not strand body.k-photo.
    if (photo) exitPhoto(photo.rootEl, ctx);
    // The P route is live only while this screen is top.
    if (pausePhotoKeyHandler) {
      const win = globalThis.window;
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('keydown', pausePhotoKeyHandler, true);
      pausePhotoKeyHandler = null;
    }
    cue('close');
  },

  dispose() {
    pauseShowToken += 1;
    cancelPauseSettle();
    if (pauseConfirmFence) { pauseConfirmFence(); pauseConfirmFence = null; }
    if (photo) exitPhoto(photo.rootEl, photo.ctx);
    if (pausePhotoKeyHandler) {
      const win = globalThis.window;
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('keydown', pausePhotoKeyHandler, true);
      pausePhotoKeyHandler = null;
    }
    if (pauseTabLadder) { pauseTabLadder.dispose(); pauseTabLadder = null; }
    briefStrip = null;
    briefHeldStrip = null;
    els = null;
    pauseRootEl = null;
  },
  refresh(ctx) { renderFlightBrief(ctx); syncPauseRunSeed(ctx); paintPauseResumeVerb(ctx); },
  // The map row carries a keycap (and aria-keyshortcuts) for M/N; the modal input router asks this
  // handler first, so the sheet answers the key it advertises. The chart is a pushScreen over this
  // modal, and a live Swarm run has no chart row to promise.
  onKey(ev, ctx) {
    if (photo || ev.repeat || isConfirmOpen() || pauseRootEl?.inert || isTextEntryTarget(ev.target)) return false;
    // Pilot Tree (T): the row's printed keycap; opens the screen the row pushes. The row is on the
    // sheet in a Swarm run too (read-only), so this is not gated to Adventure.
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && mapKeyMatches(ev, BINDINGS.techTree)) {
      nav(ctx, 'pushScreen', 'pilotTree');
      return true;
    }
    if (pauseSurvivalRunActive(ctx && ctx.state)) return false;
    const mapAction = pauseMapAction(ctx && ctx.state);
    if (!mapAction) return false;
    if (!mapKeyMatches(ev, BINDINGS.localmap) && !mapKeyMatches(ev, BINDINGS.starmap)) return false;
    openPauseMapReview(ctx, mapAction);
    return true;
  },
};
