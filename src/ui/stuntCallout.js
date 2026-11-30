// src/ui/stuntCallout.js — PQ-146 Phase 3 presentation: the game NAMES what the player just did.
//
// The stunt module (src/systems/stuntGrammar.js, single writer) already detects the tricks, keeps
// the combo state (src/systems/stuntCombo.js) and publishes receipts on the bus:
//   stunt:trickDetected / stunt:trickAmended  — a named physical act (with its modifiers)
//   stunt:styleBanked                          — a settled chain ({ points, multiplier, reason })
//   stunt:bridge                               — a Close Shave / loaded constraint that bought time
// Nothing on screen read them in flight. This module is the Crucible-only presentation layer:
// a short column of named callouts ("RAZOR BOLAS · COLLATERAL ×3", "+460 BANKED · ×2.00") over a
// compact chain readout (the open line's named acts, the raw points, the chain-window scale with
// its bridge notches, and the banked total).
//
// Scope law (PQ-146 non-goal, as amended by FB-012): NO score popups in adventure flight —
// named acts are not score. The Crucible meter (multiplier, raw points, banked, window) gates
// on a LIVE survival run; the named acts speak wherever the flight HUD is up, adventure
// included. Outside flight the layer is hidden and its frame listener is stopped, so menus pay
// nothing.
//
// ORRERY (design/frontend/ORRERY.md): light is the only material. Type carries the callouts (caps
// labels, thin numerals, `--dp-*` tokens via injectOrrery), the chain window is a scale (a ruled
// line that drains, with at most two discrete bridge notches — §4 #8), and the one warm light is
// the bank line and the multiplier — the Hand's job of saying "this one". No borders, no panels:
// the flight floor allows no backdrop-filter and no filters over live flight. Motion is a 340 ms
// rise, cut instantly under settings.video.motionReduce (html.sf-reduce-motion).
//
// Driving: the shared ORRERY frame scheduler (src/ui/orrery/motion.js onFrame) — never a second
// animation loop. The listener runs ONLY while the layer has something on screen and stops
// (returns false) the moment it does not; bus events wake it. Node-safe: without a usable
// document the owner is inert and every builder stays pure and testable.

import { claimCalloutVoice } from './calloutVoice.js';
import { TRICK_DEFINITIONS } from '../combat/stuntRecognition.js';
import { styleMultiplier } from '../systems/stuntCombo.js';
import { bombPrimeLine, statusPayoffLine } from '../data/statusPayoffs.js';
import { injectOrrery } from './orrery/tokens.js';
import { physicsLogLine, physicsLogSilent, PHYSICS_LOG_EVENTS } from '../data/physicsLog.js';
import { onFrame } from './orrery/motion.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';
import { isSwarmGlass } from './swarmGlass.js';
import { isAdventureFlight, plainCallout } from './attentionGlass.js';
import { getStage } from './stage.js';
import { styleCauseFromKill } from '../systems/survivalStyle.js';

/** How long one callout line stays up, in wall ms (presentation clock, like a toast ttl). */
export const CALLOUT_TTL_MS = 2600;
/** How many callout lines remain visible at once (SCORING_AND_COMBO §4.1: at most three names). */
export const MAX_CALLOUT_LINES = 3;
/** How many named acts of the open line the readout shows before it truncates to the newest. */
export const MAX_LINE_NAMES = 3;
/** Style-sheet id for the layer's namespaced sheet. */
export const STUNT_CALLOUT_STYLE_ID = 'sf-stuntcall-css';
export const SPEED_DIAL_SELECTOR = '.orr-speeddial';
export const SPEED_DIAL_CLEARANCE_PX = 48;
export const STABLE_LOAD_SELECTOR = '.sf-stableload--visible';
export const STABLE_LOAD_CLEARANCE_PX = 12;
/** Under 901 wide (or 621 tall) the prompt deck is a bottom sheet across the same left edge. */
export const PROMPT_DECK_SELECTOR = '#sf-prompt-deck:not([hidden])';
export const PROMPT_DECK_CLEARANCE_PX = 12;
export const OBJECTIVE_SELECTOR = '#hud > .sf-leftcontext';
export const VITALS_SELECTOR = '#hud .orr-hud-cluster .orr-cluster';
export const RADAR_SELECTOR = '#hud .sf-rightdock';
export const TOUCH_STATUS_SELECTOR = '#sf-touch-overlay .mf-status';
export const TOUCH_BUTTONS_SELECTOR = '#sf-touch-overlay .mf-buttons';
export const TOUCH_PAUSE_SELECTOR = '#sf-touch-overlay .mf-pause';
export const TOUCH_EDGE_SELECTOR = '#sf-touch-overlay .mf-edge';
export const TOUCH_DOCK_SELECTOR = '#sf-touch-overlay .mf-dock';
export const HUD_PRIORITY_CLEARANCE_PX = 12;

// The four authored tiers (stuntRecognition derives rarity from baseScore; stuntCombo's
// RARITY_MULT is the same ladder). A receipt carrying anything else degrades to common —
// never a bespoke attribute value, never heavier than a common read.
const STUNT_RARITY_LADDER = new Set(['common', 'uncommon', 'rare', 'legendary']);
function calloutRarity(value) {
  return STUNT_RARITY_LADDER.has(value) ? value : 'common';
}


/* --- pure builders. Everything the layer says is decided here, DOM-free. --------------------- */

/**
 * Four event seams that were emitted and never subscribed by a player sense.
 * Open release-window already speaks through audio:cue massline.solutionLock;
 * the close did not. A ride, a cleared snag, and a throw named themselves
 * nowhere this event could reach.
 * Returns null when the edge should stay quiet.
 */
export function handlineSenseLine(eventName, payload) {
  const p = payload || {};
  if (eventName === 'massline:releaseWindow') {
    if (p.open === true) return null;
    return { key: 'window-shut', name: 'WINDOW CLOSED', detail: '' };
  }
  if (eventName === 'massline:rideStarted') {
    const spd = Number.isFinite(p.anchorSpeed) ? Math.round(p.anchorSpeed) : null;
    return { key: 'ride-started', name: 'RIDE', detail: spd == null ? '' : String(spd) };
  }
  if (eventName === 'tether:snagCleared') {
    return { key: 'line-clear', name: 'LINE CLEAR', detail: '' };
  }
  // First-hour beat (20_THE_FIRST_HOUR rule 4): the latch gets its word. Said once per run by the
  // lane's first-beat ledger; repeats stay with the click and the line's own motion.
  if (eventName === 'tether:latched') {
    return { key: 'latched', name: 'LATCHED', detail: '' };
  }
  // THROW-01: losing the body on your Line is a beat, never a silent nothing. Said once per run by
  // the first-beat ledger; repeats keep the snap and its sound (the break cue), no word.
  // THROW-01: letting go of a fixed anchor is a result, not a silent nothing (the twang plays from
  // the cut cue). The one callout voice, no toast.
  // The Line speaks one grammar (director 2026-11-23): letting go of an anchor has no extra word.
  if (eventName === 'anchor:released') return null;
  if (eventName === 'tether:broke') {
    return p.reason === 'target_lost' ? { key: 'line-lost', name: 'LOST', detail: '' } : null;
  }
  // The first throw of a run is a first beat, and a first beat is one word: THROWN stands alone,
  // exactly like LATCHED and CRUSHED. The speed figure belongs to the details surfaces.
  if (eventName === 'massline:throw') {
    const id = p.releaseId != null ? String(p.releaseId) : 'throw';
    return { key: `throw:${id}`, name: 'THROWN', detail: '' };
  }
  // The latch click and the capture picture do not say whether the snag was clean.
  if (eventName === 'tether:snapCatch') {
    const name = p.rating === 'clean' ? 'CLEAN SNAG'
      : p.rating === 'good' ? 'GOOD SNAG'
      : p.rating === 'rough' ? 'ROUGH SNAG'
      : null;
    if (!name) return null;
    const kept = Number.isFinite(p.landTangentialSpeed) ? Math.round(p.landTangentialSpeed) : null;
    return { key: 'snap-catch', name, detail: kept == null ? '' : String(kept) };
  }
  // A low or medium pump is the winch. Only the snap-risk stroke gets a word.
  if (eventName === 'tether:reelPump') {
    if (p.risk !== 'high') return null;
    return { key: 'pump-hot', name: 'PUMP HOT', detail: '' };
  }
  // Three seams that were emitted and never reached a player sense.
  if (eventName === 'massline:bridleCut') {
    return { key: 'bridle-cut', name: 'BRIDLE CUT', detail: '' };
  }
  if (eventName === 'well:fling') {
    if (p.primed !== true) return null;
    return { key: 'well-fling', name: 'FLING', detail: '' };
  }
  if (eventName === 'weapons:inertialShunt') {
    const dv = Number.isFinite(p.targetDeltaV) ? Math.round(p.targetDeltaV) : null;
    const id = p.targetId != null ? String(p.targetId) : 'shunt';
    return { key: `shunt:${id}`, name: 'SHUNT', detail: dv == null ? '' : String(dv) };
  }
  return impactGradeLine(eventName, p);
}

