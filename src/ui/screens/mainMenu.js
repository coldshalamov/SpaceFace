// Main Menu / title screen (ARCHITECTURE §1.3 step 6, §5; design/specs/09).
// Field Hardware POSTER: uiStage `title-field` (Hitch on the dusk pad) plus produced kit
// hardware — logotype, legend rail, selected-row plate, status strip, build light.
// This file owns no CSS. Continue is enabled iff a save exists, shows the exact latest slot
// metadata, and loads that displayed slot so players trust resume before committing to a load.
import { PITCH_LINE } from '../../data/swarmSentence.js';
import { KILN_DARE_LINES } from '../../data/swarmDares.js';
import { createTitleFrame } from '../views/menuFrames.js';
import { injectDeckplate } from '../deckplate/index.js';
import { CREDITS } from '../../data/credits.js';
import { NEW_GAME } from '../../data/newGameDefaults.js';
import { shipDisplayName } from '../../data/ships.js';
import { requestCodexTab } from '../codexRequests.js';
import { coreText } from '../localizedCoreCopy.js';
import { canQuit, requestQuit } from '../quitGame.js';
import { el, words, settle, stamp, reducedMotion, cue, bindFocusLadder } from '../kit/index.js';
import { earlierSaveLine, selectLatestOccupiedSlot } from '../../save/saveSlotIdentity.js';
import { isTitleSaveReadFailure, saveErrorText } from '../saveFeedback.js';
import { injectOrreryScreens } from '../orrery/screenLayouts.js';
import { isPhoneLayout } from '../phoneLayout.js';
import { warmPlace } from '../placeBackdrop.js';
import { injectTitleDoorsLayouts } from '../orrery/titleDoorsLayouts.js';
import { playerFacingObjectiveSummary } from '../objectiveSummary.js';
import { SF_DEV, devSurfacesOpen } from '../../core/devMode.js';
import { confirm, isConfirmOpen } from '../confirm.js';
import { installCarriedConfirmFence } from '../../core/inputCapture.js';
import {
  applyLeftoverVersionText,
  leftoverBuildToken,
  leftoverVersionDisplay,
  leftoverVersionLabel,
  leftoverVersionToken,
  loadLeftoverVersionPayload,
  paintLeftoverVersion,
  resetLeftoverVersionCache,
} from '../releaseIdentity.js';
import { bootMark } from '../../core/bootTimeline.js';
import { AUTO_SLOTS, onCampaignChange, slotName } from '../../save/saveSlots.js';
import { requestUiFrame, cancelUiFrame, onUiFrame } from '../uiFrameClock.js';

export {
  applyLeftoverVersionText,
  leftoverBuildToken,
  leftoverVersionDisplay,
  leftoverVersionLabel,
  leftoverVersionToken,
  loadLeftoverVersionPayload,
  paintLeftoverVersion,
  resetLeftoverVersionCache,
} from '../releaseIdentity.js';


/** The manager keeps exactly one screen on top; anything else means this menu is not current. */
function menuIsCurrent(ctx) {
  const mgr = getManager(ctx);
  if (!mgr || typeof mgr.top !== 'function') return true;
  return mgr.top() === 'mainMenu';
}

// spec2/03 §3: the still begins its slow drift after this much idle time. Input re-arms the window.

// The three title doors the dwell runner prepares for: the data-action of a door button names one.
function titleDoorForAction(action) {
  if (action === 'continue') return 'continue';
  if (action === 'swarm' || action === 'swarmSetup' || action === 'crucible') return 'swarm';
  if (action === 'newGame') return 'adventure';
  return null;
}

function getManager(ctx) {
  if (ctx && ctx.screenManager) return ctx.screenManager;
  if (ctx && ctx.screens && ctx.screens.pushScreen) return ctx.screens;
  const ui = ctx && ctx.registry && ctx.registry.get && ctx.registry.get('ui');
  if (ui && ui.screenManager) return ui.screenManager;
  if (ui && ui.manager) return ui.manager;
  return null;
}
// The screen is registered with the manager and can be pushed this instant.
function screenRegistered(ctx, id) {
  const mgr = getManager(ctx);
  return !!(!mgr || typeof mgr.hasScreen !== 'function' || mgr.hasScreen(id));
}
// A door is live (not dimmed) when its screen is registered, or while the game graph is still streaming in
// behind the title (ctx.gameStreaming, set by titleEntry.js and cleared by uiRoot once the screens are
// registered): the title's doors are alive on the first frame, and a press raises the loading veil and opens
// the screen the moment it registers.
function screenReady(ctx, id) {
  return screenRegistered(ctx, id) || !!(ctx && ctx.gameStreaming === true);
}
// aria-disabled only (kit spec 6.5): the word stays in the DOM flow and clickable so a refused pick
// sounds deny; the legacy button:disabled opacity never applies to a word.
function setDisabled(button, disabled, title) {
  if (!button) return;
  if (disabled) button.setAttribute('aria-disabled', 'true');
  else button.removeAttribute('aria-disabled');
  button.title = title || '';
}
function isDisabled(button) { return button.getAttribute('aria-disabled') === 'true'; }
// A door whose screen has not registered yet is LOADING, which is not the same as disabled: it is dimmed
// and its line says so (titleDoorsLayouts.js), the pointer gets no lift or press, but it stays a real
// stop and a real click, so pressing it takes the honest path (pushWhenReady raises the loading screen
// and opens the screen the moment it registers). aria-disabled is for a word that cannot act at all.
const LOADING_LINE = 'Loading…';
function isLoading(button) { return !!button && button.getAttribute('data-loading') === '1'; }
function setLoading(button, loading, label) {
  if (!button || isLoading(button) === loading) return;
  const line = button.querySelector('.of-door__line');
  if (loading) {
    button.setAttribute('data-loading', '1');
    button.setAttribute('aria-busy', 'true');
    button.title = label + ' is still loading';
    if (line) { button.setAttribute('data-idle-line', line.textContent); line.textContent = LOADING_LINE; }
  } else {
    button.removeAttribute('data-loading');
    button.removeAttribute('aria-busy');
    button.title = '';
    if (line) { line.textContent = button.getAttribute('data-idle-line') || ''; button.removeAttribute('data-idle-line'); }
  }
}
function setScreenButtonReady(button, ctx, id, label) {
  if (!button) return;
  button.removeAttribute('aria-disabled');
  setLoading(button, !screenReady(ctx, id), label);
}
let pendingScreenWait = null;
function cancelPendingScreenWait(ctx) {
  if (!pendingScreenWait) return;
  const active = pendingScreenWait;
  pendingScreenWait = null;
  if (active.off) { active.off(); active.off = null; }
  if (active.overlayShown && ctx && ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('ui:screenLoadingDone', {});
  }
}
function pushWhenReady(ctx, id, label) {
  cancelPendingScreenWait(ctx);
  if (screenRegistered(ctx, id)) {
    nav(ctx, 'pushScreen', id);
    return;
  }
  // Never drop the player into a dead menu or blank HUD while a deferred screen registers:
  // raise the real loading screen and open the screen the
  // moment registration lands.
  const bus = ctx && ctx.bus && typeof ctx.bus.emit === 'function' ? ctx.bus : null;
  if (bus) {
    bus.emit('game:loadingProgress', {
      id: 'opening-screen',
      progress: 0.35,
      label: id === 'newGame' ? 'Starting a new game.' : 'Opening ' + label + '.',
      reset: true,
    });
  }
  const wait = { off: null, startedAt: NaN, overlayShown: !!bus };
  pendingScreenWait = wait;
  const finish = (openNow) => {
    if (pendingScreenWait !== wait) return;
    pendingScreenWait = null;
    if (wait.off) { wait.off(); wait.off = null; }
    if (openNow) { bootMark('door-screen-open', id); nav(ctx, 'pushScreen', id); }
    if (bus) bus.emit('ui:screenLoadingDone', {});
    if (!openNow && refs && refs.status) {
      refs.status.textContent = label + ' is still loading — try again in a moment.';
    }
  };
  // One frame clock (FRAME-LOOP-1): the wait rides the UI frame clock, checked once per presented
  // frame, instead of a private 50 ms timer. It opens the screen on the first frame after it registers.
  wait.off = onUiFrame((now) => {
    if (pendingScreenWait !== wait) return false;
    if (ctx && ctx.state && ctx.state.mode !== 'menu') { finish(false); return false; }
    if (screenRegistered(ctx, id)) { finish(true); return false; }
    // The ten-second patience only starts once the game graph has finished streaming: before that the
    // press is waiting on the stream, not on a screen that failed to register.
    if (ctx && ctx.gameStreaming === true) return true;
    if (!Number.isFinite(wait.startedAt)) wait.startedAt = now;
    if (now - wait.startedAt >= 10000) { finish(false); return false; }
    return true;
  });
}
function nav(ctx, method, arg) {
  const mgr = getManager(ctx);
  if (mgr && typeof mgr[method] === 'function') { mgr[method](arg); return; }
  ctx.bus.emit('ui:' + method, { id: arg });
}


export function presentTitleContinueLoadFailure(target, payload) {
  if (!target || !isTitleSaveReadFailure(payload)) return false;
  target.setAttribute('role', 'alert');
  target.setAttribute('aria-live', 'assertive');
  target.setAttribute('aria-atomic', 'true');
  target.textContent = saveErrorText(payload);
  return true;
}

export function clearTitleContinueLoadFailure(target) {
  if (!target) return;
  target.removeAttribute('role');
  target.removeAttribute('aria-live');
  target.removeAttribute('aria-atomic');
}

/**
 * Clear the title-owned Continue failure presentation when the player retries or leaves the
 * title. The save event stream also contains routine write/index updates, so this state must not
 * be inferred from whichever text a normal render most recently wrote.
 */
export function clearTitleContinueLoadFailureState(currentRefs) {
  if (!currentRefs) return;
  currentRefs.titleContinueFailure = null;
  clearTitleContinueLoadFailure(currentRefs.saveSummary);
  clearTitleContinueLoadFailure(currentRefs.status);
}

/** Reapply a classified Continue failure after a routine title render rewrites its copy. */
export function reapplyTitleContinueLoadFailure(currentRefs) {
  const payload = currentRefs && currentRefs.titleContinueFailure;
  if (!payload) return false;
  const target = currentRefs.status || currentRefs.saveSummary;
  return presentTitleContinueLoadFailure(target, payload);
}

