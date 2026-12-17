// DEMO-SWARM-HUD-2 — Swarm's dedicated arcade HUD layer over the shared flight HUD.
//
// Layout (1280x720, middle 60% completely open; shared bottom-left flight cluster, power rail
// and bottom-right radar untouched):
//   1. Top edge, full width — 6 px molten Foundry orange XP bar with white-hot leading tip;
//      `LV N` in the display face at the left end; `LEVEL N` riding centre ~1.2 s on level-up;
//      `+1 pick` pulsing once at the right end, settling to quiet `1 pick` / `2 picks`.
//   2. Top centre — the Round Plate: small-caps `ROUND N` over the authored round name in the
//      display face, plus hostiles left (`12 left`) or `NEXT ROUND` countdown between rounds.
//      In a boss round, the lit Boss Machine-Plate takes this seat with a heavy segmented bar.
//      The plate never leaves its seat: a transient round/boss banner, FIGHT word or clear tally
//      is an event line one row BELOW it.
//   3. Directly under the Round/Boss plate — the Chain, only while live: a multiplier (`×2`,
//      `×3`, ...) that climbs visibly, a quiet "· Scrap" once that multiplier pays, and at
//      most one short line in Madame Kiln's voice.
//   4. Top right — Scrap (machined chip icon + big tabular numeral), quiet Score beneath it,
//      and a transient room-kill multiplier (`×2.5`) flash beside Scrap when the room pays.
//      An earned award seats one short mechanical notch (`+120`) at the plate's edge and travels
//      into the Scrap total, which already reads the final figure (FX-20).
//
// Ownership (FX-20): ONE instance per live Swarm run, mounted by uiRoot's frame route for every
// phase of the run (flight, pause, dock, victory, ended) and dropped on exit, restart and a
// change of game kind. survivalHud.swarmRunView composes the view; swarmJuiceHud keeps only the
// transient lane (banners, slams, the tally, kill pops) and publishes its boss model first.
//
// Engineering contracts:
//   - Read-only presentation: never writes state.run, never emits gameplay intents.
//   - Zero layout reads (getBoundingClientRect, offsetWidth...) and zero querySelector in update().
//   - Writes DOM only on change via hudFieldsUnchanged (src/ui/hudSkipUnchanged.js) + slot caches.
//   - All bar fills move by transform: scaleX(...) / translateX(...), never style.width.
//   - Reduced motion (sf-reduce-motion, sf-reduce-flash, prefers-reduced-motion, arcadeEffects=reduced):
//     no flash, pulse, or climb pop; all words still update immediately.

import { ensureStyle } from './kit/style.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { isSwarmDeepRun, isSwarmRuleset } from '../systems/survivalSwarm.js';
import { CIRCUIT_ROUNDS_PER_STAGE, CIRCUIT_STAGE_COUNT } from '../systems/survivalCircuit.js';
import { hudFieldsUnchanged } from './hudSkipUnchanged.js';
import { requestUiFrame } from './uiFrameClock.js';
import { createSpring, reducedMotion } from './orrery/motion.js';