/**
 * A whip or a sweep already rates glance, solid, or crushing and then says
 * only "impact". The callout names the grade. An unrated contact stays quiet.
 * The number is the speed the receipt already carried.
 */
export function impactGradeLine(eventName, payload) {
  const sweep = eventName === 'massline:sweepImpact';
  const whip = eventName === 'tether:whipImpact';
  if (!sweep && !whip) return null;
  const p = payload || {};
  const name = p.rating === 'crushing' ? (sweep ? 'Smashed through the pack' : 'Smashed into the wall')
    : p.rating === 'solid' ? (sweep ? 'Solid sweep' : 'Solid hit')
    : p.rating === 'glance' ? (sweep ? 'Glancing sweep' : 'Glancing hit')
    : null;
  if (!name) return null;
  const raw = sweep ? p.transverseSpeed : p.relSpeed;
  const spd = Number.isFinite(raw) ? Math.round(raw) : null;
  const id = p.victimId != null ? String(p.victimId) : 'hit';
  const tick = p.tick != null ? String(p.tick) : '0';
  return {
    key: `${sweep ? 'sweep' : 'whip'}:${id}:${tick}`,
    name,
    detail: '',
  };
}

function trickBaseName(trick) {
  if (trick && typeof trick.name === 'string' && trick.name) return trick.name;
  const def = trick && TRICK_DEFINITIONS[trick.trickId];
  if (def && def.name) return def.name;
  if (trick && typeof trick.trickId === 'string' && trick.trickId) {
    const words = trick.trickId.split('_').filter(Boolean);
    if (words.length) {
      return words.map((w) => (w.length === 1 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
    }
  }
  return 'Stunt';
}

/**
 * The one display name for a detected trick or a combo act: the primary act, with its earned
 * modifiers named beside it — "Razor Bolas · Collateral ×3" (SCORING_AND_COMBO §4.1's example,
 * without pretending modifiers are extra steps). Pure; the caller decides the case.
 */
export function trickCalloutName(trick) {
  if (!trick || typeof trick !== 'object') return '';
  const mods = trick.modifiers && typeof trick.modifiers === 'object' ? trick.modifiers : {};
  const parts = [];
  let name = trickBaseName(trick);
  if (mods.razorRelease === 'razor') name = `Razor ${name}`;
  parts.push(name);
  const collateral = Math.floor(Number(mods.collateralCount) || 1);
  if (collateral > 1) parts.push(`Collateral ×${collateral}`);
  if (mods.closeShave === true && trick.trickId !== 'needle_thread') parts.push('Close Shave');
  return parts.join(' · ');
}

/**
 * The momentum figure beside a named act. Not a score: available momentum first,
 * then a raw momentum, then the useful delta-v the receipt already carried.
 * Zero and missing stay blank so a nameless ordinary kill cannot grow a number.
 */
export function trickMomentumText(trick) {
  const metrics = trick && trick.metrics;
  if (!metrics || typeof metrics !== 'object') return '';
  const raw = [metrics.availableMomentum, metrics.momentum, metrics.usefulDeltaV]
    .find((n) => Number.isFinite(n) && n > 0);
  if (raw == null) return '';
  return String(Math.round(raw));
}

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0));

/**
 * The open chain as the compact readout model, or null when there is nothing to show.
 * Reads a live combo snapshot (state.stunts.combo) plus the current sim tick. Read-only:
 * no clone, no allocation beyond the small result object the DOM layer reuses per render.
 *   active        — an open chain exists (paid acts)
 *   names         — the open line's named acts, oldest first, capped at MAX_LINE_NAMES
 *   points        — pending raw style in the open line (floored once, at display)
 *   multiplier    — what banking would pay now (stuntCombo's own chainFactor, one formula)
 *   windowFrac    — chain-window scale fraction (deadline vs the window the line has earned)
 *   windowLeftS   — seconds of chain window left
 *   bridges       — accepted bridge notches, 0..2
 *   banked        — the run's settled style total
 * When no chain is open, the readout is null (a banked total alone is not a meter); the bank
 * receipt travels as a callout line instead.
 */
export function comboReadout(combo, nowTick) {
  if (!combo || typeof combo !== 'object') return null;
  const acts = Array.isArray(combo.acts) ? combo.acts : [];
  const paid = acts.filter((a) => a && Number(a.points) > 0);
  if (!paid.length) return null;
  const tick = Number.isFinite(Number(nowTick)) ? Number(nowTick) : 0;
  const deadline = Number(combo.deadlineTick);
  const lastTrickTick = Number(combo.lastTrickTick);
  const windowTotal = Number.isFinite(deadline) && Number.isFinite(lastTrickTick)
    ? Math.max(1, deadline - lastTrickTick)
    : 300;
  const left = Number.isFinite(deadline) ? Math.max(0, deadline - tick) : 0;
  const names = paid.slice(-MAX_LINE_NAMES).map((a) => trickCalloutName(a));
  let multiplier = 1;
  try { multiplier = styleMultiplier(combo); } catch { multiplier = 1; }
  return {
    active: true,
    names,
    points: Math.floor(paid.reduce((n, a) => n + Number(a.points), 0)),
    multiplier,
    windowFrac: clamp01(left / windowTotal),
    windowLeftS: left / 60,
    bridges: Math.min(2, Array.isArray(combo.bridges) ? combo.bridges.length : 0),
    banked: Math.max(0, Math.floor(Number(combo.banked) || 0)),
  };
}

/** The self-sling score line does not draw. The throw tag's colour and second frame name the timing. */
export function selfSlingCalloutText() {
  return '';
}

/**
 * FB-007 — the completed stroke's band, named the way a release is named.
 * The number beside it is the peak speed the grader already measured.
 * A missing or unknown band stays quiet. Zero speed stays blank.
 */
export function strokeGradeLine(stroke) {
  if (!stroke || typeof stroke !== 'object') return null;
  const name = stroke.band === 'razor' ? 'RAZOR STROKE'
    : stroke.band === 'clean' ? 'CLEAN STROKE'
    : stroke.band === 'good' ? 'GOOD STROKE'
    : stroke.band === 'messy' ? 'MESSY STROKE'
    : null;
  if (!name) return null;
  const spd = Number.isFinite(stroke.peakSpeed) && stroke.peakSpeed > 0
    ? Math.round(stroke.peakSpeed) : null;
  const dist = Number.isFinite(stroke.distanceWu) ? stroke.distanceWu : 0;
  const time = Number.isFinite(stroke.timeOnPathS) ? stroke.timeOnPathS : 0;
  return {
    key: `stroke:${stroke.band}:${dist}:${time}`,
    name,
    detail: spd == null ? '' : String(spd),
  };
}