export function handleTitleContinueLoadFailure(ctx, currentRefs, payload) {
  const mgr = getManager(ctx);
  if (mgr && typeof mgr.top === 'function' && mgr.top() !== 'mainMenu') return false;
  // The Continue note is intentionally clipped by the desktop arc rail. The title eyebrow is the
  // existing visible ORRERY status line, so a failed Continue stays in the title composition rather
  // than disappearing into an accessibility-only note or relying on a transient global toast.
  const target = currentRefs && (currentRefs.status || currentRefs.saveSummary);
  const presented = presentTitleContinueLoadFailure(target, payload);
  if (presented && currentRefs) currentRefs.titleContinueFailure = { ...payload };
  return presented;
}

function latestSave(slots) {
  const slot = selectLatestOccupiedSlot(slots);
  if (!slot || !slots || !slots[slot]) return null;
  return { slot, meta: slots[slot] };
}

function slotLabel(id) {
  id = slotName(id);
  if (AUTO_SLOTS.includes(id)) return 'Autosave';
  if (id === 'quick' || id === 'autosave' || id === 'auto') return id.charAt(0).toUpperCase() + id.slice(1);
  return 'Slot ' + id;
}

function fmtPlaytime(playtimeS) {
  const s = Number(playtimeS);
  if (!Number.isFinite(s) || s < 0) return '';
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? (h + 'h ' + (m % 60) + 'm played') : (m + 'm played');
}

function fmtCredits(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return Math.round(n).toLocaleString('en-US') + ' cr';
}

function saveSummaryText(slot, meta) {
  if (meta?.reason === 'newer_version') return 'This save is from a newer version of SpaceFace';
  // Scan order: which save, how fresh, where, who, what next. ' · ' separators (house style)
  // instead of hyphens so save fields never read as one hyphenated run-on.
  const parts = [slotLabel(slot)];
  const when = meta && (meta.savedAt || meta.lastSavedAt);
  if (when) {
    const d = new Date(when);
    if (Number.isFinite(d.getTime())) parts.push('saved ' + d.toLocaleString());
  }
  if (meta && meta.recoveryAvailable) parts.push('Recovery copy');
  if (meta && meta.sectorName) parts.push(meta.sectorName);
  if (meta && meta.shipName) parts.push(shipDisplayName(meta.shipName));
  const objective = objectiveSummaryText(meta);
  if (objective) parts.push(objective);
  const playtime = fmtPlaytime(meta && meta.playtimeS);
  if (playtime) parts.push(playtime);
  const credits = fmtCredits(meta && meta.credits);
  if (credits) parts.push(credits);
  return parts.filter(Boolean).join(' · ');
}

function objectiveSummaryText(meta) {
  if (!meta) return '';
  const raw = meta.objectiveSummary || meta.navObjectiveSummary || meta.missionSummary || meta.storySummary || '';
  return playerFacingObjectiveSummary(raw, meta.sampleRecovered === true);
}

let refs = null;

/** WEB-FIRST-RUN-1: the title's own Full screen word and its F11 hint. Never forced — this only
 *  answers a click or an F11 press, the way the browser's own full-screen command does. */
export function toggleFullscreen(host = globalThis) {
  try {
    const doc = host.document;
    if (!doc) return false;
    if (doc.fullscreenElement) {
      const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
      if (typeof exit !== 'function') return false;
      Promise.resolve(exit.call(doc)).catch(() => {});
      return true;
    }
    const el = doc.documentElement;
    if (!el) return false;
    const request = el.requestFullscreen || el.webkitRequestFullscreen;
    if (typeof request !== 'function') return false;
    Promise.resolve(request.call(el)).catch(() => {});
    return true;
  } catch (_) { return false; }
}

/** The door that holds focus on arrival: Continue when a save exists, else the Swarm door — the
 *  first step into a run for a stranger: choose a ship and its opening equipment. */
export function titlePrimaryAction(hasSave) {
  return hasSave ? 'continue' : 'swarm';
}

/** The Load door follows ANY save that exists, however young: Continue wants real progress, but a
 *  player who saved a moment after starting must still be able to load it. */
export function titleLoadAvailable(scannedLatest) {
  return !!scannedLatest;
}

/** A title word is on screen and live, or absent — never a greyed word, never a hidden one that still
 *  answers. Absent is hidden, disabled and out of the focus order, so no Tab, arrow, pad press or
 *  stray click lands on a door that is not there; the button stays in the DOM, so the verb order and
 *  its hooks are unchanged. Present clears all three (the roving focus sets its tab stop). */
function setTitleVerbPresent(b, present) {
  if (!b) return;
  const li = typeof b.closest === 'function' ? b.closest('li') : null;
  if (li) li.hidden = !present;
  b.disabled = !present;
  setDisabled(b, !present, '');
  if (!present) b.tabIndex = -1;
}

/** Load is live (a save exists) or absent. */
function showTitleLoad(r, show) {
  setTitleVerbPresent(r && r.bLoad, show);
}


/**
 * TITLE-02 — the title is two doors, the two ways to play, and nothing that reads as unfinished
 * (design/overhaul/08_INTERFACE.md §2, ledger A3/A11/A12). Each door says what it is in one line;
 * the button's accessible name stays the core copy (Swarm / New Game / Continue) so every route,
 * probe and screen reader that looks for those words still finds them.
 */
export const TITLE_DOORS = Object.freeze({
  swarm: Object.freeze({ kicker: 'Madame Kiln presents', name: 'Swarm', line: "You're out on bail. Kiln holds the deposit.", go: 'Play Swarm' }),
  adventure: Object.freeze({ kicker: 'Open world', name: 'Adventure', line: 'Work, build and fight in a living system.', go: 'New adventure', goSaved: 'Continue' }),
});

/** The one line under the name. */
export const TITLE_STRAPLINE = PITCH_LINE;

/** Continue names the newest saved slot, including a newly saved adventure. */
export function latestContinueSave(slots) {
  return latestSave(slots);
}

/** Swarm's best round on the door face, reread from the settled record each time the title
 *  shows, so a best set on the last run is standing there right after Run Over. Blank when
 *  no run has been played. The records store loads after the title is up; failures stay blank. */
function refreshSwarmBestBadge(button) {
  if (!button || typeof button.querySelector !== 'function') return;
  import('../../systems/survivalRecords.js').then((m) => {
    const profile = m.loadCrucibleMeta();
    const life = profile?.records?.lifetime;
    const status = button.querySelector('.of-door__status');
    const summary = life?.runs > 0
      ? `Best round ${life.deepestWave || 0} · Best combo ${life.bestCombo || 0} · Best build ${life.bestBuild || '—'} · Runs ${life.runs}`
      : '';
    if (status) status.textContent = summary;
    button.setAttribute('aria-label', `Swarm — choose ship and equipment${summary ? `. ${summary}` : ''}`);
  }).catch(() => {});
}

/** The Continue door's own line: the ship, the place, the round, the time played and the purse —
 *  what is in the save, from its header summary when the writer stamped one. */
function continueDoorLine(meta) {
  if (!meta) return '';
  if (meta.integrity === 'recovery') return earlierSaveLine(meta, shipDisplayName);
  const parts = [];
  if (meta.shipName) parts.push(shipDisplayName(meta.shipName));
  if (meta.sectorName) parts.push(meta.sectorName);
  const head = meta.summary && typeof meta.summary === 'object' ? meta.summary : null;
  const round = head && Number.isInteger(head.round) ? head.round
    : (Number.isInteger(meta.round) ? meta.round : null);
  if (round != null) parts.push('Round ' + round);
  const playtime = fmtPlaytime(meta.playtimeS);
  if (playtime) parts.push(playtime);
  const credits = fmtCredits(head && Number.isFinite(head.credits) ? head.credits : meta.credits);
  if (credits) parts.push(credits);
  return parts.join(' · ') || 'Pick up where you left off';
}

/** The nearest usable title control in an arrow's direction (the doors are a grid, not a column). */
function titleSpatialTarget(items, active, key) {
  if (!active || typeof active.getBoundingClientRect !== 'function') return null;
  const o = active.getBoundingClientRect();
  const ox = o.left + o.width / 2; const oy = o.top + o.height / 2;
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const sign = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
  let best = null; let bestScore = Infinity;
  for (const c of items) {
    if (c === active) continue;
    const r = c.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    const dx = r.left + r.width / 2 - ox; const dy = r.top + r.height / 2 - oy;
    const primary = (horizontal ? dx : dy) * sign;
    if (primary <= 1) continue;
    const score = primary + Math.abs(horizontal ? dy : dx) * 2.35;
    if (score < bestScore) { best = c; bestScore = score; }
  }
  return best;
}

/** The verbs' reading order. */
/**
 * SEED-ST-01 — the mode verbs say what they open. A sighted stranger never sees an aria-label,
 * so each non-primary verb carries the same gloss as a visible sub line. The wording is the
 * aria copy where one existed; Crucible and Archive had none and say what the code comment
 * already promised ("the scored ten-wave Survival run", "the authored intro cinematics").
 */
export const MENU_MODE_GLOSSES = Object.freeze({
  swarm: 'Quick fights. Rope, throw, survive.',
  crucible: 'Short scored fights',
  archive: 'Watch the intro stories',
  circuits: 'Timed obstacle runs',
  sandbox: 'Fly free, no fight',
  physics: 'Fly the orbit challenges',
});

/** TITLE-01: the Adventure door's line (the glosses above are the secondary verbs'). */
const ADVENTURE_DOOR_GLOSS = 'Your ship, the Helios harbor';

export function titleVerbOrder() {
  return ['swarm', 'continue', 'newGame', 'load', 'settings', 'help', 'quit'];
}

/** A stop is a word that can be pressed: not disabled, not aria-disabled. A loading door IS a stop (its
 *  press is honest, see setLoading); it is just not LIVE (see titleVerbLive). */
function titleVerbUsable(b) {
  return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true';
}
/** A live word: a stop whose screen is registered. The first of these takes focus when the title shows. */
function titleVerbLive(b) { return titleVerbUsable(b) && !isLoading(b); }