// Lightweight integer grouping (no Intl machinery per rolling frame): 1860 -> "1,860".
function formatRollInt(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  if (v < 1000) return String(v);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Critically damped ~200 ms number spring (tabular numerals never shift column widths).
const ROLL_NUMBER_SPRING = Object.freeze({ k: 340, c: 37 });

export const SWARM_HUD_STYLE_ID = 'sf-swhud-css';
export const SWARM_HUD_BODY_CLASS = 'sf-swarm-hud';
/** Room kills in Swarm pay 2.5× Scrap and XP (04_SWARM.md §2, survivalRewards SWARM_ROOM_KILL_PAY). */
export const SWARM_ROOM_KILL_MULTIPLIER = 2.5;
/** How long the room-kill multiplier badge flashes beside Scrap, in sim seconds. */
export const SWARM_ROOM_KILL_FLASH_S = 1.1;
/** How long the fresh `+1 pick` chip stays in its pulsing beat after a level-up, in sim seconds. */
export const SWARM_PICK_PULSE_S = 1.2;

/**
 * Exact physical/room cause phrases published by survivalRewards on `run:awarded`, plus raw
 * room cause tags. Only these count as "a kill paid by the room" (×2.5 Scrap).
 */
const ROOM_KILL_PHRASES = new Set([
  'Ram',
  'The environment',
  'Thrown mass',
  'Massline whip',
  'Ram Plate',
  'Tow Flail',
  'The arena',
  'Collision',
  'Chain blast',
]);
const ROOM_KILL_CAUSES = new Set([
  'terrain',
  'collision',
  'thrown',
  'hazard',
  'field',
  'explosive',
  'terrain_collision',
  'ship_collision',
  'body_collision',
  'massline_throw',
  'rope_throw',
  'massline_whip',
  'direct_contact',
  'environment',
  'chain_detonation',
]);

export function isRoomKillCausePhrase(causePhrase) {
  if (typeof causePhrase !== 'string' || !causePhrase) return false;
  if (ROOM_KILL_PHRASES.has(causePhrase)) return true;
  return ROOM_KILL_CAUSES.has(causePhrase.toLowerCase());
}

/** Small-caps kicker above the round's display name (e.g. `ROUND 6`, `ROUND 31 · DEEP`). */
export function formatSwarmRoundKicker(run, circuitRound = null, overtime = false) {
  const wave = Math.max(1, (run && run.wave) || 1);
  if (circuitRound) {
    return `STAGE ${circuitRound.stage}/${CIRCUIT_STAGE_COUNT} · ROUND ${circuitRound.localRound}/${CIRCUIT_ROUNDS_PER_STAGE}`;
  }
  if (overtime) return `OVERTIME · ROUND ${wave}`;
  return isSwarmDeepRun(run) ? `ROUND ${wave} · DEEP` : `ROUND ${wave}`;
}

/** Authored round name in the display face (e.g. `Mind the Gap`, `Iron Maw`, `The Charge`). */
export function formatSwarmRoundName(run, fallbackArena = 'Madame Kiln’s Foundry', waveOverride = null) {
  const wave = Number.isInteger(waveOverride) && waveOverride >= 1
    ? waveOverride
    : Math.max(1, (run && run.wave) || 1);
  if (isSwarmDeepRun(run)) return 'Deep Water';
  const course = swarmCourseFor(wave, run?.arenaId);
  if (course && typeof course.name === 'string' && course.name) return course.name;
  return fallbackArena || 'Swarm';
}

/** Right-end XP pick chip copy: `+1 pick` on the level-up beat, then quiet `1 pick` / `2 picks`. */
export function formatSwarmPickLabel(banked, freshPulse = false, freshDelta = 1) {
  const n = Number.isInteger(banked) ? Math.max(0, banked) : 0;
  if (n <= 0) return '';
  if (freshPulse) {
    const d = Number.isInteger(freshDelta) && freshDelta > 1 ? freshDelta : 1;
    return d === 1 ? '+1 pick' : `+${d} picks`;
  }
  return n === 1 ? '1 pick' : `${n} picks`;
}

/** Format multiplier cleanly (`×2.5`, `×5`, never `×2.50`). */
export function formatRoomMultiplier(mult = SWARM_ROOM_KILL_MULTIPLIER) {
  const n = Number(mult);
  if (!Number.isFinite(n) || n <= 1) return '';
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? `×${rounded}` : `×${rounded.toFixed(1)}`;
}

function quantScale(value) {
  const raw = Number.isFinite(value) ? value : 0;
  const bounded = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  return Math.round(bounded * 1000) / 1000;
}

const SCRAP_CHIP_SVG = '<svg class="sf-swhud__chip-svg" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">'
  + '<polygon points="5,1.8 15,1.8 18.2,5.6 18.2,14.4 15,18.2 5,18.2 1.8,14.4 1.8,5.6" fill="#ff6a2b" stroke="#ffd98c" stroke-width="1.2"/>'
  + '<polygon points="6.6,4.8 13.4,4.8 15.2,7.2 15.2,12.8 13.4,15.2 6.6,15.2 4.8,12.8 4.8,7.2" fill="none" stroke="#18100a" stroke-width="1.2"/>'
  + '<rect x="8.1" y="8.1" width="3.8" height="3.8" fill="#120b07"/>'
  + '</svg>';

/**
 * True while a Swarm run owns the run display: any live phase, paused, docked or ended, until the
 * run goes inactive or the player is back at the menu. Pure.
 */
export function isSwarmRunDisplayed(state) {
  const run = state && state.run;
  if (!run || run.kind !== 'survival' || run.phase === 'inactive' || !isSwarmRuleset(run.ruleset)) return false;
  return state.mode !== 'menu' && state.mode !== 'loading';
}

export function createSwarmHudLayer() {
  let dom = null;
  const cache = Object.create(null);
  let lastStateRef = null;
  let lastChainBump = 0;
  let chainBumpPhase = '';
  let lastPickPulseAt = -Infinity;
  let pickPulsePhase = '';
  let lastRoomFlashAt = -Infinity;
  let roomFlashPhase = '';
  let lastXpFlashAt = -Infinity;
  let xpFlashPhase = '';
  let lastAwardSeq = 0;
  let awardPhase = '';
  const swapPhases = Object.create(null);

  function createCounterSpring(getNode) {
    let targetInt = 0;
    let targetText = '0';
    let seated = false;
    const spring = createSpring({
      value: 0,
      preset: ROLL_NUMBER_SPRING,
      precision: 0.002,
      onUpdate: (v) => {
        const node = getNode();
        if (!node) return;
        const rounded = Math.max(0, Math.round(v));
        setText(node, rounded === targetInt ? targetText : formatRollInt(rounded));
      },
    });
    return {
      set(val, formatted, instant) {
        const nextInt = Math.max(0, Math.round(val));
        targetInt = nextInt;
        targetText = formatted == null ? formatRollInt(nextInt) : String(formatted);
        const snap = instant || !seated || reducedMotion();
        seated = true;
        spring.set(nextInt, { instant: snap });
        if (snap) {
          const node = getNode();
          if (node) setText(node, targetText);
        }
      },
      reset() {
        spring.stop();
        seated = false;
      },
      stop() {
        spring.stop();
      },
    };
  }
  const scrapRoll = createCounterSpring(() => dom && dom.scrapNum);
  const scoreRoll = createCounterSpring(() => dom && dom.scoreNum);

  function resetCache() {
    for (const k of Object.keys(cache)) delete cache[k];
    for (const k of Object.keys(swapPhases)) delete swapPhases[k];
    lastChainBump = 0;
    chainBumpPhase = '';
    lastPickPulseAt = -Infinity;
    pickPulsePhase = '';
    lastRoomFlashAt = -Infinity;
    roomFlashPhase = '';
    lastXpFlashAt = -Infinity;
    xpFlashPhase = '';
    lastAwardSeq = 0;
    awardPhase = '';
    scrapRoll.reset();
    scoreRoll.reset();
  }

  function setText(node, text) {
    if (!node) return;
    const val = text == null ? '' : String(text);
    const key = `${node.__swKey}:t`;
    if (cache[key] === val) return;
    cache[key] = val;
    node.textContent = val;
  }

  // Crossfade + subtle vertical slide when round/boss/chain copy changes after initial seat.
  function setTextSwap(node, text, reduced, instant) {
    if (!node) return;
    const val = text == null ? '' : String(text);
    const key = `${node.__swKey}:t`;
    if (cache[key] === val) return;
    const hadPrev = cache[key] !== undefined && cache[key] !== '';
    cache[key] = val;
    node.textContent = val;
    if (reduced || instant || !val || !hadPrev) {
      setData(node, 'swap', '');
    } else {
      const next = swapPhases[key] === 'a' ? 'b' : 'a';
      swapPhases[key] = next;
      setData(node, 'swap', next);
    }
  }

  // Weak-point pips: one small lamp per authored plate, lit while attached. `pips` is a string
  // of '1'/'0' (attached/torn); the children are rebuilt only when the string changes.
  function setPips(node, pips) {
    if (!node) return;
    const val = pips == null ? '' : String(pips);
    const key = `${node.__swKey}:pips`;
    if (cache[key] === val) return;
    cache[key] = val;
    node.hidden = val === '';
    while (node.firstChild) node.removeChild(node.firstChild);
    for (let i = 0; i < val.length; i++) {
      const pip = document.createElement('span');
      pip.className = 'sf-swhud__boss-pip';
      pip.dataset.attached = val[i];
      node.appendChild(pip);
    }
  }

  function setPhaseTicks(node, ticks) {
    const value = ticks || '';
    const key = `${node.__swKey}:ticks`;
    if (cache[key] === value) return;
    cache[key] = value;
    while (node.firstChild) node.removeChild(node.firstChild);
    for (const fraction of value.split(',').map(Number)) {
      if (!(fraction > 0 && fraction < 1)) continue;
      const tick = document.createElement('span');
      tick.className = 'sf-swhud__boss-tick';
      tick.style.left = `${fraction * 100}%`;
      node.appendChild(tick);
    }
  }

  function setHidden(node, hidden) {
    if (!node) return;
    const next = !!hidden;
    const key = `${node.__swKey}:h`;
    if (cache[key] === next) return;
    cache[key] = next;
    node.hidden = next;
  }

  function setAttr(node, name, value) {
    if (!node) return;
    const val = value == null ? null : String(value);
    const key = `${node.__swKey}:a:${name}`;
    if (cache[key] === val) return;
    cache[key] = val;
    if (val === null) {
      if (typeof node.removeAttribute === 'function') node.removeAttribute(name);
    } else if (typeof node.setAttribute === 'function') {
      node.setAttribute(name, val);
    }
  }

  function setData(node, prop, value) {
    if (!node || !node.dataset) return;
    const val = value == null ? '' : String(value);
    const key = `${node.__swKey}:d:${prop}`;
    if (cache[key] === val) return;
    cache[key] = val;
    if (val === '') delete node.dataset[prop];
    else node.dataset[prop] = val;
  }

  function setScaleX(node, value) {
    if (!node || !node.style) return;
    const q = quantScale(value);
    const key = `${node.__swKey}:sx`;
    if (cache[key] === q) return;
    cache[key] = q;
    node.style.transform = `scaleX(${q})`;
  }

  function setTipX(node, value) {
    if (!node || !node.style) return;
    const q = quantScale(value);
    const key = `${node.__swKey}:tx`;
    if (cache[key] === q) return;
    cache[key] = q;
    node.style.transform = `translateX(${(q * 100).toFixed(1)}%)`;
  }

  // The Swarm event plate (swarmJuiceHud's column) seats below the top-centre lane, but the lane
  // grows when the chain chip is live. Publish its measured foot on <html> so the plate's CSS can
  // seat below whatever is actually there. The foot is viewport-space, so a chain chip that wraps
  // pushes the plate rather than being written over. Written only when the rounded value changes,
  // the way hud.js publishes --sf-swarm-receipt-top.
  let centreFoot = -1;
  let centreFootObserver = null;
  // While a Swarm event line owns the top centre, its seat is frozen: a chip that appears under a
  // live plate must not shove that plate across the glass. The next beat seats on the new foot.
  let centreFootHeld = false;
  function publishCentreFoot() {
    if (typeof document === 'undefined') return;
    const rootEl = document.documentElement;
    const el = dom && dom.centre;
    if (!rootEl || !rootEl.style || typeof rootEl.style.setProperty !== 'function') return;
    if (centreFootHeld) return;
    let foot = 0;
    if (el && dom.root && !dom.root.hidden && typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      if (r && r.height > 1) foot = Math.round(r.bottom);
    }
    if (foot === centreFoot) return;
    centreFoot = foot;
    if (rootEl.dataset) rootEl.dataset.sfSwhudCentreFoot = String(foot);
    rootEl.style.setProperty('--sf-swhud-centre-foot', `${foot}px`);
  }
  function clearCentreFoot() {
    if (typeof document === 'undefined') return;
    const rootEl = document.documentElement;
    if (!rootEl || !rootEl.style || typeof rootEl.style.setProperty !== 'function') return;
    if (centreFoot === 0) return;
    centreFoot = 0;
    if (rootEl.dataset) delete rootEl.dataset.sfSwhudCentreFoot;
    if (typeof rootEl.style.removeProperty === 'function') rootEl.style.removeProperty('--sf-swhud-centre-foot');
    else rootEl.style.setProperty('--sf-swhud-centre-foot', '0px');
  }
  function observeCentreFoot(el) {
    if (typeof ResizeObserver === 'undefined' || !el) return;
    if (centreFootObserver) centreFootObserver.disconnect();
    centreFootObserver = new ResizeObserver(() => publishCentreFoot());
    centreFootObserver.observe(el);
  }

  function injectCss(doc) {
    if (!ensureStyle(doc, SWARM_HUD_STYLE_ID, SWARM_HUD_LAYER_CSS)) return;
    // Round titles are set in SpaceFace Stencil (font-display:block): kick its load
    // here so the plate's first paint waits on the real face instead of flashing a
    // fallback wordmark (bootEntry awaits the same spec before the title mounts).
    // Never throws into the HUD path; the token stack's fallback faces still paint.
    try {
      const pending = doc && doc.fonts && typeof doc.fonts.load === 'function'
        ? doc.fonts.load('800 28px "SpaceFace Stencil"')
        : null;
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch { /* the plate paints in the fallback faces */ }
  }

  function ensureDom() {
    if (typeof document === 'undefined') return null;
    if (dom && dom.root && dom.root.isConnected !== false) return dom;
    const candidates = [
      typeof document.getElementById === 'function' ? document.getElementById('hud') : null,
      document.body,
      typeof document.querySelector === 'function' ? document.querySelector('.sf-leftcontext') : null,
    ];
    const host = candidates.find((el) => el && typeof el.appendChild === 'function') || null;
    if (!host) return null;
    injectCss(document);

    let seq = 0;
    const mk = (tag, cls, parent) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      el.__swKey = `s${seq++}`;
      if (parent) parent.appendChild(el);
      return el;
    };

    const root = mk('div', 'sf-swhud');
    root.id = 'sf-swhud';
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', 'Swarm run status');
    root.hidden = true;

    // 1. Full-width molten Foundry XP bar along the very top edge.
    const xpRail = mk('div', 'sf-swhud__xp-rail', root);
    xpRail.setAttribute('role', 'progressbar');
    xpRail.setAttribute('aria-label', 'Pilot experience');
    xpRail.setAttribute('aria-valuemin', '0');
    xpRail.setAttribute('aria-valuemax', '100');
    xpRail.setAttribute('aria-valuenow', '0');
    const xpFill = mk('div', 'sf-swhud__xp-fill', xpRail);
    const xpTipRail = mk('div', 'sf-swhud__xp-tip-rail', xpRail);
    mk('div', 'sf-swhud__xp-tip', xpTipRail);
    const xpFlash = mk('div', 'sf-swhud__xp-flash', xpRail);
    xpFlash.setAttribute('aria-hidden', 'true');

    // XP bar flanks: LV N (left), LEVEL N ride (centre, transient ~1.2 s), +1 pick / N picks (right).
    const xpFlanks = mk('div', 'sf-swhud__xp-flanks', root);
    const lv = mk('div', 'sf-swhud__lv', xpFlanks);
    const pilotFace = mk('img', 'sf-swhud__face', lv);
    pilotFace.hidden = true;
    pilotFace.decoding = 'async';
    const lvK = mk('span', 'sf-swhud__lv-k', lv);
    lvK.textContent = 'LV';
    const lvN = mk('span', 'sf-swhud__lv-n', lv);
    lvN.textContent = '1';

    const lvRide = mk('div', 'sf-swhud__lv-ride', xpFlanks);
    lvRide.setAttribute('role', 'status');
    lvRide.setAttribute('aria-live', 'polite');
    lvRide.hidden = true;

    const picks = mk('div', 'sf-swhud__picks', xpFlanks);
    picks.setAttribute('role', 'status');
    picks.hidden = true;

    // Quiet top-left contextual notes under LV (hidden during ordinary combat).
    const notes = mk('div', 'sf-swhud__notes', root);
    notes.hidden = true;
    const cast = mk('div', 'sf-swhud__cast', notes);
    cast.hidden = true;
    const castRow = mk('div', 'sf-swhud__cast-row', cast);
    const castGlyphs = mk('span', 'sf-swhud__cast-glyphs', castRow);
    const castLine = mk('span', 'sf-swhud__cast-line', castRow);
    const castAnswer = mk('div', 'sf-swhud__cast-answer', cast);
    castAnswer.hidden = true;
    const guidance = mk('div', 'sf-swhud__note sf-swhud__guidance', notes);
    guidance.hidden = true;
    const twist = mk('div', 'sf-swhud__note sf-swhud__twist', notes);
    twist.hidden = true;
    const heroCue = mk('div', 'sf-swhud__note sf-swhud__hero', notes);
    heroCue.hidden = true;
    const mods = mk('div', 'sf-swhud__note sf-swhud__mods', notes);
    mods.hidden = true;
    const death = mk('div', 'sf-swhud__note sf-swhud__death', notes);
    death.setAttribute('role', 'status');
    death.hidden = true;

    // 2 & 3. Top-centre lane: Round Plate OR Boss Machine-Plate, then Chain directly beneath.
    const centre = mk('div', 'sf-swhud__centre', root);

    const round = mk('div', 'sf-swhud__round', centre);
    round.setAttribute('role', 'status');
    const roundId = mk('div', 'sf-swhud__round-id', round);
    const roundKicker = mk('div', 'sf-swhud__round-kicker', roundId);
    const roundName = mk('div', 'sf-swhud__round-name', roundId);
    const roundSep = mk('div', 'sf-swhud__round-sep', round);
    roundSep.setAttribute('aria-hidden', 'true');
    const roundStat = mk('div', 'sf-swhud__round-stat', round);
    const roundNum = mk('span', 'sf-swhud__round-num', roundStat);
    const roundUnit = mk('span', 'sf-swhud__round-unit', roundStat);

    const boss = mk('div', 'sf-swhud__boss', centre);
    boss.setAttribute('role', 'meter');
    boss.setAttribute('aria-valuemin', '0');
    boss.setAttribute('aria-valuemax', '100');
    boss.setAttribute('aria-valuenow', '100');
    boss.hidden = true;
    const bossHead = mk('div', 'sf-swhud__boss-head', boss);
    const bossId = mk('div', 'sf-swhud__boss-id', bossHead);
    const bossKicker = mk('span', 'sf-swhud__boss-kicker', bossId);
    const bossName = mk('span', 'sf-swhud__boss-name', bossId);
    const bossPips = mk('span', 'sf-swhud__boss-pips', bossHead);
    bossPips.setAttribute('aria-hidden', 'true');
    bossPips.hidden = true;
    const bossPct = mk('span', 'sf-swhud__boss-pct', bossHead);
    const bossBar = mk('div', 'sf-swhud__boss-bar', boss);
    const bossBurn = mk('div', 'sf-swhud__boss-burn', bossBar);
    const bossFill = mk('div', 'sf-swhud__boss-fill', bossBar);
    const bossSegs = mk('div', 'sf-swhud__boss-segs', bossBar);
    bossSegs.setAttribute('aria-hidden', 'true');
    const bossInst = mk('div', 'sf-swhud__boss-inst', boss);
    bossInst.hidden = true;

    const buildPlate = mk('div', 'sf-swhud__build-plate', centre);
    buildPlate.setAttribute('role', 'status');
    buildPlate.hidden = true;
    const chain = mk('div', 'sf-swhud__chain', centre);
    chain.hidden = true;
    const chainRow = mk('div', 'sf-swhud__chain-row', chain);
    const chainMult = mk('span', 'sf-swhud__chain-mult', chainRow);
    const chainPay = mk('span', 'sf-swhud__chain-pay', chainRow);
    chainPay.hidden = true;
    chainPay.textContent = 'Scrap';
    const chainCount = mk('span', 'sf-swhud__chain-count', chainRow);
    const chainLine = mk('span', 'sf-swhud__chain-line', chainRow);
    chainLine.hidden = true;
    const chainTrack = mk('div', 'sf-swhud__chain-track', chain);
    const chainFill = mk('div', 'sf-swhud__chain-fill', chainTrack);

    // 4. Top-right Scrap + Score.
    const purse = mk('div', 'sf-swhud__purse', root);
    purse.setAttribute('aria-label', 'Scrap and score');
    // The earned award: a riveted notch at the plate's edge that travels into the Scrap figure.
    const award = mk('span', 'sf-swhud__award', purse);
    award.setAttribute('aria-hidden', 'true');
    award.hidden = true;
    const scrapRow = mk('div', 'sf-swhud__scrap-row', purse);
    const roomMult = mk('span', 'sf-swhud__room-mult', scrapRow);
    roomMult.hidden = true;
    const chipIcon = mk('span', 'sf-swhud__chip-icon', scrapRow);
    chipIcon.setAttribute('aria-hidden', 'true');
    chipIcon.innerHTML = SCRAP_CHIP_SVG;
    const scrapWord = mk('span', 'sf-swhud__score-label sf-swhud__scrap-word', scrapRow);
    scrapWord.setAttribute('aria-hidden', 'true');
    scrapWord.textContent = 'Scrap';
    const scrapNum = mk('span', 'sf-swhud__scrap-num', scrapRow);
    scrapNum.textContent = '0';

    const scoreRow = mk('div', 'sf-swhud__score-row', purse);
    const scoreLabel = mk('span', 'sf-swhud__score-label', scoreRow);
    scoreLabel.textContent = 'Score';
    const scoreNum = mk('span', 'sf-swhud__score-num', scoreRow);
    scoreNum.textContent = '0';

    host.appendChild(root);
    resetCache();
    root._sfObstacles = [xpRail, lv, lvRide, picks, notes, centre, purse];
    dom = {
      root,
      xpRail, xpFill, xpTipRail, xpFlash,
      lv, lvN, lvRide, pilotFace, picks,
      notes, cast, castGlyphs, castLine, castAnswer, guidance, twist, heroCue, mods, death,
      centre, round, roundKicker, roundName, roundSep, roundStat, roundNum, roundUnit,
      boss, bossKicker, bossName, bossPips, bossPct, bossBurn, bossFill, bossSegs, bossInst, buildPlate,
      chain, chainMult, chainPay, chainCount, chainLine, chainFill,
      purse, award, roomMult, scrapNum, scoreNum,
    };
    observeCentreFoot(centre);
    return dom;
  }

  function hide() {
    scrapRoll.stop();
    scoreRoll.stop();
    centreFootHeld = false;
    if (dom && dom.root) setHidden(dom.root, true);
    clearCentreFoot();
  }

  function destroy() {
    scrapRoll.reset();
    scoreRoll.reset();
    if (centreFootObserver) {
      centreFootObserver.disconnect();
      centreFootObserver = null;
    }
    centreFootHeld = false;
    if (dom && dom.root && dom.root.parentNode) {
      dom.root.parentNode.removeChild(dom.root);
    }
    dom = null;
    lastStateRef = null;
    resetCache();
    clearCentreFoot();
  }

  /**
   * Paint the Swarm HUD layer from a pre-built flat view snapshot.
   * Skips all DOM writes when every rendered field matches the previous frame.
   */
  function update(state, view) {
    if (typeof document === 'undefined') return;
    if (!view || !view.visible) {
      hide();
      return;
    }
    const d = ensureDom();
    if (!d) return;

    const freshMount = lastStateRef !== state || d.root.hidden;
    lastStateRef = state;
    setHidden(d.root, false);

    // Fast path: compare every scalar field with zero allocations through hudSkipUnchanged.
    // Force repaint on fresh mount or reconnect.
    const unchanged = !freshMount && hudFieldsUnchanged(state, 'swarmHudLayer', (out, _st, v) => {
      let i = 0;
      out[i++] = v.reduced;
      out[i++] = v.level;
      out[i++] = v.xpFracQ;
      out[i++] = v.xpFlashAt;
      out[i++] = v.xpFlashing;
      out[i++] = v.levelRideText;
      out[i++] = v.look;
      out[i++] = v.pilotQuip;
      out[i++] = v.banked;
      out[i++] = v.pickText;
      out[i++] = v.pickPulsing;
      out[i++] = v.pickPulseAt;
      out[i++] = v.bannerOwnsTop;
      out[i++] = v.subCallActive;
      out[i++] = v.bossVisible;
      out[i++] = v.bossKicker;
      out[i++] = v.bossName;
      out[i++] = v.bossPctText;
      out[i++] = v.bossFracQ;
      out[i++] = v.bossAria;
      out[i++] = v.bossPips;
      out[i++] = v.bossTicks;
      out[i++] = v.bossBuildName;
      out[i++] = v.bossInst;
      out[i++] = v.roundKicker;
      out[i++] = v.roundName;
      out[i++] = v.roundNum;
      out[i++] = v.roundUnit;
      out[i++] = v.roundMode;
      out[i++] = v.chainVisible;
      out[i++] = v.chainMult;
      out[i++] = v.chainCount;
      out[i++] = v.chainLine;
      out[i++] = v.chainTier;
      out[i++] = v.chainOverdrive;
      out[i++] = v.chainUrgency;
      out[i++] = v.chainDepleteQ;
      out[i++] = v.chainAria;
      out[i++] = v.scrapVal;
      out[i++] = v.scoreVal;
      out[i++] = v.scrapText;
      out[i++] = v.scoreText;
      out[i++] = v.roomMultText;
      out[i++] = v.roomFlashAt;
      out[i++] = v.awardText;
      out[i++] = v.awardSeq;
      out[i++] = v.castSig;
      out[i++] = v.guidanceText;
      out[i++] = v.guidanceWarn;
      out[i++] = v.twistText;
      out[i++] = v.heroCueText;
      out[i++] = v.heroCueState;
      out[i++] = v.modsText;
      out[i++] = v.deathText;
      return i;
    }, view);
    if (unchanged) return;

    setData(d.root, 'reduced', view.reduced ? '1' : '');

    // A live event line holds its measured seat until it leaves (never shoved by a chip that
    // appears beneath it, and never slid by one that hides); the next beat seats on the new foot.
    const plateUp = !!(view.bannerOwnsTop || view.subCallActive);
    const wasPlateUp = centreFootHeld;
    centreFootHeld = plateUp;

    // --- 1. Top edge XP bar & flanks ---------------------------------------------------
    setScaleX(d.xpFill, view.xpFracQ);
    setTipX(d.xpTipRail, view.xpFracQ);
    setHidden(d.xpTipRail, view.xpFracQ <= 0.002);
    setAttr(d.xpRail, 'aria-valuenow', Math.round(view.xpFracQ * 100));
    setText(d.lvN, String(view.level));
    setAttr(d.lv, 'aria-label', `Pilot level ${view.level}`);

    if (view.xpFlashing && !view.reduced) {
      if (view.xpFlashAt !== lastXpFlashAt) {
        lastXpFlashAt = view.xpFlashAt;
        xpFlashPhase = xpFlashPhase === 'a' ? 'b' : 'a';
      }
      setData(d.xpFlash, 'flash', xpFlashPhase);
    } else {
      setData(d.xpFlash, 'flash', '');
    }

    if (view.look !== cache.look) {
      cache.look = view.look;
      setHidden(d.pilotFace, !view.look);
      if (view.look) {
        d.pilotFace.alt = view.look.name;
        d.pilotFace.src = view.look.portrait;
      }
    }
    const ride = view.levelRideText || view.pilotQuip;
    setHidden(d.lvRide, !ride);
    if (ride) {
      setData(d.lvRide, 'quip', view.pilotQuip ? '1' : '0');
      setText(d.lvRide, ride);
    }

    const showPicks = !!view.pickText;
    setHidden(d.picks, !showPicks);
    if (showPicks) {
      setText(d.picks, view.pickText);
      if (view.pickPulsing && !view.reduced) {
        if (view.pickPulseAt !== lastPickPulseAt) {
          lastPickPulseAt = view.pickPulseAt;
          pickPulsePhase = pickPulsePhase === 'a' ? 'b' : 'a';
        }
        setData(d.picks, 'pulse', pickPulsePhase);
      } else {
        setData(d.picks, 'pulse', '');
      }
      setData(d.picks, 'fresh', view.pickPulsing ? '1' : '');
    }

    // --- 2. Top-centre Round Plate OR Boss Machine-Plate -------------------------------
    // DEMO-SWARM-UX-2 (Swarm stranger pass, owner demo 2026-11-23): the round header never
    // leaves its seat. A round banner, clear tally or fight word is an event line ONE row below
    // it (swarmJuiceHud seats the event column under the plate); the header always keeps
    // `ROUND N · Name · X left` readable. The sub-lane yields instead, so the chain/quip line
    // never draws through an event word.
    const eventLineUp = !!view.bannerOwnsTop;
    const showBoss = !!view.bossVisible;
    const showRound = !showBoss;

    setHidden(d.round, !showRound);
    if (showRound) {
      setTextSwap(d.roundKicker, view.roundKicker, view.reduced, freshMount);
      setTextSwap(d.roundName, view.roundName, view.reduced, freshMount);
      const hasStat = !!view.roundNum;
      setHidden(d.roundSep, !hasStat);
      setHidden(d.roundStat, !hasStat);
      if (hasStat) {
        // Kills can outpace the title fade. Keep the count visible beside its unit.
        setText(d.roundNum, view.roundNum);
        setText(d.roundUnit, view.roundUnit);
        setHidden(d.roundUnit, !view.roundUnit);
      }
      setData(d.round, 'mode', view.roundMode || 'fight');
    }

    setHidden(d.boss, !showBoss);
    if (showBoss) {
      setText(d.bossKicker, view.bossKicker);
      setTextSwap(d.bossName, view.bossName, view.reduced, freshMount);
      setPips(d.bossPips, view.bossPips);
      setPhaseTicks(d.bossSegs, view.bossTicks);
      setText(d.bossPct, view.bossPctText);
      setScaleX(d.bossFill, view.bossFracQ);
      setScaleX(d.bossBurn, view.bossFracQ);
      setAttr(d.boss, 'aria-valuenow', Math.round(view.bossFracQ * 100));
      setAttr(d.boss, 'aria-label', view.bossAria);
      const hasInst = !!view.bossInst;
      setHidden(d.bossInst, !hasInst);
      if (hasInst) setText(d.bossInst, view.bossInst);
    }

    setHidden(d.buildPlate, !view.bossBuildName);
    if (view.bossBuildName) setText(d.buildPlate, view.bossBuildName);

    // --- 3. Under the Round/Boss plate — Chain (only while live & clear of events/calls) --
    const showChain = !eventLineUp && !view.subCallActive && !!view.chainVisible;
    setHidden(d.chain, !showChain);
    if (showChain) {
      setText(d.chainMult, view.chainMult);
      const pays = !!view.chainMult && view.chainMult !== '×1';
      setHidden(d.chainPay, !pays);
      if (pays) setText(d.chainPay, 'Scrap');
      setText(d.chainCount, view.chainCount > 1 ? String(view.chainCount) : '');
      setHidden(d.chainCount, view.chainCount <= 1);
      const hasLine = !!view.chainLine;
      setHidden(d.chainLine, !hasLine);
      if (hasLine) setTextSwap(d.chainLine, view.chainLine, view.reduced, freshMount);
      setData(d.chain, 'tier', String(view.chainTier || 1));
      setData(d.chain, 'overdrive', view.chainOverdrive ? '1' : '');
      setData(d.chain, 'urgency', view.chainUrgency || '');
      if (!view.reduced && view.chainCount > lastChainBump && lastChainBump > 0) {
        chainBumpPhase = chainBumpPhase === 'a' ? 'b' : 'a';
        setData(d.chainMult, 'bump', chainBumpPhase);
      } else if (view.reduced) {
        setData(d.chainMult, 'bump', '');
      }
      lastChainBump = view.chainCount;
      setScaleX(d.chainFill, view.chainDepleteQ);
      const aria = pays && view.chainAria
        ? view.chainAria.replace(`Chain ${view.chainMult}`, `Chain ${view.chainMult} · Scrap`)
        : view.chainAria;
      setAttr(d.chain, 'aria-label', aria);
    } else if (!view.chainVisible) {
      lastChainBump = 0;
    }

    // --- 4. Top-right Scrap + Score + room-kill multiplier flash -----------------------
    const snapCounters = freshMount || !!view.reduced;
    if (Number.isFinite(view.scrapVal)) {
      // The final Scrap figure is on the glass at once: the award notch carries the motion.
      scrapRoll.set(view.scrapVal, view.scrapText, true);
    } else {
      scrapRoll.stop();
      setText(d.scrapNum, view.scrapText);
    }
    if (Number.isFinite(view.scoreVal)) {
      scoreRoll.set(view.scoreVal, view.scoreText, snapCounters);
    } else {
      scoreRoll.stop();
      setText(d.scoreNum, view.scoreText);
    }
    const showAward = !!view.awardText;
    setHidden(d.award, !showAward);
    if (showAward) {
      setText(d.award, view.awardText);
      // A new acceptance re-seats the notch; an adjacent receipt only changes its figure.
      if (view.awardSeq !== lastAwardSeq) {
        lastAwardSeq = view.awardSeq;
        awardPhase = awardPhase === 'a' ? 'b' : 'a';
      }
      setData(d.award, 'seat', view.reduced ? '' : awardPhase);
    }
    const showRoomMult = !!view.roomMultText;
    setHidden(d.roomMult, !showRoomMult);
    if (showRoomMult) {
      setText(d.roomMult, view.roomMultText);
      if (!view.reduced) {
        if (view.roomFlashAt !== lastRoomFlashAt) {
          lastRoomFlashAt = view.roomFlashAt;
          roomFlashPhase = roomFlashPhase === 'a' ? 'b' : 'a';
        }
        setData(d.roomMult, 'flash', roomFlashPhase);
      } else {
        setData(d.roomMult, 'flash', '');
      }
    }

    // --- Quiet top-left contextual notes (only when present) ---------------------------
    const hasCast = !!view.castSig;
    const hasGuidance = !!view.guidanceText;
    const hasTwist = !!view.twistText;
    const hasHero = !!view.heroCueText;
    const hasMods = !!view.modsText;
    const hasDeath = !!view.deathText;
    const anyNotes = hasCast || hasGuidance || hasTwist || hasHero || hasMods || hasDeath;
    setHidden(d.notes, !anyNotes);

    if (anyNotes) {
      setHidden(d.cast, !hasCast);
      if (hasCast && cache.__castSig !== view.castSig) {
        cache.__castSig = view.castSig;
        d.castGlyphs.innerHTML = view.castGlyphsHtml || '';
        setHidden(d.castGlyphs, !view.castGlyphsHtml);
        setText(d.castLine, view.castLine || '');
        setHidden(d.castAnswer, !view.castAnswer);
        if (view.castAnswer) setText(d.castAnswer, view.castAnswer);
      }
      setHidden(d.guidance, !hasGuidance);
      if (hasGuidance) {
        setText(d.guidance, view.guidanceText);
        setData(d.guidance, 'warn', view.guidanceWarn ? '1' : '');
      }
      setHidden(d.twist, !hasTwist);
      if (hasTwist) setText(d.twist, view.twistText);
      setHidden(d.heroCue, !hasHero);
      if (hasHero) {
        setText(d.heroCue, view.heroCueText);
        setData(d.heroCue, 'state', view.heroCueState || '');
      }
      setHidden(d.mods, !hasMods);
      if (hasMods) setText(d.mods, view.modsText);
      setHidden(d.death, !hasDeath);
      if (hasDeath) setText(d.death, view.deathText);
    }

    // The plate just left: seat the lane on the foot that is actually there now.
    // Read after the next paint (layout is clean then) rather than here, straight after this frame's writes.
    if (wasPlateUp && !plateUp) deferCentreFoot();
  }
  let centreFootDeferred = false;
  function deferCentreFoot() {
    if (centreFootDeferred) return;
    if (typeof requestAnimationFrame !== 'function') { publishCentreFoot(); return; }
    centreFootDeferred = true;
    requestUiFrame(() => setTimeout(() => { centreFootDeferred = false; publishCentreFoot(); }, 0));
  }

  return {
    update,
    hide,
    destroy,
    get dom() { return dom; },
  };
}

// Deckplate / Lit Foundry visual grammar:
// - Display face (--dp-face-display: Archivo / Bricolage Grotesque) ONLY for big numerals and
//   round/boss name. Instrument Sans (--dp-face-read) for words. Tabular numerals everywhere.
// - Molten Foundry orange (#ff6a2b -> #f2b950 -> #fff4dc) for XP and Scrap; crimson (#ff5038)
//   only for danger / boss plate. No rings, no glow soup, no rounded web-app cards, no backdrop-filter.
export const SWARM_HUD_LAYER_CSS = `
.sf-swhud {
  position: fixed;
  inset: 0;
  z-index: 15;
  pointer-events: none;
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  color: var(--dp-ink, #e8e2d4);
  font-variant-numeric: tabular-nums lining-nums;
}
.sf-swhud[hidden] { display: none; }

/* ── 1. Top edge, full-width molten Foundry XP bar ── */
.sf-swhud__xp-rail {
  position: fixed;
  top: var(--sf-safe-inset-top, 0px);
  left: 0;
  right: 0;
  height: 6px;
  background: var(--visor-glass, rgb(7 9 13 / .88));
  border-bottom: 1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  box-shadow: var(--dp-fin-well, inset 0 1px 2px rgb(0 0 0 / .5), 0 1px 0 rgb(255 255 255 / .07));
  overflow: hidden;
}
/* desktop: a framed bar with its own ends, not a hairline that runs off both edges of the screen */
:root:not([data-sf-mobile="1"]) .sf-swhud__xp-rail {
  /* sits on the badge's row, starting where the LV badge ends, 8 px tall */
  top: calc(15px + var(--sf-safe-inset-top, 0px));
  left: calc(104px + var(--sf-safe-inset-x, 0px));
  right: calc(130px + var(--sf-safe-inset-x, 0px));
  height: 8px;
  border: 1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  border-radius: 3px;
}
.sf-swhud__xp-fill {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  transform: scaleX(0);
  transition: transform 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1));
  background: linear-gradient(90deg, #287d9a, #60b4ce 64%, var(--visor-ice, #a9edf4));
  will-change: transform;
}
.sf-swhud__xp-tip-rail {
  position: absolute;
  inset: 0;
  transform: translateX(0%);
  transition: transform 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1));
  will-change: transform;
}
.sf-swhud__xp-tip-rail[hidden] { display: none; }
/* A reset can hide and re-show the layer before a paint. Never animate XP backwards to zero. */
.sf-swhud__xp-rail[aria-valuenow="0"] :is(.sf-swhud__xp-fill,.sf-swhud__xp-tip-rail) { transition:none; }
.sf-swhud__xp-tip {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -26px;
  width: 28px;
  background: linear-gradient(90deg, transparent, var(--visor-ice, #a9edf4) 55%, #f3faff 100%);
}
.sf-swhud__xp-flash {
  position: absolute;
  inset: 0;
  opacity: 0;
  background: linear-gradient(90deg, var(--fh-hazard, #ff6a2b) 0%, #fff4dc 50%, var(--fh-hazard, #ff6a2b) 100%);
}
.sf-swhud__xp-flash[data-flash="a"] { animation: sf-swhud-xpflash-a .55s ease-out 1 both; }
.sf-swhud__xp-flash[data-flash="b"] { animation: sf-swhud-xpflash-b .55s ease-out 1 both; }
@keyframes sf-swhud-xpflash-a { 0% { opacity: .92; } 100% { opacity: 0; } }
@keyframes sf-swhud-xpflash-b { 0% { opacity: .92; } 100% { opacity: 0; } }

/* ── XP bar flanks: LV N left, LEVEL N centre ride, +1 pick / N picks right ── */
.sf-swhud__xp-flanks {
  position: fixed;
  top: calc(9px + var(--sf-safe-inset-top, 0px));
  left: calc(18px + var(--sf-safe-inset-x, 0px));
  right: calc(18px + var(--sf-safe-inset-x, 0px));
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 20px;
}
.sf-swhud__lv {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 3px 10px 3px 8px;
  border: 1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  border-radius: 5px;
  background: var(--visor-flight-glass, var(--dp-fin-sheen, linear-gradient(180deg, rgb(255 255 255 / .045), rgb(255 255 255 / 0) 42%, rgb(0 0 0 / .12))), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(12 21 30 / .88), rgb(7 13 20 / .92))));
  box-shadow: var(--dp-fin-plate, 0 0 0 1px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .07), 0 8px 24px rgb(0 0 0 / .35));
  text-shadow: var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
}
.sf-swhud__face { width: 23px; height: 23px; object-fit: cover; object-position: 50% 25%; align-self: center; border-radius: 3px; }
.sf-swhud__lv-ride[data-quip="1"] { max-width: calc(100% - 180px); letter-spacing: .01em; text-align: center; white-space: normal; }
.sf-swhud__lv-k {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: 12px;
  letter-spacing: .08em;
  color: var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6));
}
.sf-swhud__lv-n {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 20px;
  line-height: 1;
  letter-spacing: -.01em;
  color: var(--visor-copy, var(--dp-ink, #e8e2d4));
}
.sf-swhud__lv-ride {
  position: absolute;
  left: 50%;
  top: -3px;
  transform: translateX(-50%);
  padding: 1px 16px 2px;
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 12px;
  line-height: 1.25;
  letter-spacing: .16em;
  color: #fff4dc;
  background: var(--visor-glass, rgb(8 19 27 / .91));
  border-bottom: 1px solid var(--dp-lamp, #f2b950);
  text-shadow: 0 1px 4px rgb(4 6 9 / .95);
  white-space: nowrap;
}
.sf-swhud__lv-ride[hidden] { display: none; }

.sf-swhud__picks {
  margin-left: auto;
  padding: 3px 9px 3px 10px;
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: 12px;
  line-height: 1.25;
  letter-spacing: .03em;
  color: var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6));
  --pick-accent: var(--dp-lamp, #f2b950);
  border: 1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  border-right: 2px solid var(--pick-accent);
  border-radius: 5px;
  background: var(--visor-flight-glass, var(--dp-fin-sheen, linear-gradient(180deg, rgb(255 255 255 / .045), rgb(255 255 255 / 0) 42%, rgb(0 0 0 / .12))), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(12 21 30 / .88), rgb(7 13 20 / .92))));
  box-shadow: var(--dp-fin-plate, 0 0 0 1px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .07), 0 8px 24px rgb(0 0 0 / .35));
  text-shadow: var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
  white-space: nowrap;
}
.sf-swhud__picks[hidden] { display: none; }
.sf-swhud__picks[data-fresh="1"] {
  --pick-accent: var(--dp-lamp-hot, #ffd98c);
  color: var(--dp-lamp-hot, #ffd98c);
}
.sf-swhud__picks[data-pulse="a"] { animation: sf-swhud-pick-a .48s cubic-bezier(.2, .9, .3, 1) 1 both; }
.sf-swhud__picks[data-pulse="b"] { animation: sf-swhud-pick-b .48s cubic-bezier(.2, .9, .3, 1) 1 both; }
@keyframes sf-swhud-pick-a {
  0% { transform: scale(1.16); color: #fff4dc; }
  100% { transform: scale(1); }
}
@keyframes sf-swhud-pick-b {
  0% { transform: scale(1.16); color: #fff4dc; }
  100% { transform: scale(1); }
}

/* ── Quiet top-left notes under LV (hidden during ordinary flight) ── */
.sf-swhud__notes {
  position: fixed;
  top: calc(40px + var(--sf-safe-inset-top, 0px));
  left: calc(18px + var(--sf-safe-inset-x, 0px));
  max-width: min(300px, 30vw);
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.sf-swhud__notes[hidden] { display: none; }
.sf-swhud__cast {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px 12px 5px 10px;
  border-left: 2px solid var(--dp-lamp, #f2b950);
  background: var(--visor-flight-fade, linear-gradient(90deg, rgb(8 10 14 / .80) 0%, rgb(8 10 14 / .50) 80%, transparent 100%));
  text-shadow: 0 1px 3px rgb(4 6 9 / .92);
}
.sf-swhud__cast[hidden] { display: none; }
.sf-swhud__cast-row { display: flex; align-items: flex-start; gap: 7px; }
.sf-swhud__cast-glyphs { display: inline-flex; align-items: center; gap: 3px; flex: none; padding-top: 2px; }
.sf-swhud__cast-glyphs[hidden] { display: none; }
.sf-swhud__cast-line { font-weight: 600; font-size: 13px; line-height: 1.28; color: var(--dp-ink, #e8e2d4); }
.sf-swhud__cast-answer { font-weight: 500; font-size: 12px; line-height: 1.25; color: var(--dp-phos, #dfeeff); }
.sf-swhud__cast-answer[hidden] { display: none; }
.sf-swhud__note {
  padding: 3px 10px 3px 8px;
  font-weight: 550;
  font-size: 12px;
  line-height: 1.3;
  color: var(--dp-ink, #e8e2d4);
  background: var(--visor-flight-fade, linear-gradient(90deg, rgb(8 10 14 / .76) 0%, rgb(8 10 14 / .42) 78%, transparent 100%));
  text-shadow: 0 1px 3px rgb(4 6 9 / .92);
}
.sf-swhud__note[hidden] { display: none; }
.sf-swhud__guidance[data-warn="1"] {
  border-left: 2px solid var(--dp-lamp, #f2b950);
  color: var(--dp-lamp-hot, #ffd98c);
}
.sf-swhud__twist { border-left: 2px solid var(--fh-hazard, #ff6a2b); }
.sf-swhud__hero[data-state="blocked"] { color: var(--dp-ink-dim, #b7b4a6); }
.sf-swhud__mods { color: var(--dp-ink-dim, #b7b4a6); }
.sf-swhud__death {
  border-left: 2px solid var(--dp-danger, #ff5038);
  color: var(--dp-danger-hot, #ff8a70);
}

/* ── 2. Top-centre lane: Round Plate OR Boss Machine-Plate + Chain directly beneath ── */
.sf-swhud__centre {
  position: fixed;
  top: calc(28px + var(--sf-safe-inset-top, 0px));
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  /* the Round Plate is as wide as its full text (name AND the hostiles-left count), never clipped to a share of the screen */
  max-width: min(760px, 94vw);
}

/* Ordinary Round Plate — raised glass Foundry header with shared --dp-fin-plate bevel + lift */
.sf-swhud__round {
  display: inline-flex;
  align-items: center;
  gap: 16px;
  padding: 6px 20px 7px;
  flex: none;
  width: max-content;
  max-width: 100%;
  background: var(--sf-label-plate-bg, rgb(6 8 12 / .86));
  border: 1px solid var(--sf-label-plate-edge, rgb(255 255 255 / .14));
  border-radius: var(--sf-label-plate-radius, 10px);
  box-shadow: var(--dp-fin-plate, 0 0 0 1px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .07), 0 8px 24px rgb(0 0 0 / .35));
  text-shadow: var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
}
.sf-swhud__round[hidden] { display: none; }
.sf-swhud__round[data-mode="between"] {
  border-top: 2px solid color-mix(in srgb, var(--dp-lamp, #f2b950) 78%, transparent);
}
.sf-swhud__round-id {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  min-width: 0;
}
.sf-swhud__round-kicker {
  /* fh2 stencil round titles: the kicker (ROUND N) and the chapter name below are cut
     stencil lettering; the hostiles-left stat stays in the display/read faces. The
     stencil subset has no small-caps feature, and the kicker string is already
     uppercase, so font-variant-caps goes with the old face. */
  font-family: var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", "Bricolage Grotesque", system-ui, sans-serif);
  font-weight: 800;
  font-size: 12px;
  line-height: 1.1;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6));
  white-space: nowrap;
}
.sf-swhud__round-name {
  font-family: var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", "Bricolage Grotesque", system-ui, sans-serif);
  font-weight: 800;
  font-size: 19px;
  line-height: 1.08;
  letter-spacing: .02em;
  color: var(--visor-copy, var(--dp-ink, #e8e2d4));
  /* 2px spray edge in the plate colour at 35%, blur no larger than the offset */
  text-shadow: 0 2px 2px color-mix(in srgb, var(--sf-label-plate-bg, rgb(6 8 12)) 35%, transparent);
  /* the stencil cut is wider than the old display face: a long chapter name wraps
     at a space inside the plate instead of pushing it past the centre column */
}
.sf-swhud__round-sep {
  width: 1px;
  height: 28px;
  flex: none;
  background: var(--visor-flight-glass-rim, rgb(232 226 212 / .20));
}
.sf-swhud__round-sep[hidden] { display: none; }
.sf-swhud__round-stat {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  flex: none;
  white-space: nowrap;
}
.sf-swhud__round-stat[hidden] { display: none; }
.sf-swhud__round-num {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 28px;
  line-height: .96;
  letter-spacing: -.02em;
  color: var(--visor-copy, #f4efe6);
}
.sf-swhud__round[data-mode="between"] .sf-swhud__round-num {
  color: var(--dp-lamp-hot, #ffd98c);
}
.sf-swhud__round-unit {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 500;
  font-size: 12px;
  line-height: 1.1;
  color: var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6));
}
.sf-swhud__round-unit[hidden] { display: none; }

/* Boss readout keeps the instrument glass and signals danger along its top and armor bar. */
.sf-swhud__boss {
  /* wide enough for ROUND N · BOSS, a full boss name and its percent at 1280; never a share of
     the screen so small the name is cut */
  box-sizing: border-box;
  width: clamp(320px, 24vw, 460px);
  max-width: 100%;
  padding: 7px 14px 9px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  background: var(--visor-glass, linear-gradient(145deg, rgb(23 51 73 / .94), rgb(13 32 50 / .94)));
  border: 1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  border-top: 2px solid var(--dp-danger, #ff5038);
  border-radius: 6px;
  box-shadow: var(--dp-fin-plate, 0 0 0 1px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .07), 0 8px 24px rgb(0 0 0 / .35));
  text-shadow: var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
}
.sf-swhud__boss[hidden] { display: none; }
.sf-swhud__boss-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.sf-swhud__boss-id {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 8px;
  min-width: 0;
}
.sf-swhud__boss-kicker {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: 12px;
  letter-spacing: .09em;
  text-transform: uppercase;
  font-variant-caps: small-caps;
  color: var(--dp-danger-hot, #ff8a70);
  flex: none;
}
.sf-swhud__boss-name {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 17px;
  line-height: 1.1;
  letter-spacing: -.01em;
  color: var(--dp-ink, #e8e2d4);
  /* a name is never cut with an ellipsis: a long one drops under the kicker */
  overflow-wrap: anywhere;
}
.sf-swhud__boss-pct {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 17px;
  line-height: 1;
  color: var(--dp-ink, #e8e2d4);
  flex: none;
}
.sf-swhud__boss-pips {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  margin-left: auto;
  margin-right: 8px;
}
.sf-swhud__boss-pips[hidden] { display: none; }
.sf-swhud__boss-pip {
  width: 9px;
  height: 9px;
  transform: rotate(45deg);
  border: 1px solid rgb(232 226 212 / .55);
  background: var(--dp-lamp-hot, #ffd98c);
  box-shadow: 0 0 5px rgb(255 217 140 / .55);
}
.sf-swhud__boss-pip[data-attached="0"] {
  /* A torn plate is an empty socket: dark well, clear rim. It must still count at a glance. */
  background: rgb(0 0 0 / .45);
  border-color: rgb(232 226 212 / .6);
  box-shadow: none;
}
.sf-swhud__boss-bar {
  position: relative;
  height: 12px;
  border-radius: 2px;
  background: var(--dp-fin-well-bg, rgb(255 255 255 / .08));
  border: 1px solid rgb(232 226 212 / .18);
  box-shadow: var(--dp-fin-well, inset 0 1px 2px rgb(0 0 0 / .5), 0 1px 0 rgb(255 255 255 / .07));
  padding: 1px;
  overflow: hidden;
}
.sf-swhud__boss-burn,
.sf-swhud__boss-fill {
  position: absolute;
  inset: 1px;
  transform-origin: left center;
  transform: scaleX(1);
  will-change: transform;
}
.sf-swhud__boss-burn {
  background: #ffd98c;
  opacity: .55;
  transition: transform .40s var(--dp-ease-out, ease-out);
}
.sf-swhud__boss-fill {
  background: var(--dp-fin-lit, linear-gradient(180deg, rgb(255 255 255 / .30), rgb(255 255 255 / 0) 55%, rgb(0 0 0 / .16))), linear-gradient(180deg, #ff7a58 0%, var(--dp-danger, #ff5038) 38%, #a61e16 100%);
  transition: transform 180ms var(--dp-ease-out, ease-out);
}
.sf-swhud__boss-segs { position: absolute; inset: 0; }
.sf-swhud__boss-tick { position: absolute; top: 0; bottom: 0; width: 2px; background: #fff2d2; }
.sf-swhud__build-plate { padding: 6px 12px; color: #ffd98c; background: rgb(8 10 14 / .9); border: 1px solid #d89c4b; font-weight: 700; text-align: center; }
.sf-swhud__build-plate[hidden] { display: none; }
.sf-swhud__boss-inst {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: 13px;
  line-height: 1.25;
  text-align: center;
  color: var(--dp-lamp-hot, #ffd98c);
}
.sf-swhud__boss-inst[hidden] { display: none; }

/* ── 3. Directly under the Round/Boss plate: Chain (multiplier + Kiln voice line) ── */
.sf-swhud__chain {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 3px 14px 4px;
  border: 1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .14)));
  border-radius: 5px;
  background: var(--visor-flight-glass, var(--dp-fin-sheen, linear-gradient(180deg, rgb(255 255 255 / .045), rgb(255 255 255 / 0) 42%, rgb(0 0 0 / .12))), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(12 21 30 / .84), rgb(7 13 20 / .88))));
  box-shadow: var(--dp-fin-bevel, 0 0 0 1px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .07)), 0 4px 14px rgb(0 0 0 / .30);
  text-shadow: var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
}
.sf-swhud__chain[hidden] { display: none; }
.sf-swhud__chain-row {
  display: inline-flex;
  align-items: center;
  gap: 0;
  white-space: nowrap;
}
.sf-swhud__chain-mult {
  display: inline-block;
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 20px;
  line-height: 1;
  letter-spacing: -.01em;
  color: var(--dp-lamp, #f2b950);
  transform-origin: center bottom;
}
.sf-swhud__chain[data-tier="3"] .sf-swhud__chain-mult { color: #ff9c38; font-size: 22px; }
.sf-swhud__chain[data-tier="4"] .sf-swhud__chain-mult { color: var(--fh-hazard, #ff6a2b); font-size: 24px; }
.sf-swhud__chain[data-tier="5"] .sf-swhud__chain-mult { color: #fff2d4; font-size: 25px; }
.sf-swhud__chain[data-urgency="final"] .sf-swhud__chain-mult { color: var(--dp-danger-hot, #ff8a70); }
.sf-swhud__chain-mult[data-bump="a"] { animation: sf-swhud-bump-a .20s cubic-bezier(.2, .9, .3, 1) 1 both; }
.sf-swhud__chain-mult[data-bump="b"] { animation: sf-swhud-bump-b .20s cubic-bezier(.2, .9, .3, 1) 1 both; }
@keyframes sf-swhud-bump-a { 0% { transform: scale(1.22); } 100% { transform: scale(1); } }
@keyframes sf-swhud-bump-b { 0% { transform: scale(1.22); } 100% { transform: scale(1); } }
/* The readout is three cells on one plate: the multiplier, SCRAP when it pays, the chain's length.
   A riveted hairline parts each cell (no typed middots crowding the words), with even air either side. */
.sf-swhud__chain-pay,
.sf-swhud__chain-count {
  margin-left: 9px;
  padding-left: 9px;
  border-left: 1px solid rgb(232 226 212 / .22);
  line-height: 16px;
}
.sf-swhud__chain-pay {
  font-family: var(--dp-face-label, "Archivo", system-ui, sans-serif);
  font-weight: 700;
  font-size: 11px;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: var(--dp-lamp-hot, #ffd98c);
}
.sf-swhud__chain-pay[hidden] { display: none; }
.sf-swhud__chain-count {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 700;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: var(--dp-ink, #e8e2d4);
}
.sf-swhud__chain-count[hidden] { display: none; }
.sf-swhud__chain-line {
  margin-left: 10px;
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: 13px;
  color: var(--dp-ink, #e8e2d4);
}
.sf-swhud__chain[data-overdrive="1"] .sf-swhud__chain-line {
  color: var(--dp-lamp-hot, #ffd98c);
}
.sf-swhud__chain-line[hidden] { display: none; }
.sf-swhud__chain-track {
  width: 112px;
  height: 4px;
  border-radius: 1px;
  background: var(--dp-fin-well-bg, rgb(255 255 255 / .08));
  box-shadow: var(--dp-fin-well, inset 0 1px 2px rgb(0 0 0 / .5), 0 1px 0 rgb(255 255 255 / .07));
  overflow: hidden;
}
.sf-swhud__chain-fill {
  width: 100%;
  height: 100%;
  transform-origin: left center;
  transform: scaleX(1);
  background: var(--dp-lamp, #f2b950);
  will-change: transform;
}
.sf-swhud__chain[data-tier="4"] .sf-swhud__chain-fill,
.sf-swhud__chain[data-tier="5"] .sf-swhud__chain-fill { background: var(--fh-hazard, #ff6a2b); }
.sf-swhud__chain[data-urgency="final"] .sf-swhud__chain-fill { background: var(--dp-danger, #ff5038); }

/* ── 4. Top-right Scrap + Score ── */
.sf-swhud__purse {
  position: fixed;
  top: calc(34px + var(--sf-safe-inset-top, 0px));
  right: calc(18px + var(--sf-safe-inset-x, 0px));
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  padding: 5px 10px 6px 14px;
  border: 1px solid var(--sf-label-plate-edge, rgb(255 255 255 / .14));
  border-radius: var(--sf-label-plate-radius, 10px);
  background: var(--sf-label-plate-bg, rgb(6 8 12 / .86));
  box-shadow: var(--dp-fin-plate, 0 0 0 1px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .07), 0 8px 24px rgb(0 0 0 / .35));
  text-shadow: var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
}
.sf-swhud__scrap-row {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}
.sf-swhud__room-mult {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 15px;
  line-height: 1;
  color: #fff4dc;
  padding: 2px 5px;
  background: rgb(255 106 43 / .28);
  border-bottom: 1px solid var(--fh-hazard, #ff6a2b);
}
.sf-swhud__room-mult[hidden] { display: none; }
.sf-swhud__room-mult[data-flash="a"] { animation: sf-swhud-room-a .35s ease-out 1 both; }
.sf-swhud__room-mult[data-flash="b"] { animation: sf-swhud-room-b .35s ease-out 1 both; }
@keyframes sf-swhud-room-a { 0% { transform: scale(1.22); } 100% { transform: scale(1); } }
@keyframes sf-swhud-room-b { 0% { transform: scale(1.22); } 100% { transform: scale(1); } }
.sf-swhud__chip-icon { display: inline-flex; align-items: center; justify-content: center; flex: none; }
.sf-swhud__chip-svg { display: block; width: 18px; height: 18px; }
.sf-swhud__scrap-num {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 28px;
  line-height: .96;
  letter-spacing: -.01em;
  color: var(--dp-lamp-hot, #ffd98c);
}
/* the word sits before the numeral so the purse reads Scrap 0 / Score 0 */
.sf-swhud__scrap-word { align-self: center; }
.sf-swhud__score-row {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  white-space: nowrap;
}
.sf-swhud__score-label {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 500;
  font-size: 12px;
  color: var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6));
}
.sf-swhud__score-num {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: 13px;
  color: var(--visor-copy, var(--dp-ink, #e8e2d4));
}

/* The earned award: a stencilled notch riveted to the plate's left edge. It seats with one
   escapement tick, holds, then slides into the Scrap figure and is gone. Transform/opacity only. */
.sf-swhud__award {
  position: absolute;
  top: 7px;
  right: calc(100% + 4px);
  padding: 2px 7px 2px 8px;
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: 15px;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  letter-spacing: .01em;
  white-space: nowrap;
  color: #fff4dc;
  background:
    radial-gradient(circle at 4px 50%, rgb(8 9 12 / .9) 1.3px, transparent 1.8px),
    linear-gradient(180deg, rgb(255 106 43 / .34), rgb(255 106 43 / .18));
  border: 1px solid rgb(255 106 43 / .55);
  border-right: 0;
  border-radius: 3px 0 0 3px;
  pointer-events: none;
  will-change: transform, opacity;
}
.sf-swhud__award[hidden] { display: none; }
.sf-swhud__award[data-seat="a"] { animation: sf-swhud-award-a .9s steps(1, end) 0s 1 both, sf-swhud-award-travel-a .9s cubic-bezier(.5, 0, .7, .2) 0s 1 both; }
.sf-swhud__award[data-seat="b"] { animation: sf-swhud-award-b .9s steps(1, end) 0s 1 both, sf-swhud-award-travel-b .9s cubic-bezier(.5, 0, .7, .2) 0s 1 both; }
@keyframes sf-swhud-award-a { 0% { clip-path: inset(0 0 0 100%); } 6% { clip-path: inset(0 0 0 45%); } 12%, 100% { clip-path: inset(0); } }
@keyframes sf-swhud-award-b { 0% { clip-path: inset(0 0 0 100%); } 6% { clip-path: inset(0 0 0 45%); } 12%, 100% { clip-path: inset(0); } }
@keyframes sf-swhud-award-travel-a {
  0%, 55% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(34px); opacity: 0; }
}
@keyframes sf-swhud-award-travel-b {
  0%, 55% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(34px); opacity: 0; }
}

/* ── 9. Short laptop (1366x650): slightly tighter top band ── */
@media (max-height: 670px) and (min-width: 761px) {
  .sf-swhud__centre { top: calc(25px + var(--sf-safe-inset-top, 0px)); gap: 4px; }
  .sf-swhud__round { padding: 4px 18px 5px; gap: 14px; }
  .sf-swhud__round-name { font-size: 17px; }
  .sf-swhud__round-num { font-size: 25px; }
  .sf-swhud__purse { top: calc(32px + var(--sf-safe-inset-top, 0px)); }
  .sf-swhud__scrap-num { font-size: 25px; }
}

/* ── 9. Phone & narrow viewports (390x844): same hierarchy compressed into two clean top rows ── */
@media (max-width: 760px) {
  .sf-swhud__xp-rail { height: 5px; }
  .sf-swhud__xp-flanks {
    top: calc(8px + var(--sf-safe-inset-top, 0px));
    left: calc(10px + var(--sf-safe-inset-x, 0px));
    right: calc(10px + var(--sf-safe-inset-x, 0px));
  }
  .sf-swhud__lv-n { font-size: 17px; }
  .sf-swhud__purse {
    top: calc(8px + var(--sf-safe-inset-top, 0px));
    right: calc(10px + var(--sf-safe-inset-x, 0px));
    padding: 2px 6px 2px 12px;
    gap: 1px;
  }
  .sf-swhud__scrap-num { font-size: 20px; }
  .sf-swhud__chip-svg { width: 15px; height: 15px; }
  .sf-swhud__score-label,
  .sf-swhud__score-num { font-size: 12px; }
  /* Picks chip moves cleanly beside LV so it never collides with Scrap on narrow screens */
  .sf-swhud__picks {
    margin-left: 8px;
    margin-right: auto;
    border-right-width: 1px;
    border-right-color: var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
    border-left: 2px solid var(--pick-accent);
    padding: 2px 8px;
  }
  /* Round / Boss Plate takes full centered width beneath the LV + Scrap row */
  .sf-swhud__centre {
    top: calc(46px + var(--sf-safe-inset-top, 0px));
    width: calc(100vw - 20px);
    max-width: 370px;
    gap: 4px;
  }
  .sf-swhud__round {
    padding: 4px 12px 5px;
    gap: 10px;
    max-width: 100%;
  }
  .sf-swhud__round-name { font-size: 16px; }
  .sf-swhud__round-num { font-size: 22px; }
  .sf-swhud__round-sep { height: 22px; }
  .sf-swhud__boss { width: 100%; padding: 5px 10px 7px; }
  .sf-swhud__boss-name, .sf-swhud__boss-pct { font-size: 15px; }
  .sf-swhud__chain-mult { font-size: 18px; }
  .sf-swhud__notes {
    top: calc(122px + var(--sf-safe-inset-top, 0px));
    left: 10px;
    max-width: calc(100vw - 20px);
  }
}

/* ── 9. Touch-flight phone mode (data-sf-mobile-flight="1"): clear of top vitals (14-44px),
   Powers/Pause (14-58px) and mini radar (112px right) ── */
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__xp-rail {
  top: var(--sf-safe-top, 0px);
  height: 5px;
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__xp-flanks {
  top: calc(62px + var(--sf-safe-top, 0px));
  left: calc(10px + var(--sf-safe-left, 0px));
  right: calc(10px + var(--sf-safe-right, 0px));
}
/* the top row between the vitals and MENU: under MENU sits the MORE key, which covered Scrap */
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__purse {
  top: calc(10px + var(--sf-safe-top, 0px));
  right: calc(134px + var(--sf-safe-right, 0px));
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__centre {
  top: calc(98px + var(--sf-safe-top, 0px));
  left: calc(10px + var(--sf-safe-left, 0px));
  transform: none;
  align-items: flex-start;
  width: calc(100vw - 142px - var(--sf-safe-left, 0px) - var(--sf-safe-right, 0px));
  max-width: 248px;
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__round {
  padding: 4px 10px;
  gap: 8px;
  background: var(--visor-flight-glass, linear-gradient(90deg, rgb(8 10 14 / .82) 0%, rgb(8 10 14 / .52) 82%, transparent 100%));
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__chain {
  align-items: flex-start;
  padding: 2px 10px;
  background: var(--visor-flight-glass, linear-gradient(90deg, rgb(8 10 14 / .78) 0%, transparent 100%));
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__notes {
  top: calc(176px + var(--sf-safe-top, 0px));
  left: calc(10px + var(--sf-safe-left, 0px));
  max-width: calc(100vw - 142px - var(--sf-safe-left, 0px) - var(--sf-safe-right, 0px));
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"][data-sf-mobile-wheel="1"] .sf-swhud,
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"][data-sf-radar-expanded="1"] .sf-swhud {
  visibility: hidden !important;
}

/* ── 10b. Crossfading text swap on Round Plate, Boss Plate and Chain updates ── */
.sf-swhud [data-swap="a"] {
  animation: sf-swhud-swap-a 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 1 both;
}
.sf-swhud [data-swap="b"] {
  animation: sf-swhud-swap-b 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) 1 both;
}
@keyframes sf-swhud-swap-a {
  from { opacity: 0; transform: translateY(5px); }
  to { opacity: 1; transform: none; }
}
@keyframes sf-swhud-swap-b {
  from { opacity: 0; transform: translateY(5px); }
  to { opacity: 1; transform: none; }
}

/* ── 11. Reduced motion / reduced flash: no flash, pulse, pop or transition; words still change ── */
.sf-swhud[data-reduced="1"] .sf-swhud__xp-flash,
.sf-swhud[data-reduced="1"] .sf-swhud__picks,
.sf-swhud[data-reduced="1"] .sf-swhud__chain-mult,
.sf-swhud[data-reduced="1"] .sf-swhud__room-mult,
.sf-swhud[data-reduced="1"] [data-swap],
html.sf-reduce-motion .sf-swhud__xp-flash,
html.sf-reduce-motion .sf-swhud__picks,
html.sf-reduce-motion .sf-swhud__chain-mult,
html.sf-reduce-motion .sf-swhud__room-mult,
html.sf-reduce-motion .sf-swhud [data-swap],
html.sf-reduce-flash .sf-swhud__xp-flash,
html.sf-reduce-flash .sf-swhud__picks,
html.sf-reduce-flash .sf-swhud__room-mult,
html.sf-reduce-motion .sf-swhud__award,
.sf-swhud[data-reduced="1"] .sf-swhud__award {
  animation: none !important;
}
.sf-swhud[data-reduced="1"] .sf-swhud__xp-fill,
.sf-swhud[data-reduced="1"] .sf-swhud__xp-tip-rail,
.sf-swhud[data-reduced="1"] .sf-swhud__boss-burn,
.sf-swhud[data-reduced="1"] .sf-swhud__boss-fill,
html.sf-reduce-motion .sf-swhud__xp-fill,
html.sf-reduce-motion .sf-swhud__xp-tip-rail,
html.sf-reduce-motion .sf-swhud__boss-burn,
html.sf-reduce-motion .sf-swhud__boss-fill {
  transition: none !important;
}

  html.sf-reduce-motion .sf-swhud__xp-flash, html.sf-reduce-motion .sf-swhud__picks, html.sf-reduce-motion .sf-swhud__chain-mult, html.sf-reduce-motion .sf-swhud__room-mult, html.sf-reduce-motion .sf-swhud [data-swap] { animation: none !important; }
  html.sf-reduce-motion .sf-swhud__xp-fill, html.sf-reduce-motion .sf-swhud__xp-tip-rail, html.sf-reduce-motion .sf-swhud__boss-burn, html.sf-reduce-motion .sf-swhud__boss-fill { transition: none !important; }


@media (forced-colors: active) {
  .sf-swhud__xp-rail, .sf-swhud__boss-bar, .sf-swhud__chain-track { background: Canvas; border: 1px solid CanvasText; }
  .sf-swhud__xp-fill, .sf-swhud__boss-fill, .sf-swhud__chain-fill { background: Highlight; forced-color-adjust: none; }
  .sf-swhud__round, .sf-swhud__boss, .sf-swhud__purse, .sf-swhud__lv, .sf-swhud__picks, .sf-swhud__chain, .sf-swhud__award {
    background: Canvas; color: CanvasText; text-shadow: none;
  }
  /* the chapter name's own spray shadow is a direct rule, so the plate's none above
     (inherited) would lose to it; forced colours remove it at the element itself */
  .sf-swhud__round-name { text-shadow: none; }
}
`;