/**
 * The words for a settled bank receipt. A quiet/deadline/round_clear bank is a BANK;
 * a hard crash or death settles the open line at ×1 (SCORING_AND_COMBO §4.5) and the line
 * says so — the player lost composition, not the truth of what happened.
 */
export function bankCalloutText(bank) {
  if (!bank || typeof bank !== 'object') return '';
  const points = Math.max(0, Math.floor(Number(bank.points) || 0));
  const crashed = bank.reason === 'hard_crash' || bank.reason === 'death';
  const mult = Number(bank.multiplier);
  const multText = !crashed && Number.isFinite(mult) && mult > 1 ? ` · ×${mult.toFixed(2)}` : '';
  return crashed ? `Crash settle +${points}` : `Banked +${points}${multText}`;
}

/** The plain words the ear gets for a trick (the visually-hidden live region). */
export function trickSpokenText(trick) {
  return trickCalloutName(trick)
    .split(' · ')
    .map((part) => part.replace(/×\s*/g, 'times ').trim())
    .filter(Boolean)
    .join(', ');
}

/* --- the DOM owner. --------------------------------------------------------------------------- */

function usable(doc) {
  return !!(doc && typeof doc.createElement === 'function'
    && doc.body && typeof doc.body.appendChild === 'function');
}

/** The one wall clock for line expiry — performance.now's scale, the same one rAF hands back. */
function wallNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : 0;
}

/** Test seam: the clock the layer's expiries run on, so a driver can pass consistent values. */
export function calloutNow() {
  return wallNow();
}