async function offerCrashNote(owner, screen) {
  const shell = globalThis.window?.spacefaceShell;
  if (!shell?.crashNoteStatus) return;
  try {
    if (!(await shell.crashNoteStatus())?.pending || refs !== owner) return;
  } catch { return; }
  const row = el('div', 'of-title-stopped');
  const words = el('span', '', 'The game stopped last time.');
  row.appendChild(words);
  let busy = false;
  function button(action, label) {
    const b = el('button', 'dp-menu__item dp-menu__item--fine', label);
    b.type = 'button';
    b.dataset.action = 'report-' + action;
    b.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      cue('confirm');
      let result;
      try { result = await shell.crashNote(action); } catch { /* leave the offer open */ }
      busy = false;
      if (refs !== owner || result?.canceled) return;
      if (!result?.ok) {
        words.textContent = 'Report unavailable. Try again.';
        return;
      }
      if (action === 'save') {
        words.textContent = 'Saved. Send it to whoever gave you the game.';
        row.replaceChildren(words);
      } else row.remove();
      owner.bSaveReport = owner.bDismissReport = null;
      if (screen._shown) screen._currentTarget()?.focus();
    });
    row.appendChild(b);
    return b;
  }
  owner.bSaveReport = button('save', 'Save report');
  owner.bDismissReport = button('dismiss', 'Dismiss');
  owner.root.insertBefore(row, owner.version);
}

/** THE one ordered ladder of the title, in reading order: the doors, the small row, the lab row (dev
 *  only), the fine line — every word on screen, each once. Tab, Shift+Tab and the arrow keys all move
 *  along this one list. A hidden Continue is not on screen, so it is not in the ladder; neither is a
 *  word that cannot act. */
function titleTabLadder(r) {
  if (!r || !r.list) return [];
  const groups = [r.list, r.root && r.root.querySelector('.of-title-aside')].filter(Boolean);
  const out = [];
  for (const g of groups) for (const b of g.querySelectorAll('button[data-action]')) out.push(b);
  out.push(r.bSaveReport, r.bDismissReport, r.bFullscreen, r.bCredits, r.bAchievements);
  const seen = new Set();
  return out.filter((b) => {
    if (!b || seen.has(b) || !titleVerbUsable(b)) return false;
    seen.add(b);
    return typeof b.getClientRects === 'function' && b.getClientRects().length > 0;
  });
}
/**
 * The wager popup, shown by the Crucible setup screen's Launch right before the drop-in:
 * the Threat wager as a row of toggles, an empty wager slot (the Kiln fills it later), and
 * one confirm key that flies. It is the shared confirm dialog with a custom body, so the
 * keyboard, the mouse, touch and the controller (A / D-pad / B) all drive it the way they
 * drive every other dialog. Seeded with the setup screen's own Threat picks, so the popup
 * shows what is already chosen and can only change it. Resolves `{ play, threats }` or null
 * (Back / Esc / B — stay on the setup screen).
 */
export function openSwarmRunCard(threatRows, initialPicks = [], dares = []) {
  let dareId = null;
  const offeredRows = (threatRows || []).filter((r) => r && r.offered !== false);
  const seeded = new Set(Array.isArray(initialPicks) ? initialPicks : []);
  const picks = new Set(offeredRows.filter((r) => seeded.has(r.id)).map((r) => r.id));
  const render = (close) => {
    const wrap = el('div', 'sf-swarm-card__body');
    const row = el('div', 'sf-swarm-card__threats');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Threats');
    for (const threat of offeredRows) {
      const chip = el('button', 'sf-confirm__key sf-swarm-card__threat');
      const head = el('span', 'sf-swarm-card__threat-head', threat.name);
      const sub = el('span', 'sf-swarm-card__threat-sub', threat.blurb);
      chip.append(head, sub);
      chip.type = 'button';
      chip.dataset.threat = threat.id;
      chip.setAttribute('role', 'checkbox');
      chip.setAttribute('aria-checked', picks.has(threat.id) ? 'true' : 'false');
      // Both spans already supply the accessible name.
      chip.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (picks.has(threat.id)) picks.delete(threat.id); else picks.add(threat.id);
        chip.setAttribute('aria-checked', picks.has(threat.id) ? 'true' : 'false');
        cue('confirm');
      });
      row.appendChild(chip);
    }
    wrap.appendChild(row);
    if (dares.length) wrap.appendChild(dareSlip(dares, (id) => { dareId = id; }));
    return wrap;
  };
  return confirm({
    title: 'Raise the stakes?',
    body: 'Choose harder rules. Bonuses stack. Leave all off for a normal run.',
    confirmLabel: 'Fly',
    cancelLabel: 'Back',
    cancelValue: null,
    dismissValue: null,
    render,
  }).then((answer) => (answer === true
    ? { play: true, threats: Array.from(picks), ...(dareId ? { dareId } : {}) }
    : answer || null));
}

/** Madame Kiln's dare slip: take one of hers, or none (the second press puts it back). */
function dareSlip(dares, choose) {
  const wrap = el('div', 'sf-swarm-card__dares');
  wrap.append(el('p', 'sf-swarm-card__threat-sub', `Madame Kiln: ${KILN_DARE_LINES.slip}`));
  const row = el('div', 'sf-swarm-card__threats');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Kiln’s dares');
  let picked = null;
  const chips = dares.map((dare) => {
    const chip = el('button', 'sf-confirm__key sf-swarm-card__threat');
    chip.append(el('span', 'sf-swarm-card__threat-head', dare.line),
      el('span', 'sf-swarm-card__threat-sub', `Round ${dare.wonAt} pays: ${dare.mark}`));
    chip.type = 'button';
    chip.dataset.dare = dare.id;
    chip.setAttribute('role', 'checkbox');
    chip.setAttribute('aria-checked', 'false');
    chip.addEventListener('click', (ev) => {
      ev.stopPropagation();
      picked = picked === dare.id ? null : dare.id;
      for (const other of chips) other.setAttribute('aria-checked', other.dataset.dare === picked ? 'true' : 'false');
      choose(picked);
      cue('confirm');
    });
    row.appendChild(chip);
    return chip;
  });
  wrap.appendChild(row);
  return wrap;
}

