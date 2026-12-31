// DEMO-SWARM-HUD-2 — Swarm's dedicated arcade HUD layer over the shared flight HUD.
//
// Layout (1280x720, middle 60% completely open; shared bottom-left flight cluster, power rail
// and bottom-right radar untouched):
//   1. Top edge, full width — 6 px molten Foundry orange XP bar with white-hot leading tip;
//      `LV N` in the display face at the left end,
//      `+1 pick` pulsing once at the right end, settling to quiet `1 pick` / `2 picks`.
//   2. Top centre — the Round Plate: small-caps `ROUND N` over the authored round name in the
//      display face, plus hostiles left (`12 left`) or `NEXT ROUND` countdown between rounds.
//      In a boss round, the lit Boss Machine-Plate takes this seat with a heavy segmented bar.
//      The plate never leaves its seat: a transient round/boss banner, FIGHT word or clear tally
//      is an event line one row BELOW it.
//   3. Directly under the Round/Boss plate — the Chain, only while live: a multiplier (`×2`,
//      `×3`, ...) that climbs visibly, a quiet "· Scrap" once that multiplier pays, and at
//      most one short line in Madame Kiln's voice.
//   4. Top right — Scrap (machined chip icon + big tabular numeral),
//      and a transient room-kill multiplier (`×2.5`) flash beside Scrap when the room pays.
//
// Engineering contracts:
//   - Read-only presentation: never writes state.run, never emits gameplay intents.
//   - Zero layout reads (getBoundingClientRect, offsetWidth...) and zero querySelector in update().
//   - Writes DOM only on change via a lean view slice + slot caches.
//   - All bar fills move by transform: scaleX(...) / translateX(...), never style.width.
//   - Reduced motion (sf-reduce-motion, sf-reduce-flash, arcadeEffects=reduced):
//     no flash, pulse, or climb pop; all words still update immediately.

import { SHIP_BY_ID } from '../data/ships.js';
import { flightOptics } from '../presentation/flightOptics.js';
import { gamepadGlyphForAction, getPromptDevice } from './bindings.js';
import { ensureStyle } from './kit/style.js';
import { setAttr, setHidden, setScaleX, setStyle, setText } from './kit/bind.js';
import { swarmCourseFor, swarmCourseWords } from '../data/swarmCourse.js';
import { SWARM_ROOM_KILL_PAY, swarmRoomPayForPhrase } from '../data/swarmJuice.js';
import { isSwarmDeepRun } from '../systems/survivalSwarm.js';
import { CIRCUIT_ROUNDS_PER_STAGE, CIRCUIT_STAGE_COUNT } from '../systems/survivalCircuit.js';
import { createHudLeanSlice } from './hudLeanInputs.js';
import { requestUiFrame } from './uiFrameClock.js';
import { publishSeat } from './hudSeat.js';

export const SWARM_HUD_STYLE_ID = 'sf-swhud-css';
export const SWARM_HUD_BODY_CLASS = 'sf-swarm-hud';
/** Room kills in Swarm pay 2.5× Scrap and XP (04_SWARM.md §2). */
export const SWARM_ROOM_KILL_MULTIPLIER = SWARM_ROOM_KILL_PAY;
/** How long the room-kill multiplier badge flashes beside Scrap, in sim seconds. */
export const SWARM_ROOM_KILL_FLASH_S = 1.1;
/** One Scrap notch: it seats beside the purse, then travels into the total. Sim seconds. */
export const SWARM_AWARD_NOTCH_S = 0.9;
/** How long the fresh `+1 pick` chip stays in its pulsing beat after a level-up, in sim seconds. */
export const SWARM_PICK_PULSE_S = 1.2;

/**
 * The room multiplier a `run:awarded` kill paid. The payer publishes it as `roomPay`; an award
 * without one is read from its cause phrase through the payer's own cause table.
 */
export function awardRoomPay(award) {
  if (!award || award.reason !== 'kill') return 1;
  if (Number.isFinite(award.roomPay)) return award.roomPay;
  return swarmRoomPayForPhrase(award.causePhrase);
}