function mk(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// SWARM-03 / row 481 — kill causes reach the stunt line (SWARM_EXPANSION §10): every physics kill
// already carries its cause family and a word on `swarm:killPopup` (swarmJuice reads the kill-
// presentation receipt and the LIVE ARENA's vocabulary), so SLAMMED/MINED/BANKED/SLUNG stop being
// invisible payouts in whatever language the room speaks. The gate is the CAUSE, never the word:
// arena tables rename the words (PRESSED, WELLED, ASHED …) and a word list would drop them.
// Gun kills (direct) stay quiet — guns never needed teaching. Friendly fire is its own receipt
// (the announcer already says COLLATERAL), excluded on the payload flag, never by matching a word.
// Repeats inside the TTL roll the count like a pinball display, keyed so the three-line budget is
// spent on kinds, not on spam.
const SWARM_TEACHING_CAUSES = new Set(['terrain', 'collision', 'explosive']);

function collectText(node, acc) {
  if (!node) return acc;
  if (typeof node.textContent === 'string' && node.textContent) acc.push(node.textContent);
  const kids = node.children || [];
  for (const kid of kids) collectText(kid, acc);
  return acc;
}

/**
 * Create the callout owner. Options:
 *   state  — the live GameState (read-only; the layer reads run/mode/ui/tick/stunts each frame)
 *   bus    — the event bus (stunt:trickDetected / trickAmended / styleBanked subscriptions)
 *   host   — where the layer mounts (default doc.body; the layer positions itself)
 *   doc    — the document (injected so tests can mount a fake)
 * Returns { root, update, destroy, active } — `update(nowMs)` is the whole render step, also
 * called by the shared frame listener, so tests drive it deterministically without rAF.
 */
export function createStuntCallout({ state = null, bus = null, host = null, doc = globalThis.document,
  onFlightTextGeometryChange = null } = {}) {
  const inert = { root: null, update() {}, destroy() {}, active: () => false, setFlightTextGeometryChangeListener() {} };
  if (!usable(doc)) return inert;
  injectOrrery(doc);
  // G16-02: the injected sheet retired to styles/ui.css; the layer seats in the Stage's feed
  // slot — inside #hud, where the slot itself already re-seats after a hud rebuild.

  const root = mk(doc, 'div', 'sf-stuntcall');
  root.hidden = true;
  let flightTextGeometryChangeListener = typeof onFlightTextGeometryChange === 'function'
    ? onFlightTextGeometryChange : null;
  let lastFlightTextGeometryKey = 'hidden';
  function notifyFlightTextGeometryIfChanged(rect = null) {
    const width = Number(rect?.width ?? (rect?.right - rect?.left));
    const height = Number(rect?.height ?? (rect?.bottom - rect?.top));
    const visible = !root.hidden && root.style.opacity !== '0' && rect && width > 0 && height > 0;
    const key = visible
      ? `${rect.left}|${rect.top}|${rect.right}|${rect.bottom}|${width}|${height}`
      : 'hidden';
    if (key === lastFlightTextGeometryKey) return;
    lastFlightTextGeometryKey = key;
    if (flightTextGeometryChangeListener) flightTextGeometryChangeListener();
  }
  const lines = mk(doc, 'div', 'sf-stuntcall__lines');
  lines.setAttribute('aria-hidden', 'true');
  root.appendChild(lines);
  const meter = mk(doc, 'div', 'sf-stuntcall__meter');
  meter.setAttribute('aria-hidden', 'true');
  meter.hidden = true;
  meter.style.display = 'none';
  const rowTop = mk(doc, 'div', 'sf-stuntcall__rowtop');
  const mult = mk(doc, 'span', 'sf-stuntcall__mult', '');
  const namesLine = mk(doc, 'span', 'sf-stuntcall__names', '');
  rowTop.appendChild(mult);
  rowTop.appendChild(namesLine);
  const scale = mk(doc, 'div', 'sf-stuntcall__scale');
  const scaleFill = mk(doc, 'div', 'sf-stuntcall__scale-fill');
  scale.appendChild(scaleFill);
  const notches = [mk(doc, 'div', 'sf-stuntcall__scale-notch'), mk(doc, 'div', 'sf-stuntcall__scale-notch')];
  for (const notch of notches) { notch.style.display = 'none'; scale.appendChild(notch); }
  const rowSub = mk(doc, 'div', 'sf-stuntcall__rowsub');
  const ptsCell = mk(doc, 'span', null, '');
  const windowCell = mk(doc, 'span', null, '');
  const bankedCell = mk(doc, 'span', null, '');
  rowSub.appendChild(ptsCell);
  rowSub.appendChild(windowCell);
  rowSub.appendChild(bankedCell);
  meter.appendChild(rowTop);
  meter.appendChild(scale);
  meter.appendChild(rowSub);
  root.appendChild(meter);
  const sr = mk(doc, 'div', 'sf-stuntcall__sr');
  sr.setAttribute('role', 'status');
  sr.setAttribute('aria-live', 'polite');
  root.appendChild(sr);
  // The feed slot lives inside #hud — its rebuild wipes the layer along with the slot, so the
  // same seat routine re-appends on the next update when the mount point came from the Stage.
  const seatHost = () => host
    || (doc === globalThis.document && getStage() && typeof getStage().slotEl === 'function'
      ? getStage().slotEl('feed') : null)
    || doc.body;
  seatHost().appendChild(root);

  // One model, written by bus handlers, rendered by update(). The rendered strings are cached so
  // the frame step writes DOM only on change (flight HUD budget).
  const lineNodes = new Map(); // key -> { node, pts, until, order }
  let lineOrder = 0;
  let spoken = '';
  let frameOff = null;
  let destroyed = false;
  const heardStatuses = new Map();

  const getState = () => state;

  /**
   * FB-012 — a live survival run keeps the full instrument; ADVENTURE now names the act too.
   * The same flight/modal gates hold in both, and the Crucible's score fields (multiplier,
   * points, banked, window — the meter and bank lines) stay Crucible-only: adventure has rep
   * and salvage rights instead of style points. Idle cost is unchanged: with nothing to say the
   * render step returns false and the frame listener drops until a bus event wakes it.
   */
  function calloutScope(st) {
    if (!st || st.mode !== 'flight') return null;
    if (st.ui && ((st.ui.screenStack && st.ui.screenStack.length) || st.ui.docked)) return null;
    const run = st && st.run;
    if (run && run.kind === 'survival' && run.phase !== 'inactive') return { run, adventure: false };
    return { run: null, adventure: true };
  }

  function motionReduced(st) {
    if (st && st.settings && st.settings.video && st.settings.video.motionReduce) return true;
    const html = doc.documentElement;
    return !!(html && html.classList && typeof html.classList.contains === 'function'
      && html.classList.contains('sf-reduce-motion'));
  }

  function pruneLines(now) {
    for (const [key, entry] of [...lineNodes]) {
      if (entry.until > now) continue;
      if (entry.node.parentNode) entry.node.parentNode.removeChild(entry.node);
      lineNodes.delete(key);
    }
    while (lineNodes.size > MAX_CALLOUT_LINES) {
      let oldest = null;
      for (const entry of lineNodes.values()) {
        if (!oldest || entry.order < oldest.order) oldest = entry;
      }
      if (!oldest) break;
      if (oldest.node.parentNode) oldest.node.parentNode.removeChild(oldest.node);
      lineNodes.delete(oldest.key);
    }
  }

  function addLine(key, nameText, ptsText, now, ttl, isBank, rarity) {
    const existing = key != null ? lineNodes.get(key) : null;
    if (existing) {
      existing.name.textContent = nameText;
      existing.pts.textContent = ptsText;
      existing.until = now + ttl;
      if (rarity) existing.node.setAttribute('data-rarity', calloutRarity(rarity));
      if (!root.hidden) scheduleSeatClearOfSpeedDial();
      return;
    }
    const node = mk(doc, 'div', 'sf-stuntcall__line' + (isBank ? ' is-bank' : ''));
    // Weight by rarity: a legendary act reads heavier than a common one — type
    // carries it (no panels, borders or filters on the flight floor).
    if (rarity) node.setAttribute('data-rarity', calloutRarity(rarity));
    if (!motionReduced(getState())) node.classList.add('sf-stuntcall__rise');
    const name = mk(doc, 'span', 'sf-stuntcall__name', nameText);
    const pts = mk(doc, 'span', 'sf-stuntcall__pts', ptsText);
    node.appendChild(name);
    node.appendChild(pts);
    lines.appendChild(node);
    const storedKey = key ?? `anon-${lineOrder + 1}`;
    lineNodes.set(storedKey, { key: storedKey, node, name, pts, until: now + ttl, order: ++lineOrder });
    pruneLines(now);
    // A decision card may have risen since the column was seated (e.g. IMPACT LOGGED over a
    // recovery choice); request a seat on new or refreshed lines. Worker-event bursts coalesce
    // into one pre-paint layout read.
    if (!root.hidden) scheduleSeatClearOfSpeedDial();
  }

  function dismissLine(key, fallbackName = '') {
    let name = fallbackName;
    // Opposite statuses consume each other. Clear onset memory even after their
    // transient line faded, so a fresh application remains audible.
    for (const statusId of heardStatuses.keys()) {
      const line = statusPayoffLine(statusId);
      if (line?.key !== key) continue;
      name = line.name;
      heardStatuses.delete(statusId);
    }
    const entry = key != null ? lineNodes.get(key) : null;
    if (entry) {
      name = entry.name && entry.name.textContent || name;
      if (entry.node.parentNode) entry.node.parentNode.removeChild(entry.node);
      lineNodes.delete(key);
    }
    // The live region still has the sentence speak() wrote. Dropping the line
    // without rewriting it leaves a screen reader on a status the hull no longer wears.
    if (!name || !spoken || spoken.indexOf(name.toLowerCase()) < 0) return;
    const bits = [];
    for (const left of lineNodes.values()) {
      const n = left.name && left.name.textContent || '';
      const p = left.pts && left.pts.textContent || '';
      const bit = `${n} ${p}`.trim();
      if (bit) bits.push(bit);
    }
    const next = bits.join(' ');
    spoken = next.toLowerCase();
    sr.textContent = next;
  }

  function onTrick(trick) {
    if (destroyed) return;
    const st = getState();
    if (!calloutScope(st)) return;
    if (!trick || typeof trick !== 'object') return;
    if (st.playerId != null && trick.actorId != null && trick.actorId !== st.playerId) return;
    // Bridges and zero-pay recognitions are not named acts; the meter and the chain carry them.
    const name = trickCalloutName(trick);
    if (!name) return;
    const now = wallNow();
    const key = `ep:${trick.episodeId ?? trick.trickId}`;
    const mom = trickMomentumText(trick);
    addLine(key, name, mom, now, CALLOUT_TTL_MS, false, trick.rarity);
    spoken = trickSpokenText(trick);
    if (mom) spoken = `${spoken}, ${mom}`;
    sr.textContent = spoken;
    wake();
  }

  function onBank(bank) {
    if (destroyed) return;
    const st = getState();
    const scope = calloutScope(st);
    // FB-012 — the bank IS a score field: it stays Crucible-only. Adventure never says "+N BANKED".
    if (!scope || scope.adventure) return;
    const text = bankCalloutText(bank);
    if (!text) return;
    addLine(`bank:${bank && bank.bankId}`, text, '', wallNow(), CALLOUT_TTL_MS + 600, true);
    spoken = text.replace(/×/g, ' at ').replace(/\+/g, '');
    sr.textContent = spoken;
    wake();
  }

  // ── FB-014 — the four stunt economy events find their consumers here. A minted right is
  // money the player is owed; a claimed right is the confirm; a completed line contract is an
  // earned name; a bridge is the combo tick. All ride the same quiet scope gate and the same
  // three-line column as every other named act.

  function onSalvageRights(p) {
    if (destroyed) return;
    const st = getState();
    if (!calloutScope(st)) return;
    const amount = Math.max(0, Math.floor(Number(p && p.salvageRights) || 0));
    if (amount <= 0) return;
    const name = trickCalloutName(p);
    if (!name) return;
    addLine(`rights:${p && p.episodeId}`, `SALVAGE RIGHT · ${name}`, `+${amount}`,
      calloutNow(), CALLOUT_TTL_MS + 400, true);
    spoken = `Salvage right, ${amount}. ${trickSpokenText(p)}`;
    sr.textContent = spoken;
    wake();
  }

  function onSalvageRightsClaimed(p) {
    if (destroyed) return;
    const st = getState();
    if (!calloutScope(st)) return;
    const amount = Math.max(0, Math.floor(Number(p && p.salvageRights) || 0));
    if (amount <= 0) return;
    addLine('rights-claimed', 'RIGHTS CLAIMED', `+${amount}`, calloutNow(), CALLOUT_TTL_MS, true);
    spoken = `Rights claimed, ${amount}.`;
    sr.textContent = spoken;
    wake();
  }

  function onLineContract(card) {
    if (destroyed) return;
    const st = getState();
    if (!calloutScope(st)) return;
    const name = card && typeof card.name === 'string' ? card.name : '';
    if (!name) return;
    addLine(`contract:${card && card.contractId}`, `LINE CONTRACT · ${name}`, '',
      calloutNow(), CALLOUT_TTL_MS, false);
    spoken = `Line contract, ${name}.`;
    sr.textContent = spoken;
    wake();
  }

  function onBridgeTick(p) {
    if (destroyed) return;
    const st = getState();
    const scope = calloutScope(st);
    if (!scope) return;
    // In a run the meter's notches already carry the bridge; the line is the adventure's read.
    if (!scope.adventure) return;
    const name = p && typeof p.name === 'string' && p.name ? p.name : 'Bridge';
    addLine(`bridge:${p && p.tick}`, `BRIDGE · ${name}`, '', calloutNow(), CALLOUT_TTL_MS, false);
    spoken = `Bridge, ${name}.`;
    sr.textContent = spoken;
    wake();
  }

  function renderMeter(readout) {
    if (!readout) {
      if (!meter.hidden) meter.hidden = true;
      if (meter.style.display !== 'none') meter.style.display = 'none';
      return;
    }
    if (meter.hidden) meter.hidden = false;
    if (meter.style.display) meter.style.display = '';
    const multText = `×${readout.multiplier.toFixed(2)}`;
    if (mult.textContent !== multText) mult.textContent = multText;
    const namesText = readout.names.join(' → ');
    if (namesLine.textContent !== namesText) namesLine.textContent = namesText;
    if (!Number.isNaN(readout.windowFrac)) scaleFill.style.setProperty('--sf-stuntcall-w', readout.windowFrac.toFixed(3));
    const ptsText = `${readout.points} raw`;
    if (ptsCell.textContent !== ptsText) ptsCell.textContent = ptsText;
    const windowText = `${readout.windowLeftS.toFixed(1)}s window`;
    if (windowCell.textContent !== windowText) windowCell.textContent = windowText;
    const bankedText = `${readout.banked} banked`;
    if (bankedCell.textContent !== bankedText) bankedCell.textContent = bankedText;
    // The two bridge notches sit at the 5 s and 6.5 s marks of the earned window (300/480 ticks).
    const windowTotal = readout.windowLeftS > 0 ? (readout.windowLeftS / readout.windowFrac) : 0;
    for (let i = 0; i < notches.length; i += 1) {
      const at = (5 + 1.5 * (i + 1)) - 1.5; // 5.0 s and 6.5 s
      const show = readout.bridges > i && windowTotal > at && readout.windowFrac > 0;
      const display = show ? '' : 'none';
      if (notches[i].style.display !== display) notches[i].style.display = display;
      if (show) notches[i].style.left = `${Math.min(99, (at / windowTotal) * 100).toFixed(1)}%`;
    }
  }

  /** The whole render step. `now` is wall ms (performance.now scale). Returns true while alive. */
  function update(now) {
    if (destroyed) return false;
    // A hud rebuild wiped the feed slot — re-seat on the same host the first mount used.
    if (root.isConnected === false) seatHost().appendChild(root);
    const st = getState();
    const scope = calloutScope(st);
    if (!scope) {
      if (!root.hidden) {
        root.hidden = true;
        notifyFlightTextGeometryIfChanged();
      }
      return false;
    }
    // FB-012 / DEMO-SWARM-HUD-1 — the style/chain meter lives in ONE place in Swarm (top centre
    // in swarmJuiceHud/survivalHud), so stuntCallout's legacy combo meter stays dark during Swarm
    // and only renders for non-Swarm survival runs. Adventure speaks through the callout lines.
    const combo = !scope.adventure && !isSwarmGlass(st) && st.stunts && typeof st.stunts === 'object'
      ? st.stunts.combo : null;
    const readout = comboReadout(combo, st.tick);
    pruneLines(Number.isFinite(Number(now)) ? Number(now) : wallNow());
    const hasLines = lineNodes.size > 0;
    const wasHidden = root.hidden;
    root.hidden = !hasLines && !readout;
    if (root.hidden) {
      if (!wasHidden) notifyFlightTextGeometryIfChanged();
      return false;
    }
    if (wasHidden) seatClearOfSpeedDial();
    renderMeter(readout);
    return true;
  }

  // getBoundingClientRect forces layout. A worker reply can deliver several callout events in one
  // burst, so line handlers request one shared pre-paint seat instead of repeating these reads.
  // Obstacles are converted into vertical blocked bands only when they overlap the callout column;
  // this keeps a phone status strip at the top from pushing the callout off the top edge.
  const SEAT_MIN_INTERVAL_MS = 250;
  let lastSeatAt = -Infinity;
  let lastSeatNodes = null;
  let seatObstacleNodes = null;
  let seatFramePending = false;
  let seatFrameHandle = null;
  let seatFrameCancel = null;

  // The eleven avoidance targets are HUD/touch singletons. Resolve them once and re-resolve only a
  // node that detached (touch layout swap, recovery remount); a live match is the same element the
  // selector would return. This removes eleven querySelector calls from every seat.
  function resolveSeatObstacleNodes(obstacles) {
    if (seatObstacleNodes === null || seatObstacleNodes.length !== obstacles.length) {
      seatObstacleNodes = obstacles.map(([selector]) => doc.querySelector(selector) || null);
      return seatObstacleNodes;
    }
    for (let i = 0; i < obstacles.length; i++) {
      const node = seatObstacleNodes[i];
      if (node && node.isConnected !== false) continue;
      seatObstacleNodes[i] = doc.querySelector(obstacles[i][0]) || null;
    }
    return seatObstacleNodes;
  }

  function seatClearOfSpeedDial(force = false) {
    const view = doc.defaultView;
    if (!view || typeof doc.querySelector !== 'function' || typeof root.getBoundingClientRect !== 'function') return;
    const obstacles = [
      [SPEED_DIAL_SELECTOR, SPEED_DIAL_CLEARANCE_PX],
      [STABLE_LOAD_SELECTOR, STABLE_LOAD_CLEARANCE_PX],
      [PROMPT_DECK_SELECTOR, PROMPT_DECK_CLEARANCE_PX],
      [OBJECTIVE_SELECTOR, HUD_PRIORITY_CLEARANCE_PX],
      [VITALS_SELECTOR, HUD_PRIORITY_CLEARANCE_PX],
      [RADAR_SELECTOR, HUD_PRIORITY_CLEARANCE_PX],
      [TOUCH_STATUS_SELECTOR, HUD_PRIORITY_CLEARANCE_PX],
      [TOUCH_BUTTONS_SELECTOR, HUD_PRIORITY_CLEARANCE_PX],
      [TOUCH_PAUSE_SELECTOR, HUD_PRIORITY_CLEARANCE_PX],
      [TOUCH_EDGE_SELECTOR, HUD_PRIORITY_CLEARANCE_PX],
      [TOUCH_DOCK_SELECTOR, HUD_PRIORITY_CLEARANCE_PX],
    ];
    const nodes = resolveSeatObstacleNodes(obstacles);
    const seatNow = calloutNow();
    const unchanged = lastSeatNodes !== null && nodes.every((node, i) => node === lastSeatNodes[i]);
    if (!force && unchanged && seatNow - lastSeatAt < SEAT_MIN_INTERVAL_MS) {
      // No geometry moved: the previous seat already published this exact box. Do not force a
      // layout read just to re-publish an unchanged key.
      return;
    }
    lastSeatNodes = nodes.slice();
    lastSeatAt = seatNow;
    const ownRect = root.getBoundingClientRect();
    const viewportHeight = Number(view.innerHeight);
    const ownWidth = Number(ownRect.width ?? (ownRect.right - ownRect.left));
    const ownHeight = Number(ownRect.height ?? (ownRect.bottom - ownRect.top));
    if (!(ownWidth > 0) || !(ownHeight > 0) || !(viewportHeight > 0)) return;
    const viewportTop = Math.min(8, viewportHeight / 2);
    const viewportBottom = Math.max(viewportTop, viewportHeight - viewportTop);
    const blocked = [];
    let hasOverlappingObstacle = false;
    for (let i = 0; i < obstacles.length; i++) {
      const node = nodes[i];
      if (!node || typeof node.getBoundingClientRect !== 'function') continue;
      const rect = node.getBoundingClientRect();
      const rectWidth = Number(rect.width ?? (rect.right - rect.left));
      const rectHeight = Number(rect.height ?? (rect.bottom - rect.top));
      if (!(rectWidth > 0) || !(rectHeight > 0)
        || rect.left >= ownRect.right || rect.right <= ownRect.left
        || rect.bottom <= viewportTop || rect.top >= viewportBottom) continue;
      hasOverlappingObstacle = true;
      const clearance = obstacles[i][1];
      blocked.push({
        top: Math.max(viewportTop, rect.top - clearance),
        bottom: Math.min(viewportBottom, rect.bottom + clearance),
      });
    }
    blocked.sort((a, b) => a.top - b.top || a.bottom - b.bottom);
    const bands = [];
    let cursor = viewportTop;
    for (const band of blocked) {
      if (band.top > cursor) bands.push({ top: cursor, bottom: band.top });
      cursor = Math.max(cursor, band.bottom);
      if (cursor >= viewportBottom) break;
    }
    if (cursor < viewportBottom) bands.push({ top: cursor, bottom: viewportBottom });

    const authoredTop = viewportHeight - viewportHeight * 0.32 - ownHeight;
    let selectedTop = null;
    let selectedDistance = Infinity;
    for (const band of bands) {
      if (band.bottom - band.top < ownHeight) continue;
      const top = Math.max(band.top, Math.min(authoredTop, band.bottom - ownHeight));
      const distance = Math.abs(top - authoredTop);
      if (distance < selectedDistance) {
        selectedTop = top;
        selectedDistance = distance;
      }
    }

    if (selectedTop == null) {
      if (root.style.bottom) root.style.bottom = '';
      if (root.style.opacity !== '0') root.style.opacity = '0';
      const postSeatRect = root.getBoundingClientRect();
      notifyFlightTextGeometryIfChanged(postSeatRect);
      return;
    }

    if (root.style.opacity === '0') root.style.opacity = '';
    let nextBottom = '';
    if (hasOverlappingObstacle && Math.abs(selectedTop - authoredTop) >= 1) {
      const bottom = Math.round(viewportHeight - selectedTop - ownHeight);
      nextBottom = selectedTop < authoredTop
        ? `max(32vh, ${bottom}px)`
        : `min(32vh, ${bottom}px)`;
    }
    if (root.style.bottom !== nextBottom) root.style.bottom = nextBottom;
    // Publish the actual post-placement box so HUD readers never chase the stale pre-seat rect.
    const postSeatRect = root.getBoundingClientRect();
    notifyFlightTextGeometryIfChanged(postSeatRect);
  }

  // Worker replies can deliver several presentation events in one burst. Keep their text and
  // live-region receipts synchronous, but coalesce the shared HUD layout read to one pre-paint
  // callback so each event does not independently query and measure the same obstacles.
  function scheduleSeatClearOfSpeedDial(force = false) {
    if (destroyed || seatFramePending) return;
    const view = doc.defaultView;
    const raf = (view && view.requestAnimationFrame) || globalThis.requestAnimationFrame;
    if (typeof raf !== 'function') {
      seatClearOfSpeedDial(force);
      return;
    }
    seatFramePending = true;
    seatFrameCancel = (view && view.cancelAnimationFrame)
      ? view.cancelAnimationFrame.bind(view)
      : (typeof globalThis.cancelAnimationFrame === 'function'
        ? globalThis.cancelAnimationFrame.bind(globalThis) : null);
    seatFrameHandle = raf.call(view || globalThis, () => {
      seatFramePending = false;
      seatFrameHandle = null;
      seatFrameCancel = null;
      if (!destroyed && !root.hidden) seatClearOfSpeedDial(force);
    });
  }

  const layoutResizeView = doc.defaultView;
  const onLayoutResize = () => scheduleSeatClearOfSpeedDial(true);
  if (layoutResizeView && typeof layoutResizeView.addEventListener === 'function') {
    layoutResizeView.addEventListener('resize', onLayoutResize);
  }

  function wake() {
    if (destroyed || frameOff || typeof requestAnimationFrame !== 'function') return;
    // The ORRERY scheduler drops a listener whose step returns false, so clear the stale handle
    // here — otherwise the layer could never re-arm after its first dark frame.
    frameOff = onFrame((now) => {
      const keep = update(typeof now === 'number' ? now : wallNow());
      if (!keep && frameOff) { frameOff(); frameOff = null; }
      return keep;
    });
  }

  const unsubs = [];
  // word -> { count, until } — the physics-cause counters that ride the same TTL the
  // line does, so "SLAMMED ×4" is four kills inside one beat, not a lifetime total.
  const causeRuns = new Map();
  function onSwarmKill(p) {
    if (destroyed) return;
    const st = getState();
    const scope = calloutScope(st);
    // Runs only: the word stream is swarm-authored, and adventure has no swarm bus events.
    if (!scope || scope.adventure) return;
    // Swarm glass (S2/S3): in a live Swarm round the juice lane already speaks each kill —
    // the Adventure-side register never draws it.
    if (isSwarmGlass(st)) return;
    if (!p) return;
    // Friendly fire already has its own announcer beat (COLLATERAL); the teaching lane is the
    // player's own physics kills. Excluded on the payload flag, never on a word.
    if (p.friendlyFire === true) return;
    if (!SWARM_TEACHING_CAUSES.has(p.cause)) return;
    const word = p.word;
    if (typeof word !== 'string' || word.length === 0) return;
    const now = calloutNow();
    let rec = causeRuns.get(word);
    if (!rec || rec.until <= now) rec = { count: 0 };
    // S3 fair credit: the run counts credited BODIES, not receipts — a brood batch
    // arrives as one receipt carrying its body count.
    rec.count += Math.max(1, Math.trunc(Number(p.count) || 1));
    rec.until = now + CALLOUT_TTL_MS;
    causeRuns.set(word, rec);
    addLine('log:swarm:killPopup', `ARENA: ${word.toUpperCase()}`,
      rec.count > 1 ? `×${rec.count}` : '', now, CALLOUT_TTL_MS, false);
    spoken = rec.count > 1 ? `${word.toLowerCase()}, ${rec.count} in a row` : word.toLowerCase();
    sr.textContent = spoken;
    wake();
  }
  if (bus && typeof bus.on === 'function') {
    unsubs.push(bus.on('hud:layoutChanged', () => {
      if (!root.hidden) scheduleSeatClearOfSpeedDial(true);
    }));
    unsubs.push(bus.on('stunt:trickDetected', (t) => onTrick(t)));
    unsubs.push(bus.on('stunt:trickAmended', (t) => onTrick(t)));
    unsubs.push(bus.on('stunt:styleBanked', (b) => onBank(b)));
    unsubs.push(bus.on('massline:selfSling', () => {
      // The Line speaks one grammar (director 2026-11-23): no SELF-SLING callout and no +N score.
    }));
    // FB-014 — the minted right, its claim, the completed line contract and the combo bridge
    // tick were emit-only. The callout column is their eye; the ship ledger (FB-014's projector)
    // is their record.
    unsubs.push(bus.on('stunt:salvageRights', (p) => onSalvageRights(p)));
    unsubs.push(bus.on('stunt:salvageRightsClaimed', (p) => onSalvageRightsClaimed(p)));
    unsubs.push(bus.on('stunt:lineContractCompleted', (p) => onLineContract(p)));
    unsubs.push(bus.on('stunt:bridge', (p) => onBridgeTick(p)));
    // Silent seams: the event itself had no subscriber that a pilot could see or hear.
    // Rule 4, "once, then quieter": the first latch and the first throw of a run earn a centre word;
    // after that the sound, the camera and the line itself carry it. Reset with the run.
    const firstBeatsSaid = new Set();
    const FIRST_BEAT_NAMES = new Set(['LATCHED', 'THROWN', 'CRUSHED', 'LOST']);
    for (const ev of ['run:started', 'game:newGame', 'save:loaded']) unsubs.push(bus.on(ev, () => firstBeatsSaid.clear()));
    const speak = (line) => {
      if (!line) return;
      if (FIRST_BEAT_NAMES.has(line.name) && firstBeatsSaid.has(line.name)) return;
      // Swarm glass (S2 task 3) + X3 Adventure glass: a moment draws only when it reads as a
      // plain ≤3-word callout — LOG registers, snag/ride/strain telemetry and mass figures never
      // reach the lane in either mode.
      if ((isSwarmGlass(state) || isAdventureFlight(state)) && !plainCallout(line.name)) return;
      // Swarm: a first-beat word is spoken in the centre lane by the announcer (it outranks kill
      // words there, ~1.3 s, then hands back). The column below stays for Adventure.
      if (FIRST_BEAT_NAMES.has(line.name) && isSwarmGlass(state) && bus) {
        firstBeatsSaid.add(line.name);
        bus.emit('swarm:announce', { kind: 'firstbeat', text: line.name, count: 1 });
        return;
      }
      // Swarm: a first-beat word is spoken in the centre lane by the announcer (it outranks kill
      // words there, ~1.3 s, then hands back). The column below stays for Adventure.
      if (FIRST_BEAT_NAMES.has(line.name) && isSwarmGlass(state) && bus) {
        firstBeatsSaid.add(line.name);
        bus.emit('swarm:announce', { kind: 'firstbeat', text: line.name, count: 1 });
        return;
      }
      // Adventure: the same word in the same upper-centre seat (firstBeatCentre.js), same voice.
      if (FIRST_BEAT_NAMES.has(line.name) && bus) {
        firstBeatsSaid.add(line.name);
        bus.emit('callout:firstBeat', { text: line.name });
        return;
      }
      // One callout voice: a first-beat word is the verb landing (priority 3); the physics
      // narrator and sense lines are quieter (1) and give way to a live higher word.
      if (!claimCalloutVoice(`stunt:${line.key}`, FIRST_BEAT_NAMES.has(line.name) ? 3 : 1, CALLOUT_TTL_MS)) return;
      if (FIRST_BEAT_NAMES.has(line.name)) firstBeatsSaid.add(line.name);
      // The first-beat word is one word; the speed figure belongs to the details surfaces.
      if (FIRST_BEAT_NAMES.has(line.name)) line = { ...line, detail: '' };
      addLine(line.key, line.name, line.detail, calloutNow(), CALLOUT_TTL_MS, false);
      spoken = line.detail ? `${line.name.toLowerCase()} ${line.detail}` : line.name.toLowerCase();
      sr.textContent = spoken;
      wake();
    };
    const onHandlineSense = (eventName) => (payload) => {
      if (destroyed) return;
      if (!calloutScope(getState())) return;
      speak(handlineSenseLine(eventName, payload));
    };
    const onOwnedSense = (eventName, owns) => (payload) => {
      if (destroyed) return;
      const st = getState();
      if (!calloutScope(st)) return;
      if (typeof owns === 'function' && !owns(st, payload || {})) return;
      speak(handlineSenseLine(eventName, payload));
    };
    // W-LOG 502 — LOG, the physics narrator: one declarative register line per cause-aware event.
    // Same callout lane (its ~3 s fade is the authored TTL); silent inside terminal zones.
    const onLogEvent = (eventName) => (payload) => {
      if (destroyed) return;
      const st = getState();
      const scope = calloutScope(st);
      if (!scope || physicsLogSilent(st)) return;
      // physics:impact is a room-wide receipt, emitted for any energetic contact pair. LOG is
      // the player's feed, so NPC-versus-NPC impacts must not refresh its register every tick.
      if (eventName === 'physics:impact' && payload.playerInvolved !== true
        && (st.playerId == null || (payload.aId !== st.playerId && payload.bId !== st.playerId
          && payload.causalActorId !== st.playerId))) return;
      // These lien events cover the whole sector. The flight register speaks only when the
      // physical clamp or filing concerns this ship; player-specific paid/cut receipts remain.
      if ((eventName === 'vael:lienClamped' || eventName === 'vael:lienThrown')
        && payload?.hostId !== st.playerId) return;
      if ((eventName === 'helix:lienFiled' || eventName === 'helix:lienStuck')
        && payload?.shipId !== st.playerId) return;
      // Durable world bookkeeping is global; Adventure's personal register is not.
      // Read the canonical receipt's involvement/ownership facts, never a current
      // occupant of a victim id or an invented proximity/witness relationship.
      if (scope.adventure && (eventName === 'lossLedger:recorded' || eventName === 'aftermathWreck:recorded')) {
        const record = payload || {};
        const playerCause = record.killedByPlayer === true;
        const ownHull = record.playerWreck === true || record.source === 'player:death'
          || record.sitePlayerOwned === true;
        const ownAutomation = eventName === 'lossLedger:recorded'
          && (record.source === 'automation:assetLost' || record.source === 'automation:outpostRaided');
        if (!playerCause && !ownHull && !ownAutomation) return;
      }
      // Swarm's cause lane already files this same kill word, including its run count.
      // The two durable world records need no additional flight-register receipt during
      // this fast arena: their owners still record them normally.
      if (eventName === 'swarm:killPopup') return;
      if (!scope.adventure && isSwarmRuleset(scope.run.ruleset)
        && (eventName === 'lossLedger:recorded' || eventName === 'aftermathWreck:recorded')) return;
      const line = physicsLogLine(eventName, payload || {});
      if (!line) return;
      speak({ key: `log:${eventName}`, name: line, detail: '' });
    };
    for (const ev of PHYSICS_LOG_EVENTS) unsubs.push(bus.on(ev, onLogEvent(ev)));
    unsubs.push(bus.on('massline:releaseWindow', onHandlineSense('massline:releaseWindow')));
    unsubs.push(bus.on('massline:rideStarted', onHandlineSense('massline:rideStarted')));
    unsubs.push(bus.on('tether:snagCleared', onHandlineSense('tether:snagCleared')));
    unsubs.push(bus.on('massline:throw', onHandlineSense('massline:throw')));
    unsubs.push(bus.on('tether:cut', (payload) => {
      const st = getState();
      const target = st && st.entities && payload && payload.targetId != null ? st.entities.get(payload.targetId) : null;
      if (!target || (target.type !== 'station' && target.type !== 'asteroid' && target.type !== 'pickup') || (target.type === 'asteroid' && target.data && target.data.isChunk)) return;
      onHandlineSense('anchor:released')(payload);
    }));
    unsubs.push(bus.on('tether:broke', (payload) => {
      const me = getState() && getState().playerId;
      if (me == null || !payload || (payload.ownerId !== me && payload.controllerId !== me && payload.actorId !== me)) return;
      onHandlineSense('tether:broke')(payload);
    }));
    // First kill by physics (a thrown body, a rock, a wall): CRUSHED, once per run, Adventure only —
    // Swarm's own cause lane already names every kill. A gun kill keeps the world-anchored DESTROYED.
    unsubs.push(bus.on('entity:killed', (payload) => {
      if (destroyed || !payload) return;
      const st = getState();
      const scope = calloutScope(st);
      if (!scope || !scope.adventure || payload.killerId == null || payload.killerId !== st.playerId) return;
      const cause = styleCauseFromKill(payload);
      if (cause !== 'collision' && cause !== 'terrain') return;
      speak({ key: 'first-crushed', name: 'CRUSHED', detail: '' });
    }));
    // Only the pilot's own latch speaks (a flail or an NPC line is not the player's first success).
    unsubs.push(bus.on('tether:latched', (payload) => {
      const st = getState();
      if (!st || !payload || payload.flail === true || payload.sourceId !== st.playerId) return;
      onHandlineSense('tether:latched')(payload);
    }));
    unsubs.push(bus.on('tether:snapCatch', onHandlineSense('tether:snapCatch')));
    unsubs.push(bus.on('tether:reelPump', onHandlineSense('tether:reelPump')));
    unsubs.push(bus.on('tether:whipImpact', onHandlineSense('tether:whipImpact')));
    unsubs.push(bus.on('massline:sweepImpact', onHandlineSense('massline:sweepImpact')));
    unsubs.push(bus.on('massline:bridleCut', onHandlineSense('massline:bridleCut')));
    unsubs.push(bus.on('well:fling', onOwnedSense('well:fling', (st, payload) =>
      payload.targetId === st.playerId || payload.victimId === st.playerId)));
    unsubs.push(bus.on('weapons:inertialShunt', onOwnedSense('weapons:inertialShunt', (st, payload) =>
      payload.shunterId === st.playerId || payload.targetId === st.playerId)));
    // SFQ-B033 — the status the player is wearing, and a bomb they primed, say the payoff.
    unsubs.push(bus.on('combat:statusApplied', (payload) => {
      if (destroyed) return;
      const st = getState();
      if (!calloutScope(st) || !payload || payload.targetId !== st.playerId) return;
      const line = statusPayoffLine(payload.statusId);
      if (!line) return;
      if (line.clears) {
        for (let i = 0; i < line.clears.length; i++) dismissLine(line.clears[i]);
      }
      const rawStacks = Number(payload.stacks);
      const stacks = Number.isFinite(rawStacks) ? Math.max(1, Math.floor(rawStacks)) : 1;
      const previous = heardStatuses.get(payload.statusId);
      const tick = Number(st.tick) || 0;
      heardStatuses.set(payload.statusId, { stacks,
        expiresTick: Number.isFinite(payload.expiresTick) ? payload.expiresTick : tick + 60 });
      // A refreshed field status is still the same condition. Speak onset and
      // increased severity; never hammer the reading floor once per damage tick.
      if (previous && previous.expiresTick > tick && previous.stacks >= stacks) return;
      const detail = stacks > 1 ? `${line.detail} ×${stacks}` : line.detail;
      speak(detail === line.detail ? line : { key: line.key, name: line.name, detail });
    }));
    unsubs.push(bus.on('combat:statusExpired', (payload) => {
      if (destroyed || !payload || payload.targetId !== getState()?.playerId) return;
      heardStatuses.delete(payload.statusId);
      const line = statusPayoffLine(payload.statusId);
      if (line) dismissLine(line.key, line.name);
    }));
    for (const event of ['game:newGame', 'save:loaded']) unsubs.push(bus.on(event, () => {
      heardStatuses.clear();
      // The run maps ride the same session — a leftover count must not greet the next run.
      causeRuns.clear();
      renderMeter(null);
      for (const entry of lineNodes.values()) if (entry.node.parentNode) entry.node.parentNode.removeChild(entry.node);
      lineNodes.clear();
      sr.textContent = '';
      if (!root.hidden) {
        root.hidden = true;
        notifyFlightTextGeometryIfChanged();
      }
    }));
    unsubs.push(bus.on('bombs:primed', (payload) => {
      if (destroyed) return;
      const st = getState();
      if (!calloutScope(st) || !payload || payload.ownerId !== st.playerId) return;
      speak(bombPrimeLine(payload));
    }));
    // SWARM-03 — the physics cause tag, on the lane that already names tricks.
    unsubs.push(bus.on('swarm:killPopup', (p) => onSwarmKill(p)));
    unsubs.push(bus.on('run:ended', () => {
      for (const entry of lineNodes.values()) {
        if (entry.node.parentNode) entry.node.parentNode.removeChild(entry.node);
      }
      lineNodes.clear();
      causeRuns.clear();
      if (!root.hidden) {
        root.hidden = true;
        notifyFlightTextGeometryIfChanged();
      }
    }));
    unsubs.push(bus.on('run:resultsReady', () => {
      for (const entry of lineNodes.values()) {
        if (entry.node.parentNode) entry.node.parentNode.removeChild(entry.node);
      }
      lineNodes.clear();
      causeRuns.clear();
      if (!root.hidden) {
        root.hidden = true;
        notifyFlightTextGeometryIfChanged();
      }
    }));
  }

  return {
    root,
    update,
    active: () => !destroyed && !root.hidden,
    setFlightTextGeometryChangeListener(listener) {
      flightTextGeometryChangeListener = typeof listener === 'function' ? listener : null;
      lastFlightTextGeometryKey = '';
    },
    announceStroke(stroke) {
      if (destroyed) return false;
      const st = getState();
      if (!calloutScope(st)) return false;
      const line = strokeGradeLine(stroke);
      if (!line) return false;
      // Swarm glass (S2): draw-stroke grades are Adventure telemetry — never in the round.
      // X3: in Adventure flight only a plain-word grade survives; the jargon registers drop.
      if ((isSwarmGlass(st) || isAdventureFlight(st)) && !plainCallout(line.name)) return false;
      const now = calloutNow();
      const seen = lineNodes.has(line.key);
      addLine(line.key, line.name, line.detail, now, CALLOUT_TTL_MS, false);
      if (!seen) {
        spoken = line.detail ? `${line.name.toLowerCase()} ${line.detail}` : line.name.toLowerCase();
        sr.textContent = spoken;
      }
      wake();
      return true;
    },
    destroy() {
      destroyed = true;
      if (layoutResizeView && typeof layoutResizeView.removeEventListener === 'function') {
        layoutResizeView.removeEventListener('resize', onLayoutResize);
      }
      if (!root.hidden) {
        root.hidden = true;
        notifyFlightTextGeometryIfChanged();
      }
      flightTextGeometryChangeListener = null;
      if (seatFramePending && seatFrameCancel && seatFrameHandle != null) {
        try { seatFrameCancel(seatFrameHandle); } catch (_) { /* frame already retired */ }
      }
      seatFramePending = false;
      seatFrameHandle = null;
      seatFrameCancel = null;
      if (frameOff) { frameOff(); frameOff = null; }
      for (const off of unsubs) {
        if (typeof off === 'function') off();
      }
      unsubs.length = 0;
      if (root.parentNode) root.parentNode.removeChild(root);
    },
  };
}

/* --- the crucible.js mount. -------------------------------------------------------------------
 * The door mounts the layer before a run starts and the results screen releases it when the run
 * is fully told; both are crucible.js's own surfaces, so the flight HUD stays untouched. Between
 * the two, the layer lives on its own bus subscriptions and hides itself whenever the scope gate
 * (live survival run, flight mode, nothing modal) does not hold. */

let liveCallout = null;

/** Idempotent mount used by the Crucible door and results screens. */
export function ensureStuntCallout(ctx) {
  if (liveCallout) {
    liveCallout.setFlightTextGeometryChangeListener?.(ctx && ctx.onFlightTextGeometryChange);
    return liveCallout;
  }
  liveCallout = createStuntCallout({
    state: ctx && ctx.state,
    bus: ctx && ctx.bus,
    host: ctx && ctx.host,
    doc: ctx && ctx.doc,
    onFlightTextGeometryChange: ctx && ctx.onFlightTextGeometryChange,
  });
  return liveCallout;
}

/** The massline HUD calls this the frame a completed stroke first lands. No live callout, no speech. */
export function announceStrokeGrade(stroke) {
  if (!liveCallout || typeof liveCallout.announceStroke !== 'function') return false;
  return liveCallout.announceStroke(stroke);
}

/** Release the mount (results screen dispose). Dormant-after-menu sessions re-ensure on next door. */
export function releaseStuntCallout() {
  if (!liveCallout) return;
  liveCallout.destroy();
  liveCallout = null;
}

/** Test seam: collect the layer's visible text in DOM order. */
export function calloutTextFor(root) {
  return collectText(root, []).join(' ');
}