export const mainMenuScreen = {
  id: 'mainMenu',

  // The title's picture is the authored plate ("Field at dusk"): no 3D stage is requested for it,
  // so nothing builds or draws a scene under the menu. The Foundry and everything a run will show
  // is prepared by the title dwell runner (src/render/titleDwellRunner.js) or behind the veil.

  mount(rootEl, ctx) {
    injectDeckplate();   // the title can mount before the HUD that otherwise injects the system
    rootEl.innerHTML = '';
    // No `k-screen`: the frame IS the screen now (dp-frame--screen), and leaving the kit's grid
    // class on the root would put `#screens .of-title.k-screen` back in the cascade against it.
    rootEl.classList.add('screen');
    rootEl.dataset.screen = 'mainMenu';
    rootEl.dataset.activeSurface = 'title';
    // No stage owns this screen's picture any more: the plate is the final image from the first frame.
    rootEl.dataset.kStage = 'plate';
    rootEl.dataset.kReady = '1';

    const { backdrop, title, stage, status } = createTitleFrame(rootEl);
    backdrop.appendChild(el('span', 'of-hangar-light'));
    // The eyebrow's standing line (the localized contract line). The gloss writer below restores
    // exactly this when no verb is awake, and _render may replace it with the Continue summary.
    // TITLE-01: no tech words on the way in. The standing line is empty; a save's Continue summary and a
    // load failure still write here.
    status.textContent = '';
    this._statusDefault = status.textContent;
    // The pitch, once, under the name: what kind of game this is before a stranger picks a door.
    const logotype = title.querySelector('.dp-logotype');
    if (logotype && logotype.parentNode) {
      const strap = el('p', 'of-title-strap', TITLE_STRAPLINE);
      logotype.parentNode.insertBefore(strap, logotype.nextSibling);
    }

    // The words. Visible words follow the sheet; the accessible names keep the game's core copy
    // (coreText) so every route that finds "New Game" / "Continue" / "Quit Game" still does.
    // THE COLUMN IS FIVE VERBS, and one of them is the reason a stranger opened the game. Until
    // 2026-09-22 it was eight words at identical weight, so NEW GAME weighed exactly as much as
    // SANDBOX and the screen had made no decision. Everything that is a REFERENCE rather than a way
    // into the game moved to the footer line with Credits and Achievements; what is left is play,
    // resume, the other mode, the settings, and the way out.
    //
    // `primary` is resolved after the save scan (_applySave): Continue when there is something to
    // continue, New Game when there is not. Marking it here would light a dead verb on first paint.
    // titleVerbOrder owns the reading order.
    const labels = {
      newGame: coreText('newGame'),
      continue: coreText('continue'),
      load: 'Load',
      swarm: 'Swarm',
      settings: coreText('settings'),
      help: 'Help',
      quit: 'Quit',
    };
    const items = titleVerbOrder().map((action) => ({
      action,
      label: labels[action],
      containedNote: ['continue', 'newGame', 'swarm'].includes(action),
      ...(action === 'continue' ? { sub: 'Checking saves…', current: true } : {}),
      ...(MENU_MODE_GLOSSES[action] ? { sub: MENU_MODE_GLOSSES[action] } : {}),
      ...(action === 'newGame' ? { sub: ADVENTURE_DOOR_GLOSS } : {}),
      ...(action === 'quit' ? { danger: true } : {}),
    }));
    // The decorative legend rail is gone (2026-09-22). It was a 64x787 nine-slice plate whose only
    // job was to stand beside the verbs; the bench measured it as painted and empty, and in the
    // picture it read as a black bar somebody forgot to fill. Every menu item now carries its own
    // lamp rail, which is the same piece of hardware doing the same job while also saying which
    // verb is awake. An ornament became an instrument. design/frontend/THE_BAR.md §3.
    // The POSTER variant: there is no hardware in front of a player looking at a title screen, so
    // a verb is a word of light rather than a machined plate with a lamp rail. Weight 0.05.
    const list = words(items, {
      ariaLabel: 'Title menu',
      system: 'light',
      onPick: (action) => this._pick(ctx, action === 'newGame' ? 'adventure' : action),
    });
    // Focus is a light source, not a ring: the focused word lights its neighbours and the rest of
    // the column recedes. This replaces the gold rectangle that read as a browser focus ring.
    stage.appendChild(list);
    // The door names and the row's words are stencil capitals by design (titleDoorsLayouts); the type
    // governor that calms sheet-forced capitals elsewhere on #screens leaves this column as written.
    stage.dataset.typeInk = 'keep';

    // The lab row (SF_DEV only): practice and test surfaces, not finished player modes. A player
    // build never builds the row at all — no hidden lab buttons in the title DOM. A dev build keeps
    // it hidden until the dev switch asks (devSurfacesOpen: ?titleLab=1). "Archive" opens the Codex
    // on its Archive tab (the authored intro reels).
    let aside = null;
    if (SF_DEV) {
      const asideItems = [
        { action: 'swarmSetup', label: 'Customize Swarm', sub: MENU_MODE_GLOSSES.crucible },
        { action: 'archive', label: 'Archive', sub: MENU_MODE_GLOSSES.archive },
        { action: 'circuits', label: 'Circuits', sub: MENU_MODE_GLOSSES.circuits },
        { action: 'sandbox', label: 'Sandbox', sub: MENU_MODE_GLOSSES.sandbox },
        { action: 'physics', label: 'Physics challenges', sub: MENU_MODE_GLOSSES.physics },
      ];
      // The lab row sits under the small row in the same quiet substance.
      aside = words(asideItems, {
        ariaLabel: 'Practice and test modes',
        system: 'light',
        row: true,
        onPick: (action) => this._pick(ctx, action),
      });
      aside.classList.add('of-title-aside');
      const labOpen = devSurfacesOpen();
      aside.hidden = !labOpen;
      for (const li of aside.children) li.hidden = !labOpen;
      stage.appendChild(aside);
    }
    injectOrreryScreens();
    injectTitleDoorsLayouts();
    // TITLE-02: one composition at every size — two doors, a small row, the fine line.
    const phone = isPhoneLayout();
    rootEl.classList.add(phone ? 'orr-title--phone' : 'orr-title', 'orr-title--doors');
    const quitShown = canQuit();

    const byAction = (action) => stage.querySelector('[data-action="' + action + '"]');
    const bContinue = byAction('continue');
    const bNew = byAction('newGame');
    const bSwarm = byAction('swarm');
    const bSwarmSetup = byAction('swarmSetup');
    const bLoad = byAction('load');
    const bArchive = byAction('archive');
    const bHelp = byAction('help');
    const bCircuits = byAction('circuits');
    const bPhysics = byAction('physics');
    const bSettings = byAction('settings');
    const bSandbox = byAction('sandbox');
    const bQuit = byAction('quit');
    if (bNew) bNew.setAttribute('aria-label', 'Adventure');
    if (bContinue) bContinue.setAttribute('aria-label', coreText('continue'));
    if (bSwarm) bSwarm.setAttribute('aria-label', 'Swarm — choose ship and equipment');
    if (bSwarmSetup) bSwarmSetup.setAttribute('aria-label', 'Customize the Swarm run: ship, room, difficulty');
    if (bLoad) bLoad.setAttribute('aria-label', coreText('loadGame'));
    if (bArchive) bArchive.setAttribute('aria-label', coreText('signalArchive'));
    if (bQuit) bQuit.setAttribute('aria-label', coreText('quitGame'));
    if (bHelp) bHelp.setAttribute('aria-label', 'Help and controls');
    if (bSandbox) bSandbox.setAttribute('aria-label', 'Free flight sandbox');
    if (bPhysics) bPhysics.setAttribute('aria-label', 'Fly the orbit challenges');

    // Web build: no shell to quit, so no Quit verb (it stays in the DOM, absent like a Load with no
    // save, so the hooks and the verb order are unchanged).
    if (!quitShown) setTitleVerbPresent(bQuit, false);

    // The doors: each button IS a freight-bay door in the hangar wall — its lit threshold (the picture),
    // the door's name in the stencil, the kind of run, one line, and the verb it takes (shown on the
    // phone's row doors). The kit's note stays inside as the door's line (Continue's carries the save
    // summary hooks).
    const dressDoor = (button, door, go, art) => {
      if (!button) return null;
      const note = button.querySelector('.dp-lit__note, .dp-menu__note') || el('span', 'dp-lit__note', '');
      note.classList.add('of-door__line');
      button.textContent = '';
      button.classList.add('of-door');
      button.dataset.door = art;
      const pic = el('span', 'of-door__art');
      pic.setAttribute('aria-hidden', 'true');
      const air = el('span', 'of-door__air');
      if (art === 'swarm') air.appendChild(el('i'));
      pic.appendChild(air);
      const kicker = el('span', 'of-door__kicker', door.kicker);
      kicker.setAttribute('aria-hidden', 'true');
      const name = el('span', 'of-door__name', door.name);
      name.setAttribute('aria-hidden', 'true');
      const verb = el('span', 'of-door__go', go);
      verb.setAttribute('aria-hidden', 'true');
      // What the door knows about you: Swarm's best round, the save's bank. Empty until it has something.
      const status = el('span', 'of-door__status', '');
      status.setAttribute('aria-hidden', 'true');
      button.append(pic, kicker, name, note, status, verb);
      return note;
    };
    dressDoor(bSwarm, TITLE_DOORS.swarm, TITLE_DOORS.swarm.go, 'swarm');
    if (bSwarm) bSwarm.querySelector('.of-door__line').textContent = TITLE_DOORS.swarm.line;
    dressDoor(bNew, TITLE_DOORS.adventure, 'Choose adventure', 'adventure');
    if (bNew) bNew.querySelector('.of-door__line').textContent = TITLE_DOORS.adventure.line;
    // The save summary rides Continue's line. `.sf-menu-save-summary` / `has-save` are inert hooks
    // the boot and title-continue checks query.
    const saveSummary = dressDoor(bContinue, TITLE_DOORS.adventure, TITLE_DOORS.adventure.goSaved, 'adventure');
    saveSummary.classList.add('sf-menu-save-summary');
    // Swarm's best round, once a run has been played; onShow rereads it (refreshSwarmBestBadge).
    if (bSwarm) refreshSwarmBestBadge(bSwarm);
    // The art leans a few pixels away from the pointer over a lit door (a parallax of the picture only;
    // the card never moves). Reduced motion keeps it still.
    const bounds = new Map();
    const invalidate = () => bounds.clear();
    const lean = (ev) => {
      if (rootEl.dataset.titleLit !== 'motion' || reducedMotion()) return;
      const b = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('button.of-door') : null;
      if (!b || !stage.contains(b)) return;
      const r = bounds.get(b) || b.getBoundingClientRect();
      if (!r.width || !r.height) return;
      bounds.set(b, r);
      b.style.setProperty('--px', String(Math.max(-1, Math.min(1, ((ev.clientX - r.left) / r.width) * 2 - 1)).toFixed(3)));
      b.style.setProperty('--py', String(Math.max(-1, Math.min(1, ((ev.clientY - r.top) / r.height) * 2 - 1)).toFixed(3)));
    };
    // The runner owns hover timing. Focus and touch go straight to the same destination.
    const emitDoorIntent = (b, source) => {
      const door = titleDoorForAction(b && b.getAttribute('data-action'));
      if (!door || door === refs.lastIntentDoor) return;
      refs.lastIntentDoor = door;
      if (ctx && ctx.bus && typeof ctx.bus.emit === 'function') ctx.bus.emit('ui:titleDoorIntent', { door, source });
    };
    const setAwakeButton = (activeBtn) => {
      if (!refs || !refs.root) return;
      for (const b of refs.root.querySelectorAll('button[data-awake]')) {
        if (b !== activeBtn) b.removeAttribute('data-awake');
      }
      if (activeBtn && typeof activeBtn.setAttribute === 'function') {
        activeBtn.setAttribute('data-awake', '1');
      }
    };
    if (this._onRootFocusIn) rootEl.removeEventListener('focusin', this._onRootFocusIn);
    this._onRootFocusIn = (ev) => {
      if (!this._shown || !menuIsCurrent(ctx) || isConfirmOpen() || rootEl.inert) return;
      const b = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('button') : null;
      if (!b || !rootEl.contains(b)) return;
      if (!rootEl.dataset.titleLit) return;
      if (stage.contains(b) && titleVerbLive(b)) emitDoorIntent(b, 'focus');
      if (rootEl.dataset.titleLit) setAwakeButton(b);
    };
    const onPointerWake = (ev) => {
      if (!this._shown || !menuIsCurrent(ctx) || isConfirmOpen() || rootEl.inert) return;
      const b = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('button[data-action]') : null;
      if (!b || !stage.contains(b) || b === document.activeElement) return;
      // a door that is still loading gives the pointer no response (no lit edge, no stolen focus)
      if (!titleVerbLive(b)) return;
      emitDoorIntent(b, ev.pointerType === 'touch' ? 'focus' : 'hover');
      try { b.focus({ preventScroll: true }); } catch (_) { /* focus is best-effort */ }
    };
    const lightTitle = () => {
      rootEl.dataset.titleLit = this._stillTitle() ? 'still' : 'motion';
      rootEl.addEventListener('focusin', this._onRootFocusIn);
      stage.addEventListener('pointerover', onPointerWake);
      stage.addEventListener('pointerdown', onPointerWake);
      stage.addEventListener('pointermove', lean);
      window.addEventListener('resize', invalidate);
      rootEl.addEventListener('scroll', invalidate, true);
      return () => {
        delete rootEl.dataset.titleLit;
        rootEl.removeEventListener('focusin', this._onRootFocusIn);
        stage.removeEventListener('pointerover', onPointerWake);
        stage.removeEventListener('pointerdown', onPointerWake);
        stage.removeEventListener('pointermove', lean);
        window.removeEventListener('resize', invalidate);
        rootEl.removeEventListener('scroll', invalidate, true);
        invalidate();
        for (const b of [bSwarm, bNew]) {
          b.style.removeProperty?.('--px');
          b.style.removeProperty?.('--py');
        }
      };
    };
    // ONE focus ladder (titleTabLadder): Tab and Shift+Tab step along it (the kit's bindFocusLadder), and
    // the arrow keys and the D-pad are the spatial accelerator over the SAME list (Left/Right between the
    // doors and along the row, Up/Down between the doors, the row and the fine line). The kit's per-group
    // roving never moves focus here: these capture handlers take every one of those keys first. They live
    // on rootEl (never stage) because the fine line is rootEl's own child, not stage's. rootEl survives
    // remounts, so the previous bindings are removed before this mount adds its own, and dispose takes
    // them down for good. stopPropagation keeps the screen manager's document-level focus trap from
    // seeing the move and wrapping it.
    if (this._onLadderKey) rootEl.removeEventListener('keydown', this._onLadderKey, true);
    if (this._tabLadder) this._tabLadder.dispose();
    const ladderActive = () => !!(this._shown && menuIsCurrent(ctx) && !isConfirmOpen() && !rootEl.inert);
    this._tabLadder = bindFocusLadder(rootEl, {
      stops: () => titleTabLadder(refs),
      isUsable: titleVerbUsable,
      enabled: ladderActive,
      capture: true,
      focusOptions: { preventScroll: true },
      onMove: () => cue('move'),
    });
    this._onLadderKey = (ev) => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey || !refs || !ladderActive()) return;
      if (ev.repeat && (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar')) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      if (ev.key === 'Home' || ev.key === 'End') {
        const ladder = titleTabLadder(refs);
        if (!ladder.length) return;
        const target = ev.key === 'Home' ? ladder[0] : ladder[ladder.length - 1];
        ev.preventDefault();
        ev.stopPropagation();
        if (target && target !== document.activeElement) {
          try { target.focus({ preventScroll: true }); } catch (_) { target.focus(); }
          cue('move');
        }
        return;
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) return;
      const ladder = titleTabLadder(refs);
      const active = document.activeElement;
      if (!ladder.includes(active)) return;
      const next = titleSpatialTarget(ladder, active, ev.key);
      ev.preventDefault();
      ev.stopPropagation();
      if (!next) return;
      try { next.focus({ preventScroll: true }); } catch (_) { next.focus(); }
      cue('move');
    };
    rootEl.addEventListener('keydown', this._onLadderKey, true);

    // The fine line: "SpaceFace v0.0.0 · " then the Credits word (Task B §1.6). The version text
    // lives in its own span so _loadVersion can rewrite it without touching the word.
    const version = el('footer', 'dp-frame__foot dp-etch');
    version.dataset.role = 'version';
    // WEB-FIRST-RUN-1: a browser visitor can ask for the full frame from the title, with the
    // browser's own shortcut printed beside it. Never forced; a click or F11 is the only trigger.
    const bFullscreen = el('button', 'dp-menu__item dp-menu__item--fine of-title-fs', 'Full screen');
    bFullscreen.type = 'button';
    bFullscreen.dataset.action = 'fullscreen';
    bFullscreen.setAttribute('aria-label', 'Full screen, F11');
    bFullscreen.setAttribute('aria-pressed', 'false');
    const fsKey = el('kbd', 'of-title-fs__key', 'F11');
    fsKey.setAttribute('aria-hidden', 'true');
    bFullscreen.appendChild(fsKey);
    bFullscreen.addEventListener('click', () => { cue('confirm'); toggleFullscreen(); });
    version.appendChild(bFullscreen);
    const fsDot = el('span', 'of-title-foot__dot', '·');
    fsDot.setAttribute('aria-hidden', 'true');
    version.appendChild(fsDot);
    if (this._onFullscreenKey) window.removeEventListener('keydown', this._onFullscreenKey, true);
    this._onFullscreenKey = (ev) => {
      if (ev.key !== 'F11' || ev.repeat || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      if (!this._shown || !menuIsCurrent(ctx) || isConfirmOpen() || (refs && refs.root && refs.root.inert)) return;
      // The desktop shell owns F11 itself (a native window command); only the browser tab needs
      // the page-level shortcut that matches the hint on the button.
      try {
        if (window.spacefaceShell || /\bElectron\/\d/i.test(String(navigator.userAgent || ''))) return;
      } catch (_) { return; }
      ev.preventDefault();
      toggleFullscreen();
    };
    window.addEventListener('keydown', this._onFullscreenKey, true);
    if (this._onFullscreenChange) document.removeEventListener('fullscreenchange', this._onFullscreenChange);
    this._onFullscreenChange = () => {
      if (!refs || !refs.bFullscreen) return;
      const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
      refs.bFullscreen.setAttribute('aria-pressed', on ? 'true' : 'false');
      refs.bFullscreen.title = on ? 'Leave full screen (F11)' : 'Full screen (F11)';
    };
    document.addEventListener('fullscreenchange', this._onFullscreenChange);
    // The two quiet words first (Credits · Achievements), then the build string set apart at the
    // far end: a version jammed against the links read as one run-on line ("BETA.1 · CREDITS").
    const bCredits = el('button', 'dp-menu__item dp-menu__item--fine', 'Credits');
    bCredits.type = 'button';
    bCredits.dataset.action = 'credits';
    bCredits.addEventListener('click', () => { cue('confirm'); this._pick(ctx, 'credits'); });
    version.appendChild(bCredits);
    // PQ-033.03: Achievements rides the same fine line as Credits — a quiet word, not a menu row.
    const dot = el('span', 'of-title-foot__dot', '·');
    dot.setAttribute('aria-hidden', 'true');
    version.appendChild(dot);
    const bAchievements = el('button', 'dp-menu__item dp-menu__item--fine', 'Achievements');
    bAchievements.type = 'button';
    bAchievements.dataset.action = 'achievements';
    bAchievements.addEventListener('click', () => { cue('confirm'); this._pick(ctx, 'achievements'); });
    version.appendChild(bAchievements);
    const build = el('span', 'of-title-build');
    // The build light: the produced `light.dot.good.on` render, the frame's own corner detail.
    // Decorative — the build string beside it is the information.
    const buildLight = el('span', 'dp-led');
    buildLight.dataset.colour = 'good';
    buildLight.setAttribute('aria-hidden', 'true');
    build.appendChild(buildLight);
    const versionText = el('span', '', leftoverVersionDisplay(CREDITS));
    // The full identity stays one hover away for a bug report, off the wall (section 4.15).
    versionText.title = leftoverVersionLabel(CREDITS);
    build.appendChild(versionText);
    version.appendChild(build);
    rootEl.appendChild(version);

    refs = {
      lightTitle, root: rootEl, backdrop, title, stage, aside, list, version, versionText, bCredits, bAchievements, bFullscreen, saveSummary, status,
      bNew, bContinue, bSwarm, bSwarmSetup, bLoad, bSettings, bSandbox, bQuit, bArchive, bCircuits, bHelp, bPhysics,
      titleContinueFailure: null,
      buttons: [bContinue, bSwarm, bSwarmSetup, bNew, bLoad, bHelp, bArchive, bCircuits, bPhysics, bSettings, bSandbox, bQuit].filter(Boolean),
    };

    void offerCrashNote(refs, this);

    // data-k-ready is owned by the screen manager once `stage` is declared: live, plate, or
    // unavailable. The still is already in the tree as `.k-world--plate`.

    this._offBus = [];
    if (ctx && ctx.bus && typeof ctx.bus.on === 'function') {
      this._offBus.push(onCampaignChange(() => {
        if (refs && this._shown) this._readCampaigns(ctx);
      }));
      const offFailure = ctx.bus.on('save:error', (payload = {}) => {
        if (refs && handleTitleContinueLoadFailure(ctx, refs, payload) && refs.loadingTitle) {
          refs.loadingTitle = false;
          refs.returnDoor = refs.bNew;
          if (!document.querySelector('[data-startup-failure]')) this._resumeTitle();
        }
      });
      if (typeof offFailure === 'function') this._offBus.push(offFailure);
      const offLaunch = ctx.bus.on('game:load', () => {
        if (!this._shown || !refs) return;
        refs.loadingTitle = true;
        this._cancelArrival();
      });
      if (typeof offLaunch === 'function') this._offBus.push(offLaunch);
      const offLoaded = ctx.bus.on('save:loaded', () => {
        if (!refs) return;
        clearTitleContinueLoadFailureState(refs);
        this._render(ctx);
      });
      if (typeof offLoaded === 'function') this._offBus.push(offLoaded);
    }

    this._render(ctx);
  },
  _readCampaigns(ctx) {
    const view = refs;
    if (!view) return;
    const sys = ctx.registry?.get?.('save');
    const read = Promise.resolve().then(() => sys?.listSlots?.() ?? {}).catch(() => null);
    view.read = read;
    return read.then(cards => {
      if (view !== refs || view.read !== read) return;
      view.read = null;
      view.cards = cards ?? {};
      view.readFailed = !cards;
      this._render(ctx);
    });
  },


  _pick(ctx, action) {
    const token = (this._pickToken = (this._pickToken || 0) + 1);
    const view = refs;
    if (refs?.read && ['adventure', 'continue', 'newGame'].includes(action)) {
      refs.read.then(() => {
        if (refs === view && this._shown && this._pickToken === token && menuIsCurrent(ctx)) this._pick(ctx, action);
      }, () => {});
      return;
    }
    // Leave the plate in place while a chooser is open. Hide/load owns teardown.
    clearTitleContinueLoadFailureState(refs);
    const accept = (outcome) => { if (refs && refs.root) refs.root.dataset.acceptedOutcome = outcome; };
    // Continue's Play abort rides game:load (main.js); the other doors open their setup screen, which
    // only re-aims the dwell.
    if (action !== 'continue') {
      const setupDoor = titleDoorForAction(action);
      if (setupDoor && ctx.bus && typeof ctx.bus.emit === 'function') ctx.bus.emit('ui:titleDoorIntent', { door: setupDoor, source: 'setup' });
    }
    switch (action) {
      case 'adventure': {
        this._render(ctx);
        const latest = this._latestSave;
        if (!latest && !this._hasUnavailableSave) {
          accept('newGame');
          pushWhenReady(ctx, 'newGame', 'New game');
          return;
        }
        const choices = [];
        if (latest) choices.push({ label: 'Continue — ' + slotLabel(latest.slot) + ' · ' + (latest.meta.reason === 'newer_version' ? saveSummaryText(latest.slot, latest.meta) : continueDoorLine(latest.meta)), value: 'continue', disabled: latest.meta.reason === 'newer_version' });
        choices.push({ label: 'New adventure', value: 'newGame' }, { label: 'Load', value: 'load' });
        this._confirm({ title: 'Adventure', body: 'Choose your adventure', choices, dismissValue: null })
          .then((choice) => {
            if (choice && refs === view && this._pickToken === token && menuIsCurrent(ctx)) this._pick(ctx, choice);
          });
        return;
      }
      case 'continue': {
        // A fresh click is the retry path: restore the ordinary save summary before loading again.
        this._render(ctx);
        const latest = this._latestSave;
        if (!latest) {
          this._render(ctx);
          return;
        }
        accept('continue');
        // CONTINUE = black veil with the location name bottom-left (spec2/03 §3). The load proceeds
        // underneath the veil; the veil lifts when the sector is live.
        const loc = (latest.meta && (latest.meta.sectorName || latest.meta.sectorSummary)) || 'Helios Belt';
        this._showContinueFade(ctx, String(loc));
        ctx.bus.emit('game:load', { slot: latest.slot, savedAt: latest.meta.savedAt });
        return;
      }
      case 'newGame': {
        // TITLE-01: with a save on disk the door is Continue and New Game is its secondary key; starting over
        // asks first, so a fumbled press cannot walk a returning player away from their run.
        if (this._latestSave || this._hasUnavailableSave) {
          this._confirm({
            title: 'Start a new game?',
            body: 'Start fresh with a new ship and empty hold. Your other Adventure campaigns and their saves stay on disk.',
            confirmLabel: 'New game',
            cancelLabel: 'Back',
          }).then((ok) => {
            if (ok && refs === view && this._pickToken === token && menuIsCurrent(ctx)) {
              accept('newGame');
              pushWhenReady(ctx, 'newGame', 'New game');
            }
          });
          return;
        }
        accept('newGame');
        pushWhenReady(ctx, 'newGame', 'New game');
        return;
      }
      case 'load': accept('load'); pushWhenReady(ctx, 'saveLoad', 'Load Game'); return;
      case 'swarm': this._playSwarm(ctx); return;
      case 'swarmSetup':
      case 'crucible': accept('swarm'); pushWhenReady(ctx, 'crucible', 'Swarm'); return;
      case 'help': accept('help'); pushWhenReady(ctx, 'help', 'Help'); return;
      case 'archive': accept('archive'); requestCodexTab('Archive'); pushWhenReady(ctx, 'codex', 'Signal Archive'); return;
      case 'circuits': accept('circuits'); pushWhenReady(ctx, 'raceBoard', 'Circuits'); return;
      case 'physics': accept('physics'); pushWhenReady(ctx, 'physicsVenues', 'Physics challenges'); return;
      case 'settings': accept('settings'); pushWhenReady(ctx, 'settings', 'Settings'); return;
      case 'credits': accept('credits'); pushWhenReady(ctx, 'credits', 'Credits'); return;
      case 'achievements': accept('achievements'); pushWhenReady(ctx, 'achievements', 'Achievements'); return;
      case 'sandbox': accept('sandbox'); pushWhenReady(ctx, 'sandbox', 'Sandbox'); return;
      case 'quit': accept('quit'); requestQuit(ctx); return;
      default: return;
    }
  },

  /**
   * THE SWARM DOOR OPENS THE SETUP SCREEN. Owner 2026-12-11: pick your ship and room first,
   * on the Crucible screen itself; pressing its Launch then shows the Threat wager popup
   * right before the drop-in. No instant launch, no wager card in front of the setup.
   */
  _playSwarm(ctx) {
    // The mode the screen manager shows wins over the lagged state copy and the body attribute a
    // frame behind it; an unknown mode never blocks the door.
    const mgr = getManager(ctx);
    const shownMode = (mgr && typeof mgr.mode === 'function' && mgr.mode())
      || (ctx && ctx.state && ctx.state.mode) || '';
    if (shownMode && shownMode !== 'menu') return;
    cue('confirm');
    if (refs && refs.root) refs.root.dataset.acceptedOutcome = 'swarm';
    pushWhenReady(ctx, 'crucible', 'Swarm');
    // Hear this run's feats from the title press on without delaying navigation.
    const bus = ctx && ctx.bus;
    if (bus) {
      import('./crucible.js').then(({ runOverFeatTrackerFor }) => {
        runOverFeatTrackerFor(bus);
      }).catch(() => {});
    }
  },

  // Cheap signature of everything the render reads that can change while the menu sits on top.
  _menuInputs(ctx) {
    const syncPending = !!refs?.read;
    const inputs = [
      syncPending ? '1' : '0',
      screenReady(ctx, 'newGame') ? '1' : '0',
      screenReady(ctx, 'saveLoad') ? '1' : '0',
      screenReady(ctx, 'settings') ? '1' : '0',
      screenReady(ctx, 'help') ? '1' : '0',
    ];
    if (SF_DEV) {
      // The dev-only lab buttons re-render when their screens register. A player build registers
      // none of them, so the terms would be three dead lookups on every refresh.
      inputs.push(
        screenReady(ctx, 'sandbox') ? '1' : '0',
        screenReady(ctx, 'raceBoard') ? '1' : '0',
        screenReady(ctx, 'physicsVenues') ? '1' : '0',
      );
    }
    inputs.push(screenReady(ctx, 'crucible') ? '1' : '0');
    return inputs.join('');
  },

  // TITLE-01: the doors and the small row. The Adventure door is New Game for a new player and Continue when a
  // save exists; then New Game stands on the door as its secondary key (never behind More). The small row
  // (Settings, Help, Quit) is centred under the doors by how many of its words show.
  // `checking` is the shared-store wait with no local save: Continue is on screen but cannot act yet,
  // so it waits in the small row as its plain word — never as a dressed door card.
  _layoutTitleRow() {
    if (!refs || !refs.stage) return;
    const stage = refs.stage;
    const liOf = (a) => {
      const b = stage.querySelector('[data-action="' + a + '"]');
      return b && b.closest ? b.closest('li') : null;
    };
    const hasSave = !!this._latestSave;
    stage.classList.toggle('has-save', hasSave);
    const cont = liOf('continue'); const ng = liOf('newGame'); const sw = liOf('swarm');
    for (const li of [cont, ng, sw]) if (li) li.classList.remove('of-title-door', 'is-adventure', 'is-swarm', 'of-title-row-item');
    if (sw) sw.classList.add('of-title-door', 'is-swarm');
    if (ng) ng.classList.add('of-title-door', 'is-adventure');
    if (cont) cont.hidden = true;

  },

  _render(ctx) {
    if (!refs) return;
    clearTitleContinueLoadFailure(refs.saveSummary);
    clearTitleContinueLoadFailure(refs.status);
    this._menuSig = this._menuInputs(ctx);
    setScreenButtonReady(refs.bNew, ctx, 'newGame', 'New game');
    setScreenButtonReady(refs.bSwarm, ctx, 'crucible', 'Swarm');
    setScreenButtonReady(refs.bSwarmSetup, ctx, 'crucible', 'Swarm');
    setScreenButtonReady(refs.bLoad, ctx, 'saveLoad', 'Load Game');
    setScreenButtonReady(refs.bSettings, ctx, 'settings', 'Settings');
    if (refs.bSandbox) setScreenButtonReady(refs.bSandbox, ctx, 'sandbox', 'Sandbox');
    if (refs.bHelp) setScreenButtonReady(refs.bHelp, ctx, 'help', 'Help');
    if (refs.bCircuits) setScreenButtonReady(refs.bCircuits, ctx, 'raceBoard', 'Circuits');
    if (refs.bPhysics) setScreenButtonReady(refs.bPhysics, ctx, 'physicsVenues', 'Physics challenges');
    const syncPending = !!refs.read;
    const slots = refs.cards ?? {};
    this._hasUnavailableSave = !!refs.readFailed || Object.values(slots).some(card => !!card.reason);
    const scannedLatest = latestSave(slots) || this._hasUnavailableSave;
    const latest = latestContinueSave(slots);
    this._latestSave = latest;
    if (ctx && ctx.state) {
      const hasSave = !!latest;
      const prev = ctx.state.menuContinueSavePresent;
      // The first render runs inside mount(), before ui:screenTop offers the Swarm stock warm.
      // "No save" there is not news: the title mount's own begin starts the harbour warm after
      // the stock lead (LOAD-2). A save found on that first render still retires a warm at once.
      const changed = prev !== hasSave && (typeof prev === 'boolean' || hasSave);
      ctx.state.menuContinueSavePresent = hasSave;
      if (changed && ctx.bus && typeof ctx.bus.emit === 'function') {
        ctx.bus.emit('ui:titleContinueSave', { hasSave });
      }
    }
    const setAdventureDoorState = (statusText, goText, ariaText) => {
      if (!refs || !refs.bNew) return;
      const doorStatus = refs.bNew.querySelector && refs.bNew.querySelector('.of-door__status');
      if (doorStatus) doorStatus.textContent = statusText || '';
      const doorGo = refs.bNew.querySelector && refs.bNew.querySelector('.of-door__go');
      if (doorGo && goText) doorGo.textContent = goText;
      if (ariaText) refs.bNew.setAttribute('aria-label', ariaText);
    };
    if (syncPending && !latest) {
      // Local saves are already authoritative — only a player with NO local slot waits on the
      // remote mirror, since that's the only thing that could still enable Continue. With a
      // local save the verb renders immediately below instead of dead-blocking up to the
      // shared store's 10s timeout behind 'Checking saves'.
      setDisabled(refs.bContinue, true, 'Checking saves');
      showTitleLoad(refs, titleLoadAvailable(scannedLatest));
      refs.saveSummary.classList.remove('has-save');
      refs.saveSummary.textContent = 'Checking saves…';
      setAdventureDoorState('Checking saves…', 'Choose adventure', 'Adventure — Checking saves');
      this._syncCurrent();
      this._layoutTitleRow();
      reapplyTitleContinueLoadFailure(refs);
      this._seatFocus();
      return;
    }
    if (syncPending) this._syncCurrent();
    refs.saveSummary.classList.toggle('has-save', !!latest);
    if (latest) {
      warmPlace('save-hall'); // Continue's picture is up on the press
      const summary = saveSummaryText(latest.slot, latest.meta);
      const newer = latest.meta.reason === 'newer_version';
      const doorLine = newer ? 'This save is from a newer version of SpaceFace' : continueDoorLine(latest.meta);
      // The door's line is the ship, the place and the time played; the full record (slot, date,
      // objective, credits) is the button's hover title and the Load screen's card.
      refs.saveSummary.textContent = doorLine;
      const bank = refs.bContinue.querySelector('.of-door__status');
      if (bank) bank.textContent = fmtCredits(latest.meta && latest.meta.credits);
      setDisabled(refs.bContinue, newer, summary);
      setAdventureDoorState(
        doorLine,
        newer ? TITLE_DOORS.adventure.go : TITLE_DOORS.adventure.goSaved,
        'Adventure — ' + (newer ? TITLE_DOORS.adventure.go : 'Continue or start new') + '. ' + doorLine,
      );
      showTitleLoad(refs, true);
    } else {
      // A save too young to Continue still opens the Load door, so the line does not claim there is none.
      const loadOpen = titleLoadAvailable(scannedLatest);
      refs.saveSummary.textContent = refs.readFailed ? 'Could not read Adventure saves' : loadOpen ? '' : coreText('noSave');
      setDisabled(refs.bContinue, true, 'No save found yet');
      setAdventureDoorState(
        refs.readFailed ? 'Could not read Adventure saves' : loadOpen ? 'Saved game in Load' : '',
        TITLE_DOORS.adventure.go,
        'Adventure — ' + TITLE_DOORS.adventure.go + (refs.readFailed ? '. Could not read Adventure saves' : ''),
      );
      showTitleLoad(refs, loadOpen);
    }
    // ONE primary verb, and it is whichever one actually starts play. Continue is the primary when
    // there is a save to continue; with none it is a dead word at the top of the list, so Swarm
    // takes the lamp. Deciding this at build time would light a verb that cannot be used.
    const primaryAction = titlePrimaryAction(!!latest);
    this._setPrimary(primaryAction === 'continue' ? refs.bNew : refs.bSwarm);
    this._syncCurrent();
    this._layoutTitleRow();
    reapplyTitleContinueLoadFailure(refs);
    // With the failure state settled, the eyebrow returns to its rest line — the re-render that
    // clears a stale failure must not leave the error words standing on the calmest screen in
    // the game.
    const rest = this._titleStatusRest();
    if (rest != null) refs.status.textContent = rest;
    this._seatFocus();
  },

  /** The one lit verb. Exactly one item carries the primary treatment at any time. */
  _setPrimary(target) {
    if (!refs || !refs.root) return;
    for (const el of refs.root.querySelectorAll('.dp-lit__item--primary')) {
      el.classList.remove('dp-lit__item--primary');
    }
    if (target) target.classList.add('dp-lit__item--primary');
  },

  // The default word (Continue when it can load, else New Game)
  // carries aria-current and the list's single Tab stop; the kit's roving focus takes over once
  // focus is inside the list.
  /** The one awake word: the word the lamp lit — the primary verb — so the Hand cannot wake
   *  beside a different word than the lit one. A lit verb that is still aria-disabled refuses
   *  with a deny ("is initializing"), so pointing at it is honest; with no lamp stamped yet
   *  the first usable verb is the fallback. */
  _currentTarget() {
    const lit = refs.root && refs.root.querySelector('.dp-lit__item--primary');
    if (lit && titleVerbLive(lit)) return lit;
    // The lit door is still loading (or cannot act): the first LIVE door on the ladder takes the seat,
    // and when none is live yet the lit door keeps it, so focus never starts on the page itself.
    const live = titleTabLadder(refs).find((b) => titleVerbLive(b) && refs.list.contains(b));
    return live || lit || refs.buttons.find((b) => !isDisabled(b)) || null;
  },

  /** Focus is never left on the page itself while the title is up: when a door is the first thing that
   *  can take it (the title just showed, or the screen behind a door just registered), it does. Focus
   *  already on a word, a dialog or anything else is left exactly where it is. */
  _seatFocus() {
    if (!this._shown || !refs || typeof document === 'undefined') return;
    if (isConfirmOpen() || refs.root?.inert || !menuIsCurrent(this._ctx)) return;
    const a = document.activeElement;
    if (a && a !== document.body && a !== document.documentElement) return;
    const target = this._currentTarget();
    if (target) try { target.focus({ preventScroll: true }); } catch (e) { /* focus is best-effort */ }
  },

  /** What the eyebrow says when no verb is awake: the Continue summary when a save is present,
   *  else the frame's standing contract line. null means leave the line exactly as it is — a
   *  presented Continue failure owns it until cleared. */
  _titleStatusRest() {
    if (!refs || refs.titleContinueFailure) return null;
    return this._statusDefault;
  },

  _syncCurrent() {
    if (!refs) return;
    const target = this._currentTarget();
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const keep = active && refs.buttons.includes(active) && titleVerbUsable(active) ? active : null;
    const tabStop = keep || target;
    for (const b of refs.buttons) {
      const current = b === target;
      if (current) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      b.tabIndex = b === tabStop ? 0 : -1;
    }
  },

  _clearAwake() {
    if (!refs || !refs.root || typeof refs.root.querySelectorAll !== 'function') return;
    for (const b of refs.root.querySelectorAll('button[data-awake]')) b.removeAttribute('data-awake');
  },

  _stillTitle() {
    return !!(this._ctx?.state?.settings?.video?.motionReduce || reducedMotion()
      || globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  },

  _resumeTitle() {
    if (!this._shown || !refs || document.hidden || refs.loadingTitle || refs.unlight) return;
    refs.unlight = refs.lightTitle();
    const target = refs.returnDoor || (refs.root.contains(document.activeElement) && document.activeElement) || this._currentTarget();
    if (target && titleVerbLive(target) && !isConfirmOpen() && !refs.root.inert) {
      if (document.activeElement === target) this._onRootFocusIn({ target });
      else target.focus({ preventScroll: true });
    }
  },

  onShow(ctx) {
    if (this._shown) { this._render(ctx); return; }
    this._ctx = ctx;
    this._clearContinueFade();
    clearTitleContinueLoadFailureState(refs);
    if (refs && refs.root) {
      refs.root.dataset.activeSurface = 'title';
      delete refs.root.dataset.acceptedOutcome;
    }
    this._readCampaigns(ctx);
    this._render(ctx);
    // The title is cached across runs: a Swarm best settled while it was hidden must be
    // standing on the door now, not the read from the mount.
    refreshSwarmBestBadge(refs && refs.bSwarm);
    this._shown = true;
    this._showToken = (this._showToken || 0) + 1;
    if (refs) refs.loadingTitle = false;
    this._visibility = () => {
      if (document.hidden) this._cancelArrival();
      else this._resumeTitle();
    };
    document.addEventListener('visibilitychange', this._visibility);
    if (this._confirmFence) { this._confirmFence(); this._confirmFence = null; }
    if (typeof window !== 'undefined') this._confirmFence = installCarriedConfirmFence(window);
    // Words stamp after the hull (kit motion). The plate is already up; the live stage may
    // still be assembling — that is the P17 "menu arrives after the hull" hold, not a blank.
    if (!document.hidden) {
      this._hold();
      this._arrive();
    }
    if (refs && !isConfirmOpen() && !refs.root?.inert) {
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const keep = active && refs.root.contains(active) && titleVerbUsable(active);
      // Focus the word _syncCurrent lights — or keep a live restored focus target inside the title.
      const target = keep ? active : refs.returnDoor && titleVerbLive(refs.returnDoor) ? refs.returnDoor : this._currentTarget();
      if (target) try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (_) {} }
      if (keep) this._onRootFocusIn({ target });
    }
    this._loadVersion();
  },
  onHide() {
    this._pickToken = (this._pickToken || 0) + 1;
    cancelPendingScreenWait(this._ctx);
    this._shown = false;
    this._showToken = (this._showToken || 0) + 1;
    if (this._confirmFence) { this._confirmFence(); this._confirmFence = null; }
    this._cancelArrival();
    if (this._visibility) document.removeEventListener('visibilitychange', this._visibility);
    this._visibility = null;
    clearTitleContinueLoadFailureState(refs);
    if (refs && refs.status) refs.status.textContent = this._statusDefault || '';
  },
  refresh(ctx, options = {}) {
    if (options && options.periodic && refs && this._menuSig != null
      && this._menuSig === this._menuInputs(ctx)) return;
    this._render(ctx);
  },

  /** The seam the focused test replaces; the shipped route is the kit confirm. */
  _confirm(options) { return confirm(options); },

  dispose() {
    this._pickToken = (this._pickToken || 0) + 1;
    cancelPendingScreenWait(this._ctx);
    this._shown = false;
    this._showToken = (this._showToken || 0) + 1;
    if (this._confirmFence) { this._confirmFence(); this._confirmFence = null; }
    this._cancelArrival();
    if (this._visibility) document.removeEventListener('visibilitychange', this._visibility);
    this._visibility = null;
    this._clearContinueFade();
    if (this._onRootFocusIn && refs && refs.root) refs.root.removeEventListener('focusin', this._onRootFocusIn);
    this._onRootFocusIn = null;
    if (this._onLadderKey && refs && refs.root) refs.root.removeEventListener('keydown', this._onLadderKey, true);
    this._onLadderKey = null;
    if (this._tabLadder) { this._tabLadder.dispose(); this._tabLadder = null; }
    if (this._onFullscreenKey && typeof window !== 'undefined') window.removeEventListener('keydown', this._onFullscreenKey, true);
    this._onFullscreenKey = null;
    if (this._onFullscreenChange && typeof document !== 'undefined') document.removeEventListener('fullscreenchange', this._onFullscreenChange);
    this._onFullscreenChange = null;
    for (const off of this._offBus || []) { try { off(); } catch (_) {} }
    this._offBus = [];
    refs = null;
  },

  // The still is the title's picture, at full opacity, with no 3D stage under it.
  // data-attract="1" arms the 36 s plate drift.
  _startIdleAttract({ ctx, state, rootEl } = {}) {
    this._stopIdleAttract();
    if (!rootEl?.dataset || globalThis.document?.hidden) return;
    const motionReduced = !!(
      (state && state.settings && state.settings.video && state.settings.video.motionReduce)
      || reducedMotion()
    );
    this._attractRoot = rootEl;
    if (motionReduced) {
      this._attractLive = false;
      return;
    }
    rootEl.dataset.attract = '1';
    this._attractLive = true;
  },
  _stopIdleAttract() {
    const root = this._attractRoot;
    this._attractRoot = null;
    if (root && root.dataset && root.dataset.attract) delete root.dataset.attract;
    this._attractLive = false;
  },

  _cancelArrival() {
    for (const cancel of this._arrivalHandles || []) cancel();
    this._arrivalHandles = [];
    this._arrived = false;
    this._stopIdleAttract();
    if (!refs) return;
    if (refs.unlight) {
      refs.returnDoor = [refs.bSwarm, refs.bNew].find(b => b?.hasAttribute('data-awake'));
      refs.lastIntentDoor = null;
      refs.unlight();
      refs.unlight = null;
      this._clearAwake();
    }
    refs.title?.classList?.remove('k-in', 'k-in--top');
    for (const li of refs.list?.children || []) li.classList?.remove('k-in', 'k-in--stamp');
    if (refs.aside) for (const li of refs.aside.children || []) li.classList?.remove('k-in', 'k-in--stamp');
    refs.version?.classList?.remove('k-in', 'k-in--top');
  },

  // Arrival (sheet: "the menu arrives after the hull"): the title settles from the top, then the
  // words stamp in 60 ms apart — the verb ladder first, the reference line closing the cascade —
  // and the fine foot settles once the words are seated. Once per show; reduced motion shows
  // everything at once (kit motion). Stamp budget: 10 items x 60 ms keeps the sequence inside
  // the kit's 1 s delay cap.
  _arrive() {
    if (this._arrived || !refs) return;
    this._arrived = true;
    refs.unlight = refs.lightTitle();
    if (refs.root.dataset.titleLit === 'still') return;
    this._startIdleAttract({ state: this._ctx?.state, rootEl: refs.root });
    this._arrivalHandles = [];
    try {
      const hTitle = settle(refs.title, { from: 'top', state: 'title:arrive' });
      if (hTitle) this._arrivalHandles.push(hTitle);
      const wordNodes = [...refs.list.children, ...(refs.aside ? refs.aside.children : [])];
      const hWords = stamp(wordNodes, { gap: 60, state: 'title:arrive' });
      if (hWords) this._arrivalHandles.push(hWords);
      if (refs.version) {
        const hVer = settle(refs.version, { from: 'top', delay: 60 * Math.max(0, wordNodes.length - 1) + 120, state: 'title:arrive' });
        if (hVer) this._arrivalHandles.push(hVer);
      }
    } catch (e) {
      console.warn('[mainMenu] arrival motion skipped', e);
    }
  },

  // The pre-arrival state (the kit's own `.k-in` start pose, which settle/stamp then release).
  // The title, the verb words, the reference line and the fine foot all hold — nothing on this
  // screen just appears (ORRERY.md §3.5). Reduced motion never holds: everything is simply there.
  _hold() {
    if (!refs || this._stillTitle()) return;
    refs.title.classList.add('k-in', 'k-in--top');
    for (const li of refs.list.children) li.classList.add('k-in', 'k-in--stamp');
    if (refs.aside) for (const li of refs.aside.children) li.classList.add('k-in', 'k-in--stamp');
    if (refs.version) refs.version.classList.add('k-in', 'k-in--top');
  },

  // Version in fine print. The leftover payload is bundled credits; pause paints the same string.
  _loadVersion() {
    if (!refs) return;
    const target = refs.versionText;
    void paintLeftoverVersion(target, () => refs && refs.versionText === target);
  },

  _clearContinueFade() {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    const fade = document.querySelector('.sf-continue-fade');
    if (!fade) return;
    const previous = fade._sfContinueFadeLoop;
    if (previous) {
      previous.stale = true;
      if (previous.rafId != null) cancelUiFrame(previous.rafId);
      if (previous.timerId != null) clearTimeout(previous.timerId);
      if (previous.removeTimerId != null) clearTimeout(previous.removeTimerId);
      if (typeof previous.offModeChanged === 'function') previous.offModeChanged();
      if (typeof previous.offSaveError === 'function') previous.offSaveError();
      fade._sfContinueFadeLoop = null;
    }
    fade.classList.remove('open');
    if (fade.style) fade.style.pointerEvents = 'none';
    if (typeof fade.remove === 'function') fade.remove();
  },

  // CONTINUE: the black veil with the location name bottom-left (spec2/03 §3). It mounts on
  // #ui-root, above the title; styles/ui.css owns its look. The load runs underneath it.
  _showContinueFade(ctx, locationName) {
    if (typeof document === 'undefined') return;
    let fade = document.querySelector('.sf-continue-fade');
    if (!fade) {
      fade = document.createElement('div');
      fade.className = 'sf-continue-fade';
      if (typeof fade.setAttribute === 'function') {
        fade.setAttribute('role', 'dialog');
        fade.setAttribute('aria-modal', 'true');
        fade.setAttribute('aria-busy', 'true');
      }
      const loc = document.createElement('div');
      loc.className = 'sf-continue-fade__loc';
      fade.appendChild(loc);
      (document.getElementById('ui-root') || document.body).appendChild(fade);
    }
    if (fade.style) fade.style.pointerEvents = '';
    if (typeof fade.removeAttribute === 'function') fade.removeAttribute('aria-hidden');
    if (typeof fade.setAttribute === 'function') fade.setAttribute('aria-busy', 'true');
    const place = locationName || 'Helios Belt';
    if (typeof fade.setAttribute === 'function') fade.setAttribute('aria-label', 'Loading ' + place);
    fade.querySelector('.sf-continue-fade__loc').textContent = place;
    // Force reflow so the transition runs from 0 → 1.
    void fade.offsetWidth;
    fade.classList.add('open');
    // Lift the veil once the sector is live — that means a real flight frame has been presented,
    // not just mode === 'flight': the mode flag lands one commit before the first draw, and the
    // canvas still holds the frozen menu-era picture then. Lifting on the flag alone was the
    // "brown frame" flash. The 4s cap stays as the failsafe if no present ever arrives.
    const frameCount = () => {
      const info = ctx && ctx.state && ctx.state.render
        && ctx.state.render.renderer && ctx.state.render.renderer.info;
      // Three's presented-frame counter lives at info.render.frame (info.frame does not exist).
      const frame = info && info.render && info.render.frame;
      return Number.isFinite(frame) ? frame : null;
    };
    // Sample the counter when `live` first reads true, not at click: menu frames keep presenting
    // through the whole load, so a click-time baseline is already stale when mode flips — the
    // veil would lift on the same commit as the flag, before any flight frame exists. Post-flip
    // increments can only be flight frames (the menu stops drawing at the mode change).
    let frameAtLive = null;
    const start = Date.now();
    // rAF-chain the readiness check: the presented-frame counter only advances at paint, so a
    // timer poll can lag readiness by up to its period (~120ms of veil latency after the frame
    // already exists). rAF wakes the same frame the counter moves; a timer stays as failsafe
    // for hosts that throttle background rAF.
    // The veil element is a singleton: a re-entry (a second Continue after a failed load)
    // must retire the previous loop's arms and pending removal so they can't lift or delete
    // the veil the new loop relies on mid-load.
    const previous = fade._sfContinueFadeLoop;
    if (previous) {
      previous.stale = true;
      if (previous.rafId != null) cancelUiFrame(previous.rafId);
      if (previous.timerId != null) clearTimeout(previous.timerId);
      if (previous.removeTimerId != null) clearTimeout(previous.removeTimerId);
      if (typeof previous.offModeChanged === 'function') previous.offModeChanged();
      if (typeof previous.offSaveError === 'function') previous.offSaveError();
    }
    const loop = { stale: false, rafId: null, timerId: null, removeTimerId: null, offModeChanged: null, offSaveError: null };
    fade._sfContinueFadeLoop = loop;
    const lift = () => {
      if (loop.stale) return;
      loop.stale = true;
      if (loop.rafId != null) cancelUiFrame(loop.rafId);
      if (loop.timerId != null) clearTimeout(loop.timerId);
      if (typeof loop.offModeChanged === 'function') loop.offModeChanged();
      if (typeof loop.offSaveError === 'function') loop.offSaveError();
      fade.classList.remove('open');
      if (fade.style) fade.style.pointerEvents = 'none';
      if (typeof fade.setAttribute === 'function') fade.setAttribute('aria-hidden', 'true');
      if (typeof fade.removeAttribute === 'function') fade.removeAttribute('aria-busy');
      loop.removeTimerId = setTimeout(() => {
        if (fade._sfContinueFadeLoop === loop && fade.parentNode) fade.remove();
      }, 1100);
    };
    // A failed Continue bounces mode back to the menu (the stranded-mode hand-back or a
    // bounced rollback) — no flight frame is coming, so lift immediately instead of holding
    // the opaque veil over the menu for the rest of the 4s failsafe.
    loop.offModeChanged = ctx && ctx.bus && typeof ctx.bus.on === 'function'
      ? ctx.bus.on('mode:changed', ({ mode } = {}) => {
          if (mode && mode !== 'flight' && mode !== 'loading') lift();
        })
      : null;
    // A load that fails BEFORE any mode edge (corrupt slot, preflight/read rejection —
    // state.mode never left 'menu', so mode:changed never fires) still publishes
    // save:error, the same receipt the title's alert line classifies. Lift with the alert
    // instead of holding opaque black over it for the failsafe window (F-START-02).
    // Unclassified receipts (write/quota noise during a load that may still land) keep the veil.
    loop.offSaveError = ctx && ctx.bus && typeof ctx.bus.on === 'function'
      ? ctx.bus.on('save:error', (payload = {}) => {
          if (isTitleSaveReadFailure(payload)) lift();
        })
      : null;
    const check = () => {
      if (loop.stale) return;
      const live = ctx && ctx.state && ctx.state.mode === 'flight';
      let presented = false;
      if (live) {
        if (frameAtLive == null) {
          frameAtLive = frameCount();
          // Counter unavailable: the flag alone is the best signal left — lift on live.
          presented = frameAtLive == null;
        } else {
          const now = frameCount();
          presented = now != null && now > frameAtLive;
        }
      }
      if ((live && presented) || Date.now() - start > 4000) {
        lift();
        return;
      }
      // One pending callback per channel: arming unconditionally stacks a new rAF chain per
      // timer fire and a new timeout per rAF wake inside the stall window this guards. Each
      // channel self-clears before re-entering check(), which re-arms it if still pending.
      if (typeof requestAnimationFrame === 'function' && loop.rafId == null) {
        loop.rafId = requestUiFrame(() => { loop.rafId = null; check(); });
      }
      // The timer must re-arm on every wake, not just when rAF is missing: on a rAF-throttled
      // host (background tab) the first timer fire is the last check unless it keeps itself
      // armed — the 4s cap would never evaluate and the veil would hold indefinitely.
      if (loop.timerId == null) {
        loop.timerId = setTimeout(() => { loop.timerId = null; check(); }, 200);
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      loop.rafId = requestUiFrame(() => { loop.rafId = null; check(); });
      // failsafe only: rAF-throttled hosts still lift — and self-clears so check()'s guarded
      // re-arm keeps exactly one pending per channel.
      loop.timerId = setTimeout(() => { loop.timerId = null; check(); }, 200);
    } else {
      loop.timerId = setTimeout(() => { loop.timerId = null; check(); }, 200);
    }
  },
};