export function isRoomKillCausePhrase(causePhrase) {
  return swarmRoomPayForPhrase(causePhrase) > 1;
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
export function formatSwarmRoundName(run, fallbackArena = 'Madame Kiln’s Foundry', waveOverride = null, settings = null) {
  const wave = Number.isInteger(waveOverride) && waveOverride >= 1
    ? waveOverride
    : Math.max(1, (run && run.wave) || 1);
  if (isSwarmDeepRun(run)) return 'Deep Water';
  if (run?.arenaMutators?.includes?.('heavies_only')) return 'Heavies Only';
  const course = swarmCourseWords(swarmCourseFor(wave, run?.arenaId), settings, run);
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

// The flashes a fight sets off several times a second. Each element keeps one animation for good and rewinds it:
// restarting a CSS animation by swapping its name makes a new one every time, and a minute into a big fight one
// restart cost the page 13 ms.
const popFlash = (duration, easing) => [[{ transform: 'scale(1.22)', easing }, { transform: 'scale(1)' }], { duration, fill: 'both' }];
const FLASH = {
  xp: [[{ opacity: 0.92, easing: 'ease-out' }, { opacity: 0 }], { duration: 550, fill: 'both' }],
  bump: popFlash(200, 'cubic-bezier(.2, .9, .3, 1)'),
  room: popFlash(350, 'ease-out'),
  notch: [[
    { transform: 'translateX(-9px)', opacity: 0 },
    { transform: 'translateX(3px)', opacity: 1, offset: 0.07 },
    { transform: 'none', opacity: 1, offset: 0.12 },
    { transform: 'none', opacity: 1, offset: 0.58, easing: 'cubic-bezier(.6, 0, .9, .5)' },
    { transform: 'translateX(84px)', opacity: 0 },
  ], { duration: SWARM_AWARD_NOTCH_S * 1000, fill: 'both' }],
};
function playFlash(node, [frames, timing]) {
  if (!node._swFlash) { node._swFlash = node.animate?.(frames, timing); return; }
  node._swFlash.currentTime = 0;
  node._swFlash.play();
}

const SCRAP_CHIP_SVG = '<svg class="sf-swhud__chip-svg" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">'
  + '<polygon points="5,1.8 15,1.8 18.2,5.6 18.2,14.4 15,18.2 5,18.2 1.8,14.4 1.8,5.6" fill="#ff6a2b" stroke="#ffd98c" stroke-width="1.2"/>'
  + '<polygon points="6.6,4.8 13.4,4.8 15.2,7.2 15.2,12.8 13.4,15.2 6.6,15.2 4.8,12.8 4.8,7.2" fill="none" stroke="#18100a" stroke-width="1.2"/>'
  + '<rect x="8.1" y="8.1" width="3.8" height="3.8" fill="#120b07"/>'
  + '</svg>';

export function createSwarmHudLayer(onNextShip = null) {
  let dom = null;
  let lastStateRef = null;
  const viewChanged = createHudLeanSlice((out, v) => {
    let i = 0;
    out[i++] = v.reduced;
    out[i++] = v.level;
    out[i++] = v.xpFracQ;
    out[i++] = v.xpFlashAt;
    out[i++] = v.xpFlashing;
    out[i++] = v.look;
    out[i++] = v.pilotQuip;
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
    out[i++] = v.bossTickNear;
    out[i++] = v.bossOpenTo;
    out[i++] = v.bossBuildName;
    out[i++] = v.bossInst;
    out[i++] = v.roundKicker;
    out[i++] = v.roundName;
    out[i++] = v.roundNum;
    out[i++] = v.roundTotal;
    out[i++] = v.roundUnit;
    out[i++] = v.roundMode;
    out[i++] = v.chainVisible;
    out[i++] = v.chainMult;
    out[i++] = v.chainCount;
    out[i++] = v.chainLine;
    out[i++] = v.chainTier;
    out[i++] = v.chainOverdrive;
    out[i++] = v.chainUrgency;
    out[i++] = v.chainAria;
    out[i++] = v.scrapText;
    out[i++] = v.roomMultText;
    out[i++] = v.roomFlashAt;
    out[i++] = v.awardText;
    out[i++] = v.awardAt;
    out[i++] = v.castSig;
    out[i++] = v.guidanceText;
    out[i++] = v.guidanceWarn;
    out[i++] = v.twistText;
    out[i++] = v.heroCueText;
    out[i++] = v.heroCueState;
    out[i++] = v.modsText;
    out[i++] = v.deathText;
    return i;
  });
  let lastChainBump = 0;
  let lastPickPulseAt = -Infinity;
  let pickPulsePhase = '';
  let lastRoomFlashAt = -Infinity;
  let lastXpFlashAt = -Infinity;
  let lastAwardAt = -Infinity;
  function resetCache() {
    lastChainBump = 0;
    lastPickPulseAt = -Infinity;
    pickPulsePhase = '';
    lastRoomFlashAt = -Infinity;
    lastXpFlashAt = -Infinity;
    lastAwardAt = -Infinity;
  }

  // Crossfade + subtle vertical slide when round/boss/chain copy changes after initial seat.
  function setTextSwap(node, text, reduced, instant) {
    if (!node) return;
    const val = text == null ? '' : String(text);
    const prev = node._sfText;
    if (prev === val) return;
    setText(node, val);
    if (reduced || instant || !val || !prev) setData(node, 'swap', '');
    else {
      node._swSwap = node._swSwap === 'a' ? 'b' : 'a';
      setData(node, 'swap', node._swSwap);
    }
  }

  // Each authored plate keeps its lamp when the boss sheds a part.
  function setPips(node, pips) {
    const val = pips == null ? '' : String(pips);
    if (node._swPips === val) return;
    node._swPips = val;
    setHidden(node, !val);
    for (let i = node.children.length - 1; i >= val.length; i--) node.removeChild(node.children[i]);
    for (let i = 0; i < val.length; i++) {
      let pip = node.children[i];
      if (!pip) {
        pip = document.createElement('span');
        pip.className = 'sf-swhud__boss-pip';
        node.appendChild(pip);
      }
      setData(pip, 'attached', val[i]);
    }
  }

  function setPhaseTicks(node, ticks, near) {
    const value = ticks || '';
    if (node._swTicks === value && node._swNear === near) return;
    node._swNear = near;
    if (node._swTicks !== value) {
      node._swTicks = value;
      for (let i = node.children.length - 1; i >= 0; i--) node.removeChild(node.children[i]);
      for (const fraction of value.split(',').map(Number).filter(n => n > 0 && n < 1).sort((a, b) => a - b)) {
        const tick = document.createElement('span');
        tick.style.left = `${fraction * 100}%`;
        tick.style.animationDelay = `${600 + node.children.length * 40}ms`;
        tick._threshold = fraction;
        node.appendChild(tick);
      }
    }
    for (const tick of node.children) {
      const cls = 'sf-swhud__boss-tick' + (tick._threshold === near ? ' is-near' : '');
      if (tick.className !== cls) tick.className = cls;
    }
  }

  function setData(node, prop, value) {
    if (!node?.dataset) return;
    const record = node._swData ??= Object.create(null);
    if (record[prop] === value) return;
    record[prop] = value;
    if (value === '') delete node.dataset[prop];
    else node.dataset[prop] = value;
  }

  function setTipX(node, value) {
    const q = quantScale(value);
    if (node._swTip === q) return;
    node._swTip = q;
    setStyle(node, 'transform', `translateX(${(q * 100).toFixed(1)}%)`);
  }

  // The Swarm event plate (swarmJuiceHud's column) seats below the top-centre lane, but the lane
  // grows when the chain chip is live. Publish its measured foot on the plate so its CSS can
  // seat below whatever is actually there. The foot is viewport-space, so a chain chip that wraps
  // pushes the plate rather than being written over. Written only when the rounded value changes,
  // the way hud.js publishes --sf-swarm-receipt-top (hudSeat.js).
  let centreFootObserver = null;
  // While a Swarm event line owns the top centre, its seat is frozen: a chip that appears under a
  // live plate must not shove that plate across the glass. The next beat seats on the new foot.
  let centreFootHeld = false;
  function publishCentreFoot() {
    const el = dom && dom.centre;
    if (centreFootHeld) return;
    let foot = 0;
    if (el && dom.root && !dom.root.hidden && typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      if (r && r.height > 1) foot = Math.round(r.bottom);
    }
    // Each seat has one recipient. The tablet brief is a sibling, so it
    // cannot inherit the event plate's local property. Write only on resize.
    if (dom?.notes && dom.notes._swFoot !== foot) {
      dom.notes._swFoot = foot;
      dom.notes.style?.setProperty?.('--sf-swhud-centre-foot', `${foot}px`);
    }
    publishSeat('--sf-swhud-centre-foot', `${foot}px`);
  }
  function observeCentreFoot(el, root) {
    if (typeof ResizeObserver === 'undefined' || !el) return;
    if (centreFootObserver) centreFootObserver.disconnect();
    centreFootObserver = new ResizeObserver(() => publishCentreFoot());
    centreFootObserver.observe(el);
    // The lane's own box keeps its size when the HUD size or the window changes; the layer's does not.
    centreFootObserver.observe(root);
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

    const mk = (tag, cls, parent) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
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

    // XP bar flanks: LV N (left),  +1 pick / N picks (right).
    const xpFlanks = mk('div', 'sf-swhud__xp-flanks', root);
    const lv = mk('div', 'sf-swhud__lv', xpFlanks);
    const pilotFace = mk('img', 'sf-swhud__face', lv);
    pilotFace.hidden = true;
    pilotFace.decoding = 'async';
    const lvK = mk('span', 'sf-swhud__lv-k', lv);
    lvK.textContent = 'LV';
    lv.setAttribute('aria-live', 'polite');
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
    const quota = mk('span', 'sf-swhud__quota', roundStat);
    quota.setAttribute('aria-hidden', 'true');
    const quotaFill = mk('span', 'sf-swhud__quota-fill', quota);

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
    const bossWindow = mk('div', 'sf-swhud__boss-window', bossBar);
    bossWindow.hidden = true;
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
    chainPay.textContent = '· Scrap';
    const chainCount = mk('span', 'sf-swhud__chain-count', chainRow);
    const chainLine = mk('span', 'sf-swhud__chain-line', chainRow);
    chainLine.hidden = true;
    const chainTrack = mk('div', 'sf-swhud__chain-track', chain);
    const chainFill = mk('div', 'sf-swhud__chain-fill', chainTrack);

    // 4. Top-right Scrap.
    const purse = mk('div', 'sf-swhud__purse', root);
    purse.setAttribute('aria-label', 'Scrap');
    const scrapRow = mk('div', 'sf-swhud__scrap-row', purse);
    const receipt = mk('span', 'sf-swhud__receipt', scrapRow);
    const slot = mk('span', 'sf-swhud__slot', receipt);
    const roomMult = mk('span', 'sf-swhud__room-mult', receipt);
    roomMult.hidden = true;
    const chipIcon = mk('span', 'sf-swhud__chip-icon', scrapRow);
    chipIcon.setAttribute('aria-hidden', 'true');
    chipIcon.innerHTML = SCRAP_CHIP_SVG;
    const scrapWord = mk('span', 'sf-swhud__scrap-word', scrapRow);
    scrapWord.setAttribute('aria-hidden', 'true');
    scrapWord.textContent = 'Scrap';
    const scrapNum = mk('span', 'sf-swhud__scrap-num', scrapRow);
    scrapNum.textContent = '0';
    const award = mk('span', 'sf-swhud__award', slot);
    award.setAttribute('aria-hidden', 'true');
    award.hidden = true;

    const nextShip = mk('button', 'sf-swhud__next-ship', root);
    nextShip.hidden = true;
    nextShip.type = 'button';
    if (onNextShip) nextShip.addEventListener?.('click', onNextShip);
    const shipStamp = mk('strong', 'sf-swhud__ship-stamp', root);
    shipStamp.hidden = true;
    host.appendChild(root);
    resetCache();
    root._sfObstacles = [xpRail, lv, lvRide, picks, notes, centre, purse];
    dom = {
      root, nextShip, shipStamp,
      xpRail, xpFill, xpTipRail, xpFlash,
      lv, lvN, lvRide, pilotFace, picks,
      notes, cast, castGlyphs, castLine, castAnswer, guidance, twist, heroCue, mods, death,
      centre, round, roundKicker, roundName, roundSep, roundStat, roundNum, roundUnit, quota, quotaFill,
      boss, bossKicker, bossName, bossPips, bossPct, bossBurn, bossFill, bossWindow, bossSegs, bossInst, buildPlate,
      chain, chainMult, chainPay, chainCount, chainLine, chainFill,
      purse, receipt, roomMult, award, scrapNum,
    };
    observeCentreFoot(centre, root);
    return dom;
  }

  function hide() {
    centreFootHeld = false;
    if (dom && dom.root) setHidden(dom.root, true);
    publishSeat('--sf-swhud-centre-foot', '');
  }

  function destroy() {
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
    publishSeat('--sf-swhud-centre-foot', '');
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
    setAttr(d.root, 'data-optic', flightOptics(state));

    // The chain drains on the sim clock even when every word stays put.
    const showChain = !view.bannerOwnsTop && !view.subCallActive && !!view.chainVisible;
    if (showChain) setScaleX(d.chainFill, view.chainDepleteQ);
    if (!viewChanged(view) && !freshMount) return;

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
        playFlash(d.xpFlash, FLASH.xp);
      }
    } else {
      d.xpFlash._swFlash?.cancel();
    }

    if (view.look !== d.look) {
      d.look = view.look;
      setHidden(d.pilotFace, !view.look);
      if (view.look) {
        d.pilotFace.alt = view.look.name;
        d.pilotFace.src = view.look.portrait;
      }
    }
    setHidden(d.lvRide, !view.pilotQuip);
    if (view.pilotQuip) setText(d.lvRide, view.pilotQuip);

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
    const showBoss = !!view.bossVisible;
    const showRound = !showBoss;

    setHidden(d.round, !showRound);
    if (showRound) {
      setTextSwap(d.roundKicker, view.roundKicker, view.reduced, freshMount);
      setTextSwap(d.roundName, view.roundName, view.reduced, freshMount);
      const hasStat = !!view.roundNum;
      setHidden(d.roundSep, !hasStat);
      setHidden(d.roundStat, !hasStat);
      const total = view.roundTotal;
      const count = Number(view.roundNum);
      const showQuota = hasStat && total > 0 && count >= 0 && count <= total;
      setHidden(d.quota, !showQuota);
      if (showQuota) {
        // One tooth per ship while it fits. Crowds read as a continuous strip.
        setStyle(d.quota, 'maskSize', total <= 12 ? `${100 / total}% 100%` : '100% 100%');
        setScaleX(d.quotaFill, count / total);
      }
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
      setPhaseTicks(d.bossSegs, view.bossTicks, view.bossTickNear);
      setText(d.bossPct, view.bossPctText);
      setScaleX(d.bossFill, view.bossFracQ);
      setScaleX(d.bossBurn, view.bossFracQ);
      const open = view.bossOpenTo != null && view.bossOpenTo < view.bossFracQ;
      setHidden(d.bossWindow, !open);
      setData(d.boss, 'open', open ? '1' : '');
      if (open) setStyle(d.bossWindow, 'clipPath', 'inset(0 ' + (100 - view.bossFracQ * 100) + '% 0 ' + view.bossOpenTo * 100 + '%)');
      setAttr(d.boss, 'aria-valuenow', Math.round(view.bossFracQ * 100));
      setAttr(d.boss, 'aria-label', view.bossAria);
      const hasInst = !!view.bossInst;
      setHidden(d.bossInst, !hasInst);
      if (hasInst) setText(d.bossInst, view.bossInst);
    }

    setHidden(d.buildPlate, !view.bossBuildName);
    if (view.bossBuildName) setText(d.buildPlate, view.bossBuildName);

    // --- 3. Under the Round/Boss plate — Chain (only while live & clear of events/calls) --
    setHidden(d.chain, !showChain);
    if (showChain) {
      setText(d.chainMult, view.chainMult);
      const pays = !!view.chainMult && view.chainMult !== '×1';
      setHidden(d.chainPay, !pays);
      if (pays) setText(d.chainPay, '· Scrap');
      setText(d.chainCount, view.chainCount > 1 ? `· ${view.chainCount}` : '');
      setHidden(d.chainCount, view.chainCount <= 1);
      const hasLine = !!view.chainLine;
      setHidden(d.chainLine, !hasLine);
      if (hasLine) setTextSwap(d.chainLine, view.chainLine, view.reduced, freshMount);
      setData(d.chain, 'tier', String(view.chainTier || 1));
      setData(d.chain, 'overdrive', view.chainOverdrive ? '1' : '');
      setData(d.chain, 'urgency', view.chainUrgency || '');
      if (!view.reduced && view.chainCount > lastChainBump && lastChainBump > 0) {
        playFlash(d.chainMult, FLASH.bump);
      } else if (view.reduced) {
        d.chainMult._swFlash?.cancel();
      }
      lastChainBump = view.chainCount;
      const aria = pays && view.chainAria
        ? view.chainAria.replace(`Chain ${view.chainMult}`, `Chain ${view.chainMult} · Scrap`)
        : view.chainAria;
      setAttr(d.chain, 'aria-label', aria);
    } else if (!view.chainVisible) {
      lastChainBump = 0;
    }

    // --- 4. Top-right Scrap + room-kill multiplier flash -----------------------
    // The totals are final the moment they are known; only the notch travels.
    setText(d.scrapNum, view.scrapText);
    const showAward = !!view.awardText;
    const showRoomMult = !!view.roomMultText;
    setHidden(d.receipt, !(showAward || showRoomMult));
    setHidden(d.award, !showAward);
    if (showAward) {
      setText(d.award, view.awardText);
      if (view.awardAt !== lastAwardAt) {
        lastAwardAt = view.awardAt;
        if (!view.reduced) playFlash(d.award, FLASH.notch);
      }
      if (view.reduced) d.award._swFlash?.cancel();
    }
    setHidden(d.roomMult, !showRoomMult);
    if (showRoomMult) {
      setText(d.roomMult, view.roomMultText);
      if (!view.reduced) {
        if (view.roomFlashAt !== lastRoomFlashAt) {
          lastRoomFlashAt = view.roomFlashAt;
          playFlash(d.roomMult, FLASH.room);
        }
      } else {
        d.roomMult._swFlash?.cancel();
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
      if (hasCast && d.castSig !== view.castSig) {
        d.castSig = view.castSig;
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

/**
 * The one owner of the Swarm run plate. The UI frame route calls `update` on every presented frame,
 * in flight, paused, docked and on the results; `readView` answers null when no Swarm run is on and
 * the plate leaves. A new run, an exit or a restore retires the old picture at once.
 */
export function createSwarmRunHud({ bus = null, readView }) {
  let active = null;
  let loading = false;
  let stampUntil = null;
  async function cycle() {
    const state = active;
    if (!state || loading || state.mode !== 'flight' || state.ui?.screenStack?.length) return;
    loading = true;
    try {
      const { tryAnotherShip } = await import('./screens/crucible.js');
      if (state === active && tryAnotherShip(bus, state.run)) active = null;
    } finally {
      loading = false;
    }
  }
  const layer = createSwarmHudLayer(cycle);
  const unsubs = ['run:started', 'game:exitToMenu', 'save:restoring']
    .map((event) => bus?.on?.(event, () => { active = null; stampUntil = null; layer.hide(); }));
  unsubs.push(bus?.on?.('ui:nextPracticeShip', cycle));
  return {
    update(state) {
      const view = readView(state);
      layer.update(state, view);
      const d = layer.dom;
      const run = state.run;
      active = view?.visible && run?.practice && !run.telemetry?.saucerFlight
        && (run.phase === 'active' || run.phase === 'wave_intro') ? state : null;
      if (!d) return;
      if (d.nextShip.hidden === !!active) d.nextShip.hidden = !active;
      if (active) {
        const device = getPromptDevice();
        const key = device === 'touch' ? '' : device === 'gamepad' ? gamepadGlyphForAction('mine') : 'N';
        if (d.nextShip.textContent !== 'Next ship') d.nextShip.textContent = 'Next ship';
        if (d.nextShip.getAttribute?.('data-key') !== key) d.nextShip.setAttribute?.('data-key', key);
        if (stampUntil == null) {
          const id = state.entities?.get(state.playerId)?.data?.defId || state.player?.ownedShips?.[state.player.activeShipIndex]?.defId;
          const hull = SHIP_BY_ID.get(id);
          if (hull) {
            d.shipStamp.textContent = hull.name;
            stampUntil = state.simTime + 1;
          }
        }
      }
      const showStamp = !!active && stampUntil != null && state.simTime < stampUntil;
      if (d.shipStamp.hidden === showStamp) d.shipStamp.hidden = !showStamp;
    },
    hide: layer.hide,
    destroy() {
      for (const off of unsubs.splice(0)) if (typeof off === 'function') off();
      layer.destroy();
    },
    get dom() { return layer.dom; },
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
  /* The arrangement follows the room the layer has, which is less than the window once the HUD is enlarged. */
  container: sf-swhud / inline-size;
}
.sf-swhud[hidden] { display: none; }
/* The player's HUD size (visorHudSkin.js) scales the whole layer about the screen's corner, on a box that is
   smaller by the same amount. Every plate keeps its own edge and its distance to the others, at any size. */
:root[data-sf-hud-sized="1"]:not([data-sf-mobile-flight="1"]) .sf-swhud {
  inset: 0 auto auto 0;
  width: calc(100% / var(--sf-hud-size, 1));
  height: calc(100% / var(--sf-hud-size, 1));
  scale: var(--sf-hud-size, 1);
  transform-origin: 0 0;
  --swhud-inset-x: var(--sf-safe-inset-x, 0px);
  --swhud-inset-top: var(--sf-safe-inset-top, 0px);
  --swhud-inset-bottom: var(--sf-safe-inset-bottom, 0px);
}
/* The screen's safe edges do not grow with the HUD. */
:root[data-sf-hud-sized="1"]:not([data-sf-mobile-flight="1"]) .sf-swhud > * {
  --sf-safe-inset-x: calc(var(--swhud-inset-x) / var(--sf-hud-size, 1));
  --sf-safe-inset-top: calc(var(--swhud-inset-top) / var(--sf-hud-size, 1));
  --sf-safe-inset-bottom: calc(var(--swhud-inset-bottom) / var(--sf-hud-size, 1));
}
.sf-swhud__next-ship, .sf-swhud__ship-stamp {
  position:absolute; bottom:calc(16px + var(--sf-safe-inset-bottom, 0px)); left:50%;
  translate:-50% 0; background:#090d10e8; color:#f7b83d;
  border:1px solid #f7b83d; padding:8px 16px; text-transform:uppercase;
  font:800 var(--sf-hud-fs-body, 15px)/1 var(--dp-face-stencil, sans-serif); }
.sf-swhud__next-ship { min-height:44px; pointer-events:auto; touch-action:manipulation; cursor:pointer; }
.sf-swhud__next-ship:not([data-key=""])::after { content:attr(data-key); display:inline-block; margin-left:12px; padding:4px 7px;
  border:1px solid; border-radius:3px; font:700 var(--sf-hud-fs-label, 14px)/1 var(--dp-face-read, sans-serif); }
.sf-swhud__next-ship:is(:hover,:focus-visible) { background:#f7b83d; color:#080a0d; }
.sf-swhud__ship-stamp { bottom:calc(68px + var(--sf-safe-inset-bottom, 0px));
  font-size:clamp(24px,3vw,44px); background:#f7b83d; color:#080a0d; }
html:not(.sf-reduce-motion) .sf-swhud:not([data-reduced="1"]) .sf-swhud__ship-stamp { animation:sf-hull-hit 90ms both; }
@keyframes sf-hull-hit { from { transform:scale(1.14); } 56% { transform:scale(.97); } to { transform:none; } }

/* Desktop Swarm owns the upper centre for chain and announcer. The existing alert floor
   and receipt lane remain live in the upper right, clear of that arcade register. The
   mobile HUD has its own measured placement and must keep control of its lanes. */
@media (min-width: 761px) {
  /* Reserve the outside of the boss lane from first paint. The live band
     solver can still have the last round's rectangles on the first hit. */
  html:not([data-sf-mobile-flight="1"]) body.sf-swarm-flight #alerts {
    position:fixed !important; left:auto !important; right:calc(18px + var(--sf-safe-inset-x, 0px)) !important;
    top:calc(102px * var(--sf-hud-size, 1) + var(--sf-safe-inset-top, 0px)) !important; bottom:auto !important;
    width:min(300px, calc(27.5vw - 26px - var(--sf-safe-inset-x, 0px))) !important;
    transform:none !important; align-items:flex-end;
  }
  html:not([data-sf-mobile-flight="1"]) body.sf-swarm-flight #alerts .sf-alert {
    max-width:100%; white-space:normal; text-align:left;
  }
}
/* At smaller sizes the receipt solver still needs the room below the radar. */
@media (min-width: 1100px) and (min-height: 580px) {
  html:not([data-sf-mobile-flight="1"]) body.sf-swarm-flight #toasts {
    position:fixed !important; left:auto !important; right:18px !important;
    /* Measured by the HUD from the live alert stack (hud:receiptGeometryChanged). */
    top:var(--sf-swarm-receipt-top, 164px) !important; bottom:auto !important;
    width:300px !important; transform:none !important;
  }
}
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
  /* Follows the level readout. */
  top: calc(15px + var(--sf-safe-inset-top, 0px));
  left: calc(108px + var(--sf-safe-inset-x, 0px));
  right: calc(130px + var(--sf-safe-inset-x, 0px));
  height: 3px;
  border:0; border-radius:0;
}
.sf-swhud__xp-fill {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  transform: scaleX(0);
  transition: transform 200ms var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1));
  background: linear-gradient(90deg,#529d8f,var(--visor-ice,#a2f2d8));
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

/* ── XP bar flanks: LV N left,  +1 pick / N picks right ── */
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
  border:0; box-shadow:none; text-shadow:0 1px 4px #000;
  background:linear-gradient(90deg,rgb(5 12 20 / .72),transparent);
}
.sf-swhud__face { width: 23px; height: 23px; object-fit: cover; object-position: 50% 25%; align-self: center; border-radius: 3px; }
.sf-swhud__lv-k {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: var(--sf-hud-fs-label, 14px);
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
  left: 0;
  top: 28px;
  max-width: calc(21vw / var(--sf-hud-size, 1));
  padding: 2px 5px;
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: var(--sf-hud-fs-small, 14px);
  line-height: 1.25;
  color: #fff4dc;
  background: var(--visor-glass, rgb(8 19 27 / .91));
}
.sf-swhud__lv-ride[hidden] { display: none; }

.sf-swhud__picks {
  margin-left: auto;
  padding: 3px 9px 3px 10px;
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: var(--sf-hud-fs-label, 14px);
  line-height: 1.25;
  letter-spacing: .03em;
  color: var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6));
  --pick-accent: var(--dp-lamp, #f2b950);
  border: 1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  border-right: 2px solid var(--pick-accent);
  border-radius: 2px;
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
  max-width: min(300px, calc(50% - 240px));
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
.sf-swhud__cast-line { font-weight: 600; font-size: var(--sf-hud-fs-body, 15px); line-height: 1.28; color: var(--dp-ink, #e8e2d4); }
.sf-swhud__cast-answer { font-weight: 500; font-size: var(--sf-hud-fs-body, 15px); line-height: 1.25; color: var(--dp-phos, #dfeeff); }
.sf-swhud__cast-answer[hidden] { display: none; }
.sf-swhud__note {
  padding: 3px 10px 3px 8px;
  font-weight: 550;
  font-size: var(--sf-hud-fs-small, 14px);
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
  max-width: min(760px, 94%);
}

/* Keep the round name and counter together above the fight. */
.sf-swhud__round {
  --round-accent:var(--visor-ice, #a5eeed);
  position:relative;
  display: inline-flex;
  align-items: center;
  gap: 16px;
  padding: 8px 36px;
  flex: none;
  width: max-content;
  max-width: 100%;
  border:0; box-shadow:none; text-shadow:0 1px 4px #000;
  background:linear-gradient(90deg,transparent,#07131dd9 13%,#07131deb 50%,#07131dd9 87%,transparent);
}
.sf-swhud__round[hidden] { display: none; }
.sf-swhud[data-optic="companion"] .sf-swhud__round[data-mode="fight"] { --round-accent:#7fe4ff; }
.sf-swhud__round[data-mode="between"] {
  --round-accent:var(--dp-lamp-hot, #ffd98c);
}
/* Leave the centre of the plate open. The pilot has two engraved sights.
   Overhead their cuts follow the split crest of the companion's hand. */
@media (min-width:761px) and (min-height:671px) {
  :root:not([data-sf-mobile-flight="1"]) .sf-swhud__round::before,
  :root:not([data-sf-mobile-flight="1"]) .sf-swhud__round::after {
    content:""; position:absolute; width:14px; height:34px; left:11px; opacity:.83;
    background:var(--round-accent);
    clip-path:polygon(100% 0,100% 5%,14% 5%,14% 46%,54% 46%,54% 54%,14% 54%,14% 95%,100% 95%,100% 100%,0 100%,0 0);
  }
  :root:not([data-sf-mobile-flight="1"]) .sf-swhud__round::after { left:auto; right:11px; transform:scaleX(-1); }
  :root:not([data-sf-mobile-flight="1"]) .sf-swhud[data-optic="companion"] .sf-swhud__round::before,
  :root:not([data-sf-mobile-flight="1"]) .sf-swhud[data-optic="companion"] .sf-swhud__round::after {
    clip-path:polygon(97% 0,40% 40%,82% 50%,40% 60%,97% 100%,0 59%,42% 50%,0 41%);
  }
}
.sf-swhud__round-id {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  min-width: 0;
}
.sf-swhud__round-kicker {
  font-family:var(--visor-font, Archivo, sans-serif);
  font-weight:510;
  font-size:var(--flight-legend,14px);
  line-height: 1.1;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--round-accent);
  white-space: nowrap;
}
.sf-swhud__round-name {
  font:550 clamp(19px,1.4vw,27px)/1.2 var(--visor-font, Archivo, sans-serif);
  color:var(--flight-paper,#f5f4eb); letter-spacing:.015em;
}
.sf-swhud__round-sep {
  width: 1px;
  height: 28px;
  flex: none;
  background: var(--visor-flight-glass-rim, rgb(232 226 212 / .20));
}
.sf-swhud__round-sep[hidden] { display: none; }
.sf-swhud__round-stat {
  position:relative;
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  flex: none;
  white-space: nowrap;
}
.sf-swhud__round-stat[hidden] { display: none; }
.sf-swhud__quota {
  position:absolute; inset:auto 0 -6px; height:3px; background:#294653;
  mask-image:linear-gradient(90deg,#000 calc(100% - 1px),transparent calc(100% - 1px));
}
.sf-swhud__quota-fill {
  display:block; height:100%; background:var(--round-accent); transform-origin:0 50%;
}
.sf-swhud[data-optic="companion"] .sf-swhud__quota { transform:skewX(-30deg); }
@media (min-width:761px) {
  .sf-swhud__round-stat:has(.sf-swhud__quota:not([hidden])) { min-width:64px; justify-content:center; }
}
@media (forced-colors:active) {
  .sf-swhud__quota { background:Canvas; border:1px solid CanvasText; }
  .sf-swhud__quota-fill { background:Highlight; forced-color-adjust:none; }
}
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
  font-size: var(--sf-hud-fs-label, 14px);
  line-height: 1.1;
  color: var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6));
}
.sf-swhud__round-unit[hidden] { display: none; }

/* Boss readout keeps the instrument glass and signals danger along its top and armor bar. */
.sf-swhud__boss {
  /* Wide enough to say who it is: at 18vw the name never fitted beside the round and the count. */
  width: max(420px, calc(18vw / var(--sf-hud-size, 1)));
  max-width: 100%;
  box-sizing: border-box;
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
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
}
.sf-swhud__boss-kicker {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: var(--sf-hud-fs-label, 14px);
  letter-spacing: .09em;
  text-transform: uppercase;
  font-variant-caps: small-caps;
  color: var(--dp-danger-hot, #ff8a70);
  flex: none;
}
.sf-swhud__boss-name {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: var(--sf-hud-fs-title, 18px);
  line-height: 1.1;
  letter-spacing: -.01em;
  color: var(--dp-ink, #e8e2d4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sf-swhud__boss-pct {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: var(--sf-hud-fs-title, 18px);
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
.sf-swhud__boss-window {
  position: absolute; inset: 1px; background: linear-gradient(#fffde3, #ffe467 45%, #ffab13);
  box-shadow: inset 0 1px white, inset 0 -1px white;
}
.sf-swhud__boss[data-open="1"] .sf-swhud__boss-inst { color: #fff3ad; font-weight: 800; }
.sf-swhud__boss-segs { position: absolute; inset: 0; }
.sf-swhud__boss-tick { position: absolute; top: 0; bottom: 0; width: 2px; background: #fff2d2; }
.sf-swhud__boss-tick.is-near { background: white; }
html:not(.sf-reduce-motion) .sf-swhud:not([data-reduced="1"]) .sf-swhud__boss-tick {
  animation: sf-notch-drop 70ms linear backwards;
}
html:not(.sf-reduce-motion) .sf-swhud:not([data-reduced="1"]) .sf-swhud__boss-tick.is-near::after {
  content: ""; position: absolute; inset: 0 -1px; background: white;
  animation: sf-notch-near 500ms ease-in-out infinite;
}
@keyframes sf-notch-drop { from { transform:translateY(-5px); } 50%, to { transform:none; } }
@keyframes sf-notch-near { 0%, 100% { opacity:.5; } 50% { opacity:1; } }
.sf-swhud__build-plate { padding: 6px 12px; color: #ffd98c; background: rgb(8 10 14 / .9); border: 1px solid #d89c4b; font-weight: 700; text-align: center; }
.sf-swhud__build-plate[hidden] { display: none; }
.sf-swhud__boss-inst {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: var(--sf-hud-fs-body, 15px);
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
  border:0; box-shadow:none; text-shadow:0 1px 4px #000;
  background:radial-gradient(ellipse 52% 80% at center,rgb(3 9 15 / .91) 30%,transparent);
}
.sf-swhud__chain[hidden] { display: none; }
.sf-swhud__chain-row {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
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
.sf-swhud__chain-pay {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: var(--sf-hud-fs-label, 14px);
  letter-spacing: 0.01em;
  color: var(--dp-ink-dim, #b7b4a6);
}
.sf-swhud__chain-pay[hidden] { display: none; }
.sf-swhud__chain-count {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: var(--sf-hud-fs-label, 14px);
  color: var(--dp-ink-dim, #b7b4a6);
}
.sf-swhud__chain-count[hidden] { display: none; }
.sf-swhud__chain-line {
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 600;
  font-size: var(--sf-hud-fs-label, 14px);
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

/* ── 4. Top-right Scrap ── */
.sf-swhud__purse {
  position: fixed;
  top: calc(34px + var(--sf-safe-inset-top, 0px));
  right: calc(18px + var(--sf-safe-inset-x, 0px));
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  padding: 5px 10px 6px 14px;
  border:0; box-shadow:none; text-shadow:0 1px 4px #000;
  background:linear-gradient(270deg,rgb(5 12 20 / .73),transparent);
}
.sf-swhud__scrap-row {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}
.sf-swhud__receipt {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sf-swhud__slot { display: flex; overflow: clip; }
.sf-swhud__room-mult {
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: var(--sf-hud-fs-body, 15px);
  line-height: 1;
  color: #fff4dc;
  padding: 2px 5px;
  background: rgb(255 106 43 / .28);
  border-bottom: 1px solid var(--fh-hazard, #ff6a2b);
}
.sf-swhud__room-mult[hidden] { display: none; }
/* The slot swallows the moving tooth at its edge. The multiplier and the
   right-aligned balance stay clear all the way through the deposit. */
.sf-swhud__receipt[hidden] { display: none; }
.sf-swhud__award {
  padding: 0 11px 0 7px;
  font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 800;
  font-size: var(--sf-hud-fs-label, 14px);
  line-height: 20px;
  color: #18100a;
  text-shadow: none;
  background: var(--dp-lamp, #f2b950);
  clip-path: polygon(0 0, calc(100% - 6px) 0, 100% 50%, calc(100% - 6px) 100%, 0 100%);
}
.sf-swhud__award[hidden] { display: none; }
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
.sf-swhud__scrap-word {
  align-self: center;
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 500;
  font-size: var(--sf-hud-fs-label, 14px);
  color: var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6));
}

/* ── 9. Short laptop (1366x650): slightly tighter top band ── */
@media (max-height: 670px) and (min-width: 761px) {
  .sf-swhud__centre { top: calc(25px + var(--sf-safe-inset-top, 0px)); gap: 4px; }
  .sf-swhud__round { padding: 4px 18px 5px; gap: 14px; }
  .sf-swhud__round-name { font-size: var(--sf-hud-fs-title, 18px); }
  .sf-swhud__round-num { font-size: 25px; }
  .sf-swhud__purse { top: calc(32px + var(--sf-safe-inset-top, 0px)); }
  .sf-swhud__scrap-num { font-size: 25px; }
}

/* Between the small-window and full-size arrangements there is room for
   a compact cast, the whole boss name and a stacked Scrap receipt. Leave
   two clear gutters around the centre even with an inset on both edges. */
@media (min-width: 761px) {
  @container sf-swhud (max-width: 1099px) {
    :root:not([data-sf-mobile-flight="1"]) .sf-swhud__centre {
      max-width: 45%;
    }
    :root:not([data-sf-mobile-flight="1"]) .sf-swhud__notes {
      max-width: calc(27.5% - 25px - var(--sf-safe-inset-x, 0px));
    }
    :root:not([data-sf-mobile-flight="1"]) .sf-swhud__cast-row {
      flex-wrap: wrap;
      row-gap: 2px;
    }
    :root:not([data-sf-mobile-flight="1"]) .sf-swhud__receipt {
      position: absolute;
      top: 100%;
      right: 8px;
    }
  }
  @container sf-swhud (max-width: 860px) {
    :root:not([data-sf-mobile-flight="1"]) .sf-swhud__boss {
      padding-inline: 9px;
    }
    :root:not([data-sf-mobile-flight="1"]) .sf-swhud__boss-id {
      flex-direction: column;
      gap: 2px;
    }
    :root:not([data-sf-mobile-flight="1"]) .sf-swhud__boss-head { align-items: end; }
    :root:not([data-sf-mobile-flight="1"]) .sf-swhud__scrap-word { display: none; }
  }
}

/* ── 9. Phone & narrow viewports (390x844): same hierarchy compressed into two clean top rows ── */
@media (max-width: 760px) {
  .sf-swhud__xp-rail { height: 5px; }
  /* At windowed widths, LV, picks and the deposit share the top row. */
  :root:not([data-sf-mobile="1"]) .sf-swhud__xp-rail {
    top: calc(36px + var(--sf-safe-inset-top, 0px));
    left: calc(10px + var(--sf-safe-inset-x, 0px));
    right: calc(10px + var(--sf-safe-inset-x, 0px));
  }
  .sf-swhud__xp-flanks {
    top: calc(8px + var(--sf-safe-inset-top, 0px));
    left: calc(10px + var(--sf-safe-inset-x, 0px));
    right: calc(10px + var(--sf-safe-inset-x, 0px));
  }
  .sf-swhud__lv-n { font-size: var(--sf-hud-fs-title, 18px); }
  .sf-swhud__purse {
    top: calc(8px + var(--sf-safe-inset-top, 0px));
    right: calc(10px + var(--sf-safe-inset-x, 0px));
    padding: 2px 6px 2px 12px;
    gap: 1px;
  }
  .sf-swhud__scrap-num { font-size: 20px; }
  .sf-swhud__chip-svg { width: 15px; height: 15px; }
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
    width: calc(100% - 20px);
    max-width: 370px;
    gap: 4px;
  }
  .sf-swhud__round {
    padding: 4px 12px 5px;
    gap: 10px;
    max-width: 100%;
  }
  .sf-swhud__round-name { font-size: var(--sf-hud-fs-lead, 16px); }
  .sf-swhud__round-num { font-size: 22px; }
  .sf-swhud__round-sep { height: 22px; }
  .sf-swhud__boss { width: 100%; padding: 5px 10px 7px; }
  .sf-swhud__boss-kicker { letter-spacing: .03em; }
  .sf-swhud__boss-name, .sf-swhud__boss-pct { font-size: var(--sf-hud-fs-body, 15px); }
  .sf-swhud__chain-mult { font-size: var(--sf-hud-fs-title, 18px); }
  .sf-swhud__notes {
    top: calc(122px + var(--sf-safe-inset-top, 0px));
    left: 10px;
    max-width: calc(100% - 20px);
  }
}

/* In compact flight the cash and multiplier share one line below the total.
   Keep that line within the same seat between the vitals and the menu. */
:root[data-sf-mobile-flight="1"] .sf-swhud__receipt {
  position:absolute; top:calc(100% + 4px); right:0;
}
@media (max-width: 440px) {
  .sf-swhud__scrap-row { gap:4px; }
  .sf-swhud__scrap-word { display:none; }
  .sf-swhud__receipt { gap:4px; }
  .sf-swhud__room-mult { font-size:var(--sf-hud-fs-label, 14px); padding:2px 3px; }
  .sf-swhud__award { padding:0 8px 0 4px; }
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
  border:0; box-shadow:none; text-shadow:0 1px 4px #000;
  background:radial-gradient(ellipse 52% 80% at center,rgb(3 9 15 / .91) 30%,transparent);
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__chain {
  align-items: flex-start;
  padding: 2px 10px;
  border:0; box-shadow:none; text-shadow:0 1px 4px #000;
  background:radial-gradient(ellipse 52% 80% at center,rgb(3 9 15 / .91) 30%,transparent);
}
/* On portrait phones the boss instruction takes the row above BOOST. */
@media (orientation: portrait) {
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__boss:has(.sf-swhud__boss-inst:not([hidden])) ~ .sf-swhud__chain {
    visibility: hidden;
  }
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__notes {
  top: calc(176px + var(--sf-safe-top, 0px));
  left: calc(10px + var(--sf-safe-left, 0px));
  max-width: calc(100vw - 142px - var(--sf-safe-left, 0px) - var(--sf-safe-right, 0px));
}
/* On tablets the scope owns the upper right. Keep the pick beside LV and let the
   boss / chain finish before the next note, including a two-line boss instruction. */
@media (orientation: landscape) {
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__centre { max-width: 400px; }
  :root[data-sf-mobile-flight="1"] .sf-swhud__boss { width: 100%; }
}
@media (orientation: landscape) and (min-height: 501px) {
  :root[data-sf-mobile-flight="1"] .sf-swhud__picks { margin-left: 8px; margin-right: auto; }
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__notes {
    top: max(calc(198px + var(--sf-safe-top, 0px)), calc(var(--sf-swhud-centre-foot, 0px) + 8px));
    max-width: min(340px, 40vw);
  }
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body.sf-swarm-hud #alerts .sf-alert--floor.sf-alert--danger {
    position: fixed;
    top: calc(8px + var(--sf-safe-top, 0px));
    left: calc(220px + var(--sf-safe-left, 0px));
    right: calc(290px + var(--sf-safe-right, 0px));
    width: fit-content;
    margin-inline: auto;
    text-align: center;
  }
}
/* The fallback round brief sits between LV / picks and the mirrored power keys. */
@media (orientation: landscape) and (max-height: 500px) {
  /* BOOST starts at 48vh. Keep the timer across from the boss below the power keys. */
  :root[data-sf-mobile-flight="1"] .sf-swhud__chain {
    position: fixed;
    top: calc(110px + var(--sf-safe-top, 0px));
    right: calc(10px + var(--sf-safe-right, 0px));
    max-width: 156px;
  }
  :root[data-sf-mobile-flight="1"] .sf-swhud__chain-row { flex-wrap: wrap; gap: 2px 6px; }
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-swhud__centre {
    max-width: min(370px, calc(100vw - 190px - var(--sf-safe-left, 0px) - var(--sf-safe-right, 0px)));
  }
  :root[data-sf-mobile-flight="1"] .sf-swhud__boss { padding: 4px 9px 5px; gap: 3px; }
  :root[data-sf-mobile-flight="1"] .sf-swhud__boss-head { gap: 6px; }
  :root[data-sf-mobile-flight="1"] .sf-swhud__boss-kicker { letter-spacing: .03em; }
  :root[data-sf-mobile-flight="1"] .sf-swhud__boss-bar { height: 9px; }
  :root[data-sf-mobile-flight="1"] .sf-swhud__cast {
    --cast-tools: 168px;
    position: fixed;
    top: calc(57px + var(--sf-safe-top, 0px));
    left: calc(190px + var(--sf-safe-left, 0px));
    right: calc(var(--cast-tools) + var(--sf-safe-right, 0px));
    max-width: 410px;
    padding: 3px 8px;
    gap: 1px;
    container-type: inline-size;
    background: linear-gradient(90deg, rgb(5 12 20 / .94), rgb(5 12 20 / .78));
  }
  :root[data-sf-mobile-flight="1"]:has(.mf-arc > :nth-child(4 of .mf-power:not([hidden]))) .sf-swhud__cast {
    --cast-tools: 310px;
  }
  :root[data-sf-mobile-flight="1"][data-sf-mobile-lefty="1"] .sf-swhud__cast {
    left: calc(var(--cast-tools) + var(--sf-safe-left, 0px));
    right: calc(190px + var(--sf-safe-right, 0px));
    margin-left: auto;
  }
  :root[data-sf-mobile-flight="1"] :is(.sf-swhud__cast-line, .sf-swhud__cast-answer:not([hidden])) {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
    overflow: hidden;
  }
  /* In a narrow gap spend both lines on the counter. The scope retains the job icons. */
  @container (max-width: 360px) {
    :root[data-sf-mobile-flight="1"] .sf-swhud__cast:has(.sf-swhud__cast-answer:not([hidden])) .sf-swhud__cast-row,
    :root[data-sf-mobile-flight="1"] .sf-swhud__cast-glyphs { display: none; }
    :root[data-sf-mobile-flight="1"] :is(.sf-swhud__cast-line, .sf-swhud__cast-answer:not([hidden])) {
      -webkit-line-clamp: 2;
    }
  }
}
@media (orientation: landscape) and (max-height: 500px) {
  /* Fit between vitals and the bank. The wider desktop typescale for Scrap
     starts at 761px, including phones turned sideways. */
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body.sf-swarm-hud #alerts .sf-alert--floor.sf-alert--danger {
    --bank-gutter: 308px;
    left: calc(194px + var(--sf-safe-left, 0px)) !important;
    right: calc(var(--bank-gutter) + var(--sf-safe-right, 0px)) !important;
    width: auto !important;
    justify-content: center;
  }
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"][data-sf-mobile-lefty="1"] body.sf-swarm-hud #alerts .sf-alert--floor.sf-alert--danger {
    left: calc(var(--bank-gutter) + var(--sf-safe-left, 0px)) !important;
    right: calc(194px + var(--sf-safe-right, 0px)) !important;
  }
}
@media (orientation: landscape) and (max-height: 500px) and (max-width: 760px) {
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body.sf-swarm-hud #alerts .sf-alert--floor.sf-alert--danger {
    --bank-gutter: 280px;
    padding: 4px;
    gap: 4px;
    font-size: var(--sf-hud-fs-small, 14px);
    line-height: 1.25;
    letter-spacing: .03em;
  }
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
.sf-swhud[data-reduced="1"] .sf-swhud__picks,
.sf-swhud[data-reduced="1"] [data-swap],
html.sf-reduce-motion .sf-swhud__picks,
html.sf-reduce-motion .sf-swhud [data-swap],
html.sf-reduce-flash .sf-swhud__picks {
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

  html.sf-reduce-motion .sf-swhud__picks, html.sf-reduce-motion .sf-swhud [data-swap] { animation: none !important; }
  html.sf-reduce-motion .sf-swhud__xp-fill, html.sf-reduce-motion .sf-swhud__xp-tip-rail, html.sf-reduce-motion .sf-swhud__boss-burn, html.sf-reduce-motion .sf-swhud__boss-fill { transition: none !important; }


@media (forced-colors: active) {
  .sf-swhud__xp-rail, .sf-swhud__boss-bar, .sf-swhud__chain-track { background: Canvas; border: 1px solid CanvasText; }
  .sf-swhud__xp-fill, .sf-swhud__boss-fill, .sf-swhud__chain-fill { background: Highlight; forced-color-adjust: none; }
  .sf-swhud__round, .sf-swhud__boss, .sf-swhud__purse, .sf-swhud__lv, .sf-swhud__picks, .sf-swhud__chain {
    background: Canvas; color: CanvasText; text-shadow: none;
  }
  /* the chapter name's own spray shadow is a direct rule, so the plate's none above
     (inherited) would lose to it; forced colours remove it at the element itself */
  .sf-swhud__round-name { text-shadow: none; }
  .sf-swhud__award { background: Highlight; color: HighlightText; forced-color-adjust: none; }
}
`;
