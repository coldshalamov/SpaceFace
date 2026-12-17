// SWARM-02 — the arcade juice layer (SWARM_ARCADE §5, §10 step 2).
//
// The DOM half of the swarm-only feedback layer. swarmJuice (src/systems/swarmJuice.js)
// publishes the honest events — kill popups with cause words, the multi-kill announcer,
// round slam and clear tally, boss card/bar/down, chain tiers and the shatter — and this
// layer draws them, top-centre and at the kill point, louder than Adventure is allowed
// to be (§11 decision 4: the in-flight arcade layer is Swarm's own style).
//
// Gates: a live swarm-ruleset run in flight mode, and the one setting —
// Arcade effects: Full / Reduced / Off (settings.video.arcadeEffects), which also obeys
// motionReduce/flashReduce through arcadeEffectsLevel. Reduced keeps every word and drops
// the motion; Off drops the layer entirely. Popups are pooled (30+ bodies die a minute).
//
// Ownership: read-only presentation. It never writes state.run and never emits gameplay
// intents; the only outbound traffic is its own DOM.

import { ensureStyle } from './kit/style.js';
import { claimCalloutVoice, resetCalloutVoice } from './calloutVoice.js';
import { flightWarningByState, invalidateAvoidRects } from './hudAvoidRects.js';
import { subjectHullScreenRect } from './masslineHud.js';
import { readIronMawMouth } from '../combat/capitalBossGeometry.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';
import { SWARM_CHAIN_WARN_S, SWARM_CHAIN_WINDOW_S } from '../systems/swarmChain.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { pickWords, verbChipKey } from './controlPrompts.js';
import { getPromptDevice } from './bindings.js';
import { TARGET_KEY_HOSTILE } from './targetKeys.js';
import {
  chainCauseBadge,
  chainWindowRemaining,
  swarmChainBridge,
  swarmChainReadout,
  swarmStyleReadout,
} from './survivalHud.js';
import { getStage } from './stage.js';
import { floatLedger, FT_PRIORITY } from './floatingTextRules.js';
import { arcadeEffectsLevel, kilnMomentLine, kilnSilentFor } from '../data/swarmJuice.js';
import { KILN_ZONE_BARKS } from '../data/barks.js';
import { visibleTeachingCardId } from './swarmTeaching.js';
import { IMPACT_CHAIN } from '../data/killBeat.js';
import { worldNowFor } from '../render/worldFrame.js';
import { injectOrrery } from './orrery/tokens.js';
import { championNameplateCss, liveChampionNameplate } from './hudBrackets.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };
import { readPageProfileItem, writePageProfileItem } from '../save/store/saveFileStore.js';

export { kilnSilentFor };

const STYLE_ID = 'sf-sj-css';
const POPUP_POOL = 40;
const IMPACT_POPUP_LIFE_S = IMPACT_CHAIN.wordEndS - IMPACT_CHAIN.wordS;
const SCORE_HEIGHT = 26;
const WORD_HEIGHT = 41;
const IMPACT_GAP = 8;
// Start at the projected contact. Only a blocked label needs a search. Each vertical
// step clears one more row, including adjacent plates such as the XP rail and round.
function impactTop(x, y, half, h, blocks, down, limit) {
  for (let i = 0; i < blocks.length; i++) {
    const r = blocks[i];
    if (x + half + IMPACT_GAP <= r.left || x - half >= r.right + IMPACT_GAP
      || y + h + IMPACT_GAP <= r.top || y >= r.bottom + IMPACT_GAP) continue;
    y = down ? Math.ceil(r.bottom + IMPACT_GAP) : Math.floor(r.top - h - IMPACT_GAP);
    if (!Number.isFinite(y) || y < IMPACT_GAP || y > limit) return NaN;
    i = -1;
  }
  return y;
}

const CALL_TTL_S = 1.25;
const TIER_TTL_S = 1.4;
const SLAM_LINGER_S = 0.75;
const SLAM_MAX_S = 1.9;
/** A round that asks a question holds its card long enough to read the question and find the key. */
const SLAM_ANSWER_S = 3.0;
/** fh2-content-first-hour-zone-chapter-plates — a zone-opening chapter plate holds 2.2 s. */
export const SWARM_ZONE_PLATE_S = 2.2;
export const TALLY_ROW_STAGGER_S = 0.16;
const TALLY_HOLD_S = 1.7;
const CARD_TTL_S = 1.55;
/** fh2-feel-verbs-boss-kill-moment — the stencilled boss-down word holds 1.6 s. */
export const SWARM_BOSSDOWN_TTL_S = 1.6;
const BOSSDOWN_TTL_S = SWARM_BOSSDOWN_TTL_S;
/** The killing blow's cause only names the boss word when it landed with the fall. */
export const SWARM_BOSS_DOWN_CAUSE_WINDOW_S = 1;
const SHATTER_TTL_S = 1.25;
/** fh2-feel-verbs-mastery-marks — a first's stencil stamp holds top-centre for this long. */
export const SWARM_MASTERY_STAMP_TTL_S = 0.9;
/** fh2-u-line-techniques — a near-miss card holds long enough to read its one line. */
export const SWARM_TECHNIQUE_CARD_TTL_S = 2.4;
/** Learned Line techniques persist here (the range-licence pattern): once stamped, never carded again. */
export const SWARM_LINE_TECHNIQUES_KEY = STORAGE_KEYS.pageKeys.lineTechniques;

export function readLearnedLineTechniques(storage) {
  const out = new Set();
  try {
    const raw = JSON.parse(readPageProfileItem(SWARM_LINE_TECHNIQUES_KEY, storage) || 'null');
    const ids = Array.isArray(raw) ? raw : [];
    for (const id of ids.slice(0, 16)) {
      if (typeof id === 'string' && /^[a-z][a-z0-9_]*$/.test(id)) out.add(id);
    }
  } catch { /* no storage: learned lasts this session only */ }
  return out;
}

export function storeLearnedLineTechniques(learned, storage) {
  try {
    writePageProfileItem(
      SWARM_LINE_TECHNIQUES_KEY, JSON.stringify([...(learned || [])].slice(0, 16)), storage);
  } catch { /* optional local record */ }
}
// Exactly one short headline at a time across calls, beats, and shatter — high enough not to cross the ship.
const MAX_CALL_LINES = 1;
// Higher speaks over lower. Boss beats outrank kill words; counted repeats and small receipts
// (a close call, a pile-up tick) never talk over a bigger moment.
const CALL_PRIORITY = Object.freeze({ bossdown: 5, bossact: 4, overdrive: 3, chainstar: 3,
  firstbeat: 4, multikill: 3, callin: 2, revenge: 2, closecall: 2, pileup: 2, collateral: 1, discharge: 1,
  // A recovery word (SHIELD BACK, HULL PATCHED) is a receipt, never news over a fight word.
  recovery: 1 });
const CALL_PRIORITY_DEFAULT = 2;
/** A beat that waited this long behind a higher one is stale news — it is dropped, not shown late. */
const BEAT_STALE_S = 12;

/** Plain-word sanitation for announcer callouts (never leaks internal words like COLLATERAL). */
export function swarmAnnounceDisplayText(text, kind = '') {
  const raw = String(text || '').trim();
  if (!raw) return '';
  // An enemy killed by the room or by another enemy: they caught each other, not "friendly fire"
  // (which reads as the player hurting an ally).
  const internal = /^(COLLATERAL|FRIENDLY FIRE)(?![A-Z])/i;
  if (internal.test(raw)) return raw.replace(internal, 'CROSSFIRE');
  if (kind === 'collateral') return 'CROSSFIRE';
  return raw;
}

/** The popup's one line: the money/score figure first, the cause word riding it. */
export function swarmPopupText({ word = '', score = 0, credits = 0 } = {}) {
  const parts = [];
  if (Number.isFinite(score) && score > 0) parts.push(`+${Math.round(score)}`);
  else if (Number.isFinite(credits) && credits > 0) parts.push(`+${Math.round(credits)} CR`);
  if (typeof word === 'string' && word) parts.push(word);
  return parts.join(' ');
}

/**
 * The boss-kill moment's second line: the killing blow's cause in the player's verbs —
 * a body thrown into the boss, a plough finish, or guns. Any other end (the room, a
 * machine, attrition) names nothing: the word stands alone rather than guessing.
 */
export const SWARM_BOSS_DOWN_CAUSE_WORDS = Object.freeze({
  collision: 'THROWN MASS',
  throwKillHeavy: 'THROWN MASS',
  ploughKill: 'PLOUGHED',
  direct: 'GUNS',
});

/** The stencilled boss word: `<NAME> DOWN` plus its cause line when the blow's cause is known. */
export function swarmBossDownWord(name, cause = '') {
  const clean = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  return Object.freeze({
    title: clean ? `${clean.toUpperCase()} DOWN` : 'BOSS DOWN',
    cause: SWARM_BOSS_DOWN_CAUSE_WORDS[cause] || '',
  });
}

/** The word a player reads for each answering verb of the wave table (survivalWaves SURVIVAL_ANSWER_VERBS). */
const ANSWER_VERB_WORD = Object.freeze({
  telekinesis: 'Telekinesis', lock: 'Lock', rope: 'Rope', throw: 'Throw', shove: 'Shove', well: 'Pull',
});

/**
 * The round's question and the verb that answers it, read from the wave table (the one source): a
 * round the table does not ask answers null. The verb is a token (rope, telekinesis, lock, throw,
 * shove, well); swarmAnswerKeys turns it into the keys on the player's own bindings.
 */
export function swarmRoundAnswer(wave, arenaId = null) {
  if (!Number.isInteger(wave) || wave < 1) return null;
  const course = swarmCourseFor(wave, arenaId);
  if (!course || typeof course.answerVerb !== 'string' || !ANSWER_VERB_WORD[course.answerVerb]) return null;
  const question = typeof course.question === 'string' ? course.question.trim() : '';
  if (!question) return null;
  return Object.freeze({ verb: course.answerVerb, word: ANSWER_VERB_WORD[course.answerVerb], question });
}

/** The key glyphs that answer a verb, from the live binding table (words only where no key reads). */
export function swarmAnswerKeys(state, verb) {
  // Touch has no keys: the phone deck labels its buttons with words (src/systems/mobile). The Line button
  // reads ROPE; Pull, Shove and Telekinesis buttons read the verb's own word, so they add no chip;
  // Lock is a tap on a body, not a button. A verb with no button of its own shows its word and no glyph,
  // never a made-up one.
  if (getPromptDevice() === 'touch') {
    switch (verb) {
      case 'rope': return ['Rope'];
      case 'throw': return ['Rope', 'Telekinesis'];
      default: return [];
    }
  }
  const key = (action, fallback = '') => verbChipKey(state, action) || fallback;
  switch (verb) {
    case 'telekinesis': return [key('telekinesis', 'RMB')];
    case 'lock': return [key('cycleTarget', TARGET_KEY_HOSTILE)];
    case 'rope': return [key('tether', 'F')];
    case 'throw': return [key('tether', 'F'), key('telekinesis', 'RMB')];
    case 'shove': return [key('shove')];
    case 'well': return [key('pull')];
    default: return [];
  }
}

/**
 * The round banner's single subtitle line: a newcomer debut takes the slot first (so a boss
 * round that also debuts a new threat still introduces the newcomer), then a boss name, then
 * the authored round's one-line question or opening twist clause.
 */
export function swarmSlamSub({ wave = null, boss = null, newcomer = null, arenaId = null } = {}) {
  const bossName = boss && typeof boss.name === 'string' && boss.name ? boss.name : '';
  const newName = newcomer && typeof newcomer.name === 'string' && newcomer.name ? newcomer.name : '';
  // The first five rounds are the one-verb teaching ladder: they ALWAYS say their authored
  // verb-ladder question, even when the round introduces a new enemy or the Iron Maw.
  const asked = Number.isInteger(wave) ? swarmRoundAnswer(wave, arenaId) : null;
  if (asked) return asked.question;
  if (newName) return `New threat · ${newName}`;
  if (bossName) return `Boss · ${bossName}`;
  const course = Number.isInteger(wave) ? swarmCourseFor(wave, arenaId) : null;
  if (course && typeof course.question === 'string' && course.question.trim()) {
    return course.question.trim();
  }
  if (course && typeof course.twist === 'string' && course.twist.trim()) {
    const first = course.twist.split('.')[0].trim();
    if (first) return first.charAt(0).toUpperCase() + first.slice(1) + '.';
  }
  return '';
}

/**
 * The chapter plate's words, from the slam payload's `zone` field (zone-plate-data):
 * the chapter name in stencil capitals, the stars banked in that zone's record as
 * three glyphs (the crucible door's own marks), and Kiln's chapter line at zones
 * two and three. Null when the payload carries no zone or a malformed one — an
 * ordinary round's slam has no chapter row.
 */
export function swarmZonePlate(zone) {
  if (!zone || typeof zone !== 'object') return null;
  const name = typeof zone.name === 'string' ? zone.name.trim().replace(/\s+/g, ' ') : '';
  if (!Number.isInteger(zone.index) || zone.index < 0 || !name) return null;
  const stars = Number.isInteger(zone.starsEarned) ? Math.max(0, Math.min(3, zone.starsEarned)) : 0;
  const bark = KILN_ZONE_BARKS[zone.index];
  return Object.freeze({
    index: zone.index,
    title: name.toUpperCase(),
    stars: '★'.repeat(stars) + '☆'.repeat(3 - stars),
    starsEarned: stars,
    kiln: bark && typeof bark.text === 'string' ? bark.text : null,
  });
}

/**
 * The round-slam card's words. The persistent Round Plate already reads `ROUND N · <Name> · N
 * left`, so the card below it must not repeat the kicker or the name; it carries the round's one
 * subtitle and any host line. Round one's host line belongs to its clear. Later cards add her
 * start line only when the subtitle is not already Madame Kiln's authored question.
 * The one exception to the no-name rule is a zone start: its `chapter` row carries the
 * zone's own name (never the round's course name, which is the persistent plate's).
 */
export function swarmSlamBanner({ wave = null, boss = null, newcomer = null, arenaId = null, zone = null } = {}) {
  const sub = swarmSlamSub({ wave, boss, newcomer, arenaId });
  const course = Number.isInteger(wave) ? swarmCourseFor(wave, arenaId) : null;
  const answer = Number.isInteger(wave) ? swarmRoundAnswer(wave, arenaId) : null;
  const subIsKiln = !!answer || !!(course && typeof course.question === 'string'
    && sub === course.question.trim());
  const chapter = swarmZonePlate(zone);
  return Object.freeze({
    kicker: '',
    title: '',
    chapter,
    sub,
    answer,
    kiln: chapter?.kiln || (subIsKiln ? null : kilnMomentLine('start', { wave: Number.isInteger(wave) ? wave : 0 })),
  });
}

/** Plain-language style tier label for the top-centre meter (never IGNITION/FLARE/NOVA). */
export function swarmHeroTierText(chain, arenaId = null) {
  const read = swarmStyleReadout(chain, { arenaId });
  if (!read) return '';
  return read.kilnTop ? `${read.mult} · ${read.kilnTop}` : read.mult;
}

function makeNode(doc, tag, cls, parent, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  if (parent) parent.appendChild(node);
  return node;
}

// Quantised, cached `scaleX` — the shared one lives in hud.js's own closure, but this module keeps
// its own last-written value so a settled bar (a static boss meter between hits, the chain window
// decaying to 0) skips both the `toFixed` string and the CSS re-parse. Same rounding (thousandths,
// clamped to 0..1) as hud.js's setScaleX, so the picture is unchanged.
// `hidden` is a presentation attribute: assigning it marks the element for a style recalculation
// even when the value is the one it already has. The update below runs every frame and used to
// assign about ten of them unchanged; write only on a change.
function setHidden(el, value) {
  if (el && el.hidden !== value) el.hidden = value;
}

// Use the round plate's own flow while it is on screen. One live collection
// follows a remount in either update order. No box reads or per-frame selectors.
function seatChapter(dom, active) {
  if (!dom?.slam) return;
  const round = active && dom.wideChapter?.matches && dom.roundPlates?.[0];
  const slot = round && !round.hidden ? round : dom.col;
  if (!slot || slot === dom.slam.parentNode) return;
  slot.appendChild(dom.slam);
  invalidateAvoidRects(dom.root.ownerDocument);
}

// In Adventure, put the instruction and stamp in the banner's own flex flow.
// The stage can swap status lamps underneath without measuring either row.
function seatAdventureInstruction(dom, active) {
  if (!dom) return;
  const lane = active && document.getElementById('alerts') || dom.root;
  if (dom.col.parentNode === lane) return;
  lane.appendChild(dom.col);
  invalidateAvoidRects(dom.root.ownerDocument);
}

function setScaleX(el, value) {
  if (!el) return;
  const raw = Number.isFinite(value) ? value : 0;
  const bounded = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  const next = Math.round(bounded * 1000) / 1000;
  if (el._sfScaleX === next) return;
  el._sfScaleX = next;
  el.style.transform = `scaleX(${next})`;
}

export const swarmJuiceHud = {
  id: 'swarmJuiceHud',
  name: 'swarmJuiceHud',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this.registry = ctx.registry;
    this._impactBlocks = [];
    this._dom = null;
    this._resetModel();
    this._unsubs = [];
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('swarm:word', (p) => this._queueImpactPopup(p, p?.kind)));
    this._unsubs.push(this.bus.on('swarm:killPopup', (p) => this._queueImpactPopup(p, 'score')));
    // fh2-feel-verbs-mastery-marks — the detector's stamp receipt for a once-ever first.
    this._unsubs.push(this.bus.on('swarm:masteryStamp', (p) => this._onMasteryStamp(p)));
    // fh2-u-line-techniques — the detector's near-miss receipt for its one-line card.
    this._unsubs.push(this.bus.on('swarm:lineTechniqueNear', (p) => this._onLineTechniqueNear(p)));
    this._unsubs.push(this.bus.on('swarm:announce', (p) => this._onAnnounce(p)));
    this._unsubs.push(this.bus.on('run:objectiveKill', (p) => {
      if (typeof p?.word === 'string' && p.word) {
        this._onAnnounce({ kind: 'bossdown', text: p.word.toUpperCase(), count: 1 });
      }
    }));
    this._unsubs.push(this.bus.on('swarm:roundSlam', (p) => this._onSlam(p)));
    this._unsubs.push(this.bus.on('swarm:roundClear', (p) => this._onClear(p)));
    this._unsubs.push(this.bus.on('swarm:bossIntro', (p) => this._onBossIntro(p)));
    this._unsubs.push(this.bus.on('swarm:bossHp', (p) => this._onBossHp(p)));
    this._unsubs.push(this.bus.on('swarm:bossDown', (p) => this._onBossDown(p)));
    this._unsubs.push(this.bus.on('swarm:bossMove', (p) => {
      this._bossMove = typeof p?.word === 'string' ? p.word : '';
      this._bossInstruction = typeof p?.instruction === 'string' ? p.instruction : '';
      this._bossMoveUntil = Number.isFinite(p?.ttl) && Number.isFinite(this.state?.simTime)
        ? this.state.simTime + p.ttl : 0;
    }));
    this._unsubs.push(this.bus.on('swarm:chain', (p) => this._onChain(p)));
    this._unsubs.push(this.bus.on('swarm:chainBroken', (p) => this._onChainBroken(p)));
    this._unsubs.push(this.bus.on('swarm:chainTier', (p) => this._onChainTier(p)));
    this._unsubs.push(this.bus.on('swarm:chainShatter', (p) => this._onShatter(p)));
    // inf-overdrive-mark: the opened window keeps a persistent mark on the chain hero while it
    // holds — the one-shot announcement named it, the hero keeps saying it until the chain breaks.
    this._unsubs.push(this.bus.on('swarm:overdrive', (p) => this._onHeroOverdrive(p)));
    this._unsubs.push(this.bus.on('run:waveStarted', (p) => this._onFight(p)));
    this._unsubs.push(this.bus.on('run:started', () => this._resetModel()));
    this._unsubs.push(this.bus.on('run:ended', () => this._resetModel()));
    this._unsubs.push(this.bus.on('swarm:scoreboardToggle', () => this._onScoreboardToggle()));
  },

  destroy() {
    seatChapter(this._dom, false);
    seatAdventureInstruction(this._dom, false);
    this._clearImpactPopups();
    this._releaseStageBanner();
    if (swarmChainBridge.owner === 'juice') swarmChainBridge.owner = null;
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    if (this._dom && this._dom.root && this._dom.root.parentNode) {
      this._dom.root.parentNode.removeChild(this._dom.root);
    }
    this._dom = null;
    this.registry = null;
  },

  newGame() {
    this._resetModel();
  },

  _resetModel() {
    seatChapter(this._dom, false);
    seatAdventureInstruction(this._dom, false);
    resetCalloutVoice();
    this._releaseStageBanner();
    // The shared lane bridge is a singleton: a fresh run must not inherit the previous run's
    // "clear owns the beat" / banner state (a test or a retry would hide the first chain).
    swarmChainBridge.bannerActive = false;
    swarmChainBridge.subCallActive = false;
    swarmChainBridge.clearActive = false;
    this._chain = 0;
    this._chainBest = 0;
    this._chainCause = null;
    this._chainStep = 0;
    this._chainAt = null;
    this._lastHeroChain = 0;
    this._heroBumpPhase = '';
    this._heroTier = '';
    this._heroUrgency = '';
    this._heroOverdrive = '';
    this._heroPipsLit = -1;
    this._overdriveRate = 0;
    this._tierName = '';
    this._tierUntil = 0;
    this._calls = [];
    this._clearImpactPopups();
    this._slam = null;
    this._fightUntil = 0;
    this._clear = null;
    this._card = null;
    this._bossHp = null;
    this._bossMove = '';
    this._bossInstruction = '';
    this._bossMoveUntil = 0;
    this._bossDownUntil = 0;
    this._bossDownWord = null;
    this._lastKillCause = null;
    this._isBossClass = null;
    this._championPlateText = '';
    this._mawAperture = {};
    this._shatter = null;
    this._stamp = null;
    this._stampQueue = [];
    // fh2-u-line-techniques: the card is once per run (this set) and never once learned
    // (persisted storage, unioned with anything learned this session).
    this._techCard = null;
    this._techCardsSeen = new Set();
    this._learnedTechniques = new Set([
      ...(this._learnedTechniques || []),
      ...readLearnedLineTechniques(),
    ]);
    this._boardOn = false;
    this._level = 'full';
    this._stageBannerBeat = '';
  },

  _syncStageBanner(beat) {
    const wantsBanner = beat === 'slam' || beat === 'card' || beat === 'bossDown' || beat === 'tally';
    const nextKey = wantsBanner ? beat : '';
    if (nextKey === this._stageBannerBeat) return;
    this._stageBannerBeat = nextKey;
    if (!wantsBanner) {
      this._releaseStageBanner();
      return;
    }
    const stage = typeof getStage === 'function' ? getStage() : null;
    if (!stage || typeof stage.show !== 'function') return;
    if (!this._stageMarker && typeof document !== 'undefined') {
      const marker = document.createElement('span');
      marker.className = 'sf-sj__stagemarker';
      marker.setAttribute('aria-hidden', 'true');
      this._stageMarker = marker;
    }
    if (!this._stageMarker) return;
    this._stageHandle = stage.show('banner', this._stageMarker, {
      id: 'swarm-banner',
      severity: beat === 'bossDown' ? 'danger' : 'warn',
      bare: true,
      takeSeat: true,
    });
  },

  _releaseStageBanner() {
    this._stageBannerBeat = '';
    if (this._stageHandle) {
      try { this._stageHandle.clear(); } catch { /* stage already torn down */ }
      this._stageHandle = null;
    }
  },

  update(dt, state) {
    if (typeof document === 'undefined') return;
    const st = state || this.state;
    if (!st) return;
    const run = st.run;
    const live = !!(run && run.kind === 'survival' && run.phase !== 'inactive'
      && isSwarmRuleset(run.ruleset));
    const firstClear = this._clear?.wave === 1;
    const level = arcadeEffectsLevel(st.settings);
    // The tally is the round result, so keep it readable with arcade effects off.
    this._level = this._clear && level === 'off' ? 'reduced' : level;
    const visible = live && st.mode === 'flight' && !(st.ui && st.ui.docked)
      && this._level !== 'off';
    if (!visible) {
      const simNow = Number.isFinite(st.simTime) ? st.simTime : 0;
      if (this._stamp && simNow >= this._stamp.until) {
        this._stamp = this._stampQueue.shift() || null;
        if (this._stamp) this._stamp.until = simNow + SWARM_MASTERY_STAMP_TTL_S;
      }
      if (this._techCard && simNow >= this._techCard.until) this._techCard = null;
      const flight = !!run && st.mode === 'flight' && !st.ui?.docked;
      const showImpact = flight && run.kind === 'adventure'
        && (this._impactPending.length > 0 || this._popups.length > 0);
      const showStamp = flight && this._level !== 'off' && !!this._stamp;
      const showTech = flight && this._level !== 'off' && !!this._techCard;
      if (!showImpact && !showStamp && !showTech) {
        this._clearImpactPopups();
        this._hide();
        return;
      }
      const dom = this._ensureDom();
      if (!dom) return;
      this._show(dom);
      seatChapter(dom, false);
      seatAdventureInstruction(dom, run.kind === 'adventure' && (showTech || showStamp));
      for (const item of [dom.hero, dom.calls, dom.shatter, dom.slam, dom.tally, dom.card, dom.boss, dom.bossDown]) {
        setHidden(item, true);
      }
      if (dom.root.dataset.level !== this._level) dom.root.dataset.level = this._level;
      if (showStamp) this._text(dom.stamp, this._stamp.text);
      setHidden(dom.stamp, !showStamp);
      if (showTech) this._text(dom.techCard, this._techCard.text);
      setHidden(dom.techCard, !showTech);
      swarmChainBridge.bannerActive = false;
      swarmChainBridge.subCallActive = false;
      swarmChainBridge.clearActive = false;
      const reduced = !!(st.settings?.video?.motionReduce || st.settings?.accessibility?.flashReduce);
      setHidden(dom.championPlate, true);
      this._paintImpactPopups(worldNowFor(st), reduced);
      return;
    }
    const dom = this._ensureDom();
    if (!dom) return;
    this._show(dom);
    seatAdventureInstruction(dom, false);
    if (swarmChainBridge.owner !== 'layer' && swarmChainBridge.owner !== 'juice') {
      swarmChainBridge.owner = 'juice';
    }
    const layerOwnsHud = swarmChainBridge.owner === 'layer';
    const reduced = this._level === 'reduced';
    if (dom.root.dataset.level !== this._level) dom.root.dataset.level = this._level;
    if (dom.root.dataset.layerOwned !== (layerOwnsHud ? '1' : '0')) {
      dom.root.dataset.layerOwned = layerOwnsHud ? '1' : '0';
    }

    const simNow = Number.isFinite(st.simTime) ? st.simTime : 0;
    const step = Math.max(0, Number(dt) || 0);

    // --- the announcer ------------------------------------------------------------
    const activeCall = this._calls[0];
    // Iron Maw's brief opening needs the aiming ring and its instruction to read immediately.
    // After the 120 s safety rule the jaw is open until death; that is not a moment to mute the
    // announcer for the rest of the fight.
    const mawMouth = readIronMawMouth(st, this._mawAperture);
    const giveOpeningRoom = activeCall && activeCall.kind !== 'bossdown'
      && mawMouth && mawMouth.stuckOpen !== true;
    while (this._calls.length && (giveOpeningRoom || simNow > this._calls[0].until)) {
      const dead = this._calls.shift();
      if (dead.node) dead.node.remove();
    }
    for (const call of this._calls) {
      if (call.node && call.node.textContent !== call.text) call.node.textContent = call.text;
    }

    // --- ONE single top-center lane coordinated through Stage/attention -----------
    // Priority: BOSS DOWN > round banner / FIGHT > boss intro card > clear tally >
    // announcer call > chain shatter > Tab scoreboard. Round banners and the boss bar
    // never stack on top of each other: a banner takes the Stage banner seat for <= ~2 s,
    // then yields cleanly to the round or boss machine-plate.
    // fh2-content-first-hour-zone-chapter-plates — a chapter plate is a title, not an
    // instruction: while a teaching card is on the glass it waits hidden (one
    // instruction at a time) instead of expiring unseen. Its 2.2 s starts when it
    // actually shows (the shownAt cap below); held past the stale-beat window it
    // lapses silently, like any beat that waited too long for the lane.
    let zonePlateHeld = !!(this._slam?.chapter && this._slam.shownAt == null && visibleTeachingCardId());
    if (zonePlateHeld) {
      if (Number.isFinite(this._slam.at) && simNow - this._slam.at > BEAT_STALE_S) {
        this._slam = null;
        zonePlateHeld = false;
      } else {
        this._slam.until = Math.max(this._slam.until, simNow + 0.5);
      }
    }
    if (this._slam && Number.isFinite(this._slam.until) && simNow >= this._slam.until) {
      this._slam = null;
    }
    const card = this._card;
    if (card && card.shownAt == null && simNow - card.at > BEAT_STALE_S) this._card = null;
    if (this._clear && this._clear.shownAt == null && simNow - this._clear.at > BEAT_STALE_S) this._clear = null;
    if (this._shatter && simNow >= this._shatter.until) this._shatter = null;

    let beat = '';
    if (this._clear && (firstClear || level === 'off')) beat = 'clear';
    else if (simNow < this._bossDownUntil) beat = 'bossDown';
    // A Circuit commander has only the call. Its kill also clears the round, and the
    // tally would outlast the name if it took the lane first.
    else if (this._calls[0]?.kind === 'bossdown') beat = 'call';
    else if (!zonePlateHeld && (this._slam || (simNow < this._fightUntil && this._fightWord))) beat = 'slam';
    else if (this._card && (this._card.shownAt == null || simNow < this._card.until)) beat = 'card';
    else if (this._clear) beat = 'clear';
    else if (this._calls.length > 0) beat = 'call';
    else if (this._shatter && simNow < this._shatter.until) beat = 'shatter';
    else if (this._boardOn) beat = 'board';
    this._beat = beat;
    this._syncStageBanner(beat);

    const bannerOwnsTop = beat === 'slam' || beat === 'card' || beat === 'bossDown'
      || beat === 'clear' || beat === 'board';
    const subCallActive = beat === 'call' || beat === 'shatter';

    // Publish live lane + boss state for swarmHudLayer (single-owner top-centre coordination).
    swarmChainBridge.bannerActive = bannerOwnsTop;
    swarmChainBridge.subCallActive = subCallActive;
    // The clear summary owns the one beat under the header; a level-up card waits for it
    // (DEMO-SWARM-UX-2: summary first, card second, never both at once).
    swarmChainBridge.clearActive = beat === 'clear';
    swarmChainBridge.bossHp = this._bossHp;
    swarmChainBridge.bossMove = this._bossMove;
    swarmChainBridge.bossInstruction = this._bossInstruction;
    swarmChainBridge.bossMoveUntil = this._bossMoveUntil;
    swarmChainBridge.bossDownUntil = this._bossDownUntil;
    if (dom.col.dataset.beat !== beat) dom.col.dataset.beat = beat;
    if (dom.col.dataset.subcall !== (subCallActive ? '1' : '0')) {
      dom.col.dataset.subcall = subCallActive ? '1' : '0';
    }

    setHidden(dom.calls, beat !== 'call');

    const slam = this._slam;
    seatChapter(dom, beat === 'slam' && !!slam?.chapter && layerOwnsHud);
    setHidden(dom.slam, beat !== 'slam');
    if (beat === 'slam') {
      const tone = slam?.threat ? 'threat' : 'normal';
      if (dom.slam.dataset.tone !== tone) dom.slam.dataset.tone = tone;
      if (slam) {
        if (slam.shownAt == null) {
          slam.shownAt = simNow;
          // Cap total visible display even if a higher beat delayed arrival.
          // A chapter plate instead starts its 2.2 s at the moment it actually
          // shows — its held deadline was only rolling forward while it waited.
          slam.until = slam.chapter
            ? simNow + SWARM_ZONE_PLATE_S
            : Math.min(slam.until, simNow + (slam.answer ? SLAM_ANSWER_S : SLAM_MAX_S));
        }
        this._text(dom.slamKicker, slam.kicker || '');
        setHidden(dom.slamKicker, !slam.kicker);
        // The chapter row (zone name + banked stars) takes the title node; an
        // ordinary round leaves it empty, exactly as before.
        const titleText = slam.chapter?.title || slam.title || '';
        this._text(dom.slamTitle, titleText);
        setHidden(dom.slamTitle, !titleText);
        if (dom.slamStars) {
          this._text(dom.slamStars, slam.chapter ? slam.chapter.stars : '');
          setHidden(dom.slamStars, !slam.chapter);
        }
        if (dom.slamChapter) setHidden(dom.slamChapter, !titleText);
        this._text(dom.slamSub, pickWords(slam.sub));
        setHidden(dom.slamSub, !slam.sub);
        this._paintAnswer(dom, slam.answer);
        const kiln = slam.kiln || '';
        this._text(dom.slamKiln.line, kiln ? `"${kiln}"` : '');
        setHidden(dom.slamKiln.root, !kiln);
      } else {
        this._text(dom.slamKicker, '');
        setHidden(dom.slamKicker, true);
        this._text(dom.slamTitle, this._fightWord || '');
        setHidden(dom.slamTitle, !this._fightWord);
        if (dom.slamStars) { this._text(dom.slamStars, ''); setHidden(dom.slamStars, true); }
        if (dom.slamChapter) setHidden(dom.slamChapter, !this._fightWord);
        setHidden(dom.slamSub, true);
        this._paintAnswer(dom, null);
        setHidden(dom.slamKiln.root, true);
      }
    }
    setHidden(dom.bossDown, beat !== 'bossDown');
    if (beat === 'bossDown') this._paintBossDownWord(dom);

    // --- the clear tally ------------------------------------------------------------
    if (beat === 'clear') {
      if (this._clear.shownAt == null) this._clear.shownAt = simNow;
      const age = simNow - this._clear.shownAt;
      const hold = Math.min(2.0, this._clear.rows.length * TALLY_ROW_STAGGER_S + TALLY_HOLD_S);
      if (age > hold) {
        this._clear = null;
        swarmChainBridge.clearActive = false;
        setHidden(dom.tally, true);
      } else {
        setHidden(dom.tally, false);
        this._text(dom.tallyTitle, `Round ${this._clear.wave} clear${this._clear.lastOne ? ' · LAST ONE' : ''}`);
        this._clear.rows.forEach((row, i) => {
          const node = dom.tallyRows[i];
          if (!node) return;
          const on = age >= i * TALLY_ROW_STAGGER_S;
          setHidden(node, !on);
          if (on) this._text(node, `${row.label}  ${row.value}`);
        });
        // A shorter clear than the last one must not leave its old tail rows on the glass:
        // that is how 'BEST CHAIN' printed twice under two different rounds.
        for (let i = this._clear.rows.length; i < dom.tallyRows.length; i++) {
          setHidden(dom.tallyRows[i], true);
        }
        const lineReady = !firstClear || age >= Math.max(1, this._clear.rows.length) * TALLY_ROW_STAGGER_S;
        const kiln = lineReady && this._clear.kiln;
        this._text(dom.tallyKiln.line, kiln ? `"${kiln}"` : '');
        setHidden(dom.tallyKiln.root, !kiln);
      }
    } else if (beat === 'board') {
      // S5: Tab holds the scoreboard — the live round's honest numbers on the tally card.
      setHidden(dom.tally, false);
      setHidden(dom.tallyKiln.root, true);
      this._text(dom.tallyTitle, `Round ${run.wave || 1}`);
      // The title already names the round; a repeated row was a second 'Round N', and a chain is
      // a count, not a multiplier (DEMO-SWARM-UX-2).
      const rows = [];
      const bestBoard = Math.max(this._chainBest, swarmChainBridge.best || 0);
      if (bestBoard > 0) rows.push(`Best chain  ${bestBoard}`);
      dom.tallyRows.forEach((node, i) => {
        setHidden(node, i >= rows.length);
        if (rows[i]) this._text(node, rows[i]);
      });
    } else {
      setHidden(dom.tally, true);
    }
    void step; void reduced;

    // --- the boss furniture (strictly one at a time with round banners) --------------
    if (beat === 'card') {
      const liveCard = this._card;
      if (liveCard.shownAt == null) { liveCard.shownAt = simNow; liveCard.until = simNow + CARD_TTL_S; }
      setHidden(dom.card, false);
      this._text(dom.cardTitle, liveCard.title);
      this._text(dom.cardLine, liveCard.line || '');
      setHidden(dom.cardLine, !liveCard.line);
      const kiln = liveCard.kiln || '';
      this._text(dom.cardKiln.line, kiln ? `"${kiln}"` : '');
      setHidden(dom.cardKiln.root, !kiln);
    } else {
      setHidden(dom.card, true);
      if (this._card && this._card.shownAt != null && simNow >= this._card.until) this._card = null;
    }
    // When swarmHudLayer is active it renders the ONE Boss Machine-Plate in the Round Plate seat;
    // standalone swarmJuiceHud keeps its own boss plate for headless/unit tests.
    const showBossBar = !layerOwnsHud && !!(this._bossHp && simNow >= this._bossDownUntil && !bannerOwnsTop);
    if (showBossBar) {
      setHidden(dom.boss, false);
      if (this._isBossClass !== true) {
        this._isBossClass = true;
        dom.col.classList?.add?.('is-boss');
      }
      const move = this._bossMove && (!this._bossMoveUntil || simNow < this._bossMoveUntil) ? this._bossMove : '';
      // fh2-feel-swarm-curve-17: the trick rides the boss name on the bar too, the
      // same words the hull plate wears. One scan serves both paints this frame.
      const champion = liveChampionNameplate(st);
      this._championNow = champion;
      const trick = champion && champion.isBoss ? champion.tricks.join(' + ') : '';
      const bossTitle = `${this._bossHp.name}${trick ? ` · ${trick}` : ''}${move ? ` · ${move}` : ''}`;
      this._text(dom.bossName, bossTitle);
      const instruction = move ? this._bossInstruction : '';
      this._text(dom.bossInstruction, instruction);
      setHidden(dom.bossInstruction, !instruction);
      const frac = Math.max(0, Math.min(1, this._bossHp.frac));
      setScaleX(dom.bossFill, frac);
      setScaleX(dom.bossBurn, frac);
      const pctText = `${Math.round(frac * 100)}%`;
      const countText = this._bossHp.total > 1
        ? `${this._bossHp.alive}/${this._bossHp.total} · ${pctText}` : pctText;
      this._text(dom.bossCount, countText);
    } else {
      setHidden(dom.boss, true);
      if (this._isBossClass !== false) {
        this._isBossClass = false;
        dom.col.classList?.remove?.('is-boss');
      }
    }

    // --- standalone style / chain meter (hidden when swarmHudLayer owns the chain) ---
    const chain = this._chain > 0 ? this._chain : (swarmChainBridge.chain || 0);
    const chainCause = this._chain > 0 ? this._chainCause : swarmChainBridge.cause;
    const chainStep = this._chain > 0 ? this._chainStep : swarmChainBridge.step;
    const chainAt = this._chain > 0 ? this._chainAt : swarmChainBridge.at;
    const overdriveRate = this._overdriveRate > 0 ? this._overdriveRate : (swarmChainBridge.overdriveRate || 0);
    const style = !layerOwnsHud && !bannerOwnsTop
      ? swarmChainReadout(chain, { cause: chainCause, step: chainStep, overdriveRate, arenaId: this.state && this.state.run ? this.state.run.arenaId : null })
      : null;
    setHidden(dom.hero, !style);
    if (style) {
      this._text(dom.heroFig, style.mult);
      this._text(dom.heroBest, `${style.chain} chain`);
      this._text(dom.heroMix, style.line);
      setHidden(dom.heroMix, !style.line);
      const tierStr = String(style.tier);
      if (this._heroTier !== tierStr) {
        this._heroTier = tierStr;
        dom.hero.dataset.tier = tierStr;
      }
      const odStr = style.overdrive ? '1' : '0';
      if (this._heroOverdrive !== odStr) {
        this._heroOverdrive = odStr;
        dom.hero.dataset.overdrive = odStr;
      }
      if (style.chain > this._lastHeroChain && this._lastHeroChain > 0) {
        this._heroBumpPhase = this._heroBumpPhase === 'a' ? 'b' : 'a';
        dom.hero.dataset.bump = this._heroBumpPhase;
      }
      this._lastHeroChain = style.chain;
      const remaining = chainWindowRemaining(chainAt, simNow);
      const deplete = Math.max(0, Math.min(1, remaining / SWARM_CHAIN_WINDOW_S));
      setScaleX(dom.heroDeplete, deplete);
      const urgency = remaining <= SWARM_CHAIN_WARN_S ? 'final' : '';
      if (this._heroUrgency !== urgency) {
        this._heroUrgency = urgency;
        if (urgency) dom.hero.dataset.urgency = urgency;
        else delete dom.hero.dataset.urgency;
      }
    } else if (chain === 0) {
      this._lastHeroChain = 0;
    }

    // --- the shatter ------------------------------------------------------------------
    if (beat === 'shatter' && this._shatter && simNow < this._shatter.until) {
      setHidden(dom.shatter, false);
      this._text(dom.shatter, this._shatter.text);
    } else {
      setHidden(dom.shatter, true);
    }

    // --- the mastery stamp (a once-ever first; top-centre with the other beats) ---
    if (this._stamp && simNow >= this._stamp.until) {
      this._stamp = this._stampQueue.shift() || null;
      if (this._stamp) this._stamp.until = simNow + SWARM_MASTERY_STAMP_TTL_S;
    }
    const showStamp = level !== 'off' && !!this._stamp;
    setHidden(dom.stamp, !showStamp);
    if (showStamp) this._text(dom.stamp, this._stamp.text);

    // --- the Line technique card (a near-miss's one line; rides beside the stamp) ---
    if (this._techCard && simNow >= this._techCard.until) this._techCard = null;
    const showTech = level !== 'off' && !!this._techCard;
    setHidden(dom.techCard, !showTech);
    if (showTech) this._text(dom.techCard, this._techCard.text);

    if (arcadeEffectsLevel(st.settings) === 'off') this._clearImpactPopups();
    else this._paintImpactPopups(worldNowFor(st), reduced);
    this._paintChampionPlate(st);
  },

  /**
   * fh2-feel-swarm-curve-17 — the champion's hull plate: the round's one affixed
   * hull wears its stencilled name + trick over the hull for as long as it lives.
   * Never fades, never animates, never queues behind a beat — a plain projected
   * label like the popups, hidden only when the champion is dead, off-screen, or
   * the juice layer itself is off/docked. Off-screen, the halo edge tag carries
   * the same short name instead (threatHalo.haloTagWord).
   */
  _paintChampionPlate(st) {
    const dom = this._dom;
    const plate = dom && dom.championPlate;
    if (!plate) return;
    const hide = () => setHidden(plate, true);
    const run = st && st.run;
    const live = !!(run && run.kind === 'survival' && run.phase !== 'inactive' && isSwarmRuleset(run.ruleset));
    if (!live || st.mode !== 'flight' || (st.ui && st.ui.docked)
      || arcadeEffectsLevel(st.settings) === 'off') { hide(); return; }
    const project = this.helpers?.worldToScreen;
    const champion = this._championNow || liveChampionNameplate(st);
    const entity = champion && champion.entity;
    this._championNow = null;
    if (!entity || !project || !entity.pos
      || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) { hide(); return; }
    _world.x = entity.pos.x; _world.y = 0; _world.z = entity.pos.z;
    const screen = project(_world, _screen);
    const onScreen = screen && screen.onScreen !== false
      && Number.isFinite(screen.x) && Number.isFinite(screen.y);
    if (!onScreen) { hide(); return; }
    if (this._championPlateText !== champion.label) {
      this._championPlateText = champion.label;
      plate.textContent = champion.label;
    }
    const x = Math.round(screen.x);
    const y = Math.round(screen.y) - 12;
    const transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    if (plate._sfChampionTransform !== transform) {
      plate._sfChampionTransform = transform;
      plate.style.transform = transform;
    }
    if (plate.style.opacity !== '1') plate.style.opacity = '1';
    setHidden(plate, false);
  },

  _paintImpactPopups(now, reduced) {
    for (let i = this._popups.length - 1; i >= 0; i--) {
      const popup = this._popups[i];
      if (now >= popup.atS + IMPACT_POPUP_LIFE_S) this._removeImpactPopup(popup);
    }
    let keep = 0;
    for (const pending of this._impactPending) {
      if (pending.atS > now + 1e-9) this._impactPending[keep++] = pending;
      else if (now < pending.atS + IMPACT_POPUP_LIFE_S) this._showImpactPopup(pending);
    }
    this._impactPending.length = keep;
    const project = this.helpers?.worldToScreen;
    if (!project || !this._popups.length) return;
    for (const p of this._popups) {
      _world.x = p.pos.x; _world.z = p.pos.z;
      const screen = project(_world, _screen);
      const onScreen = screen && screen.onScreen !== false && Number.isFinite(screen.x) && Number.isFinite(screen.y);
      setHidden(p.node, !onScreen);
      if (!onScreen) continue;
      p.entry.x = screen.x; p.entry.y = screen.y;
      const age = Math.max(0, now - p.atS) / IMPACT_POPUP_LIFE_S;
      p.lineY = Math.round(screen.y - (reduced ? 0 : 22 * age));
      const opacity = reduced ? 1 : Math.min(1, (1 - age) * 2.5);
      if (p.opacity !== opacity) {
        p.opacity = opacity;
        p.node.style.opacity = String(opacity);
      }
    }
    // The HUD already measured the round/chain, gauges, radar and other live controls.
    // Never force a second layout or mutate the shared snapshot from this paint pass.
    const blocks = this._impactBlocks;
    blocks.length = 0;
    const panels = this.registry?.get?.('ui')?.hud?.getFlightTextObstacles?.();
    if (panels) blocks.push(...panels);
    const warning = flightWarningByState.get(this.state)?.placement;
    if (warning) blocks.push({
      left: warning.x - warning.width / 2, right: warning.x + warning.width / 2,
      top: warning.y - warning.height / 2, bottom: warning.y + warning.height / 2,
    });
    const hull = subjectHullScreenRect(this.state.entities?.get?.(this.state.playerId), project);
    if (hull) blocks.push({ left: hull.x, right: hull.x + hull.w, top: hull.y, bottom: hull.y + hull.h });
    const view = this._dom?.root?.ownerDocument?.defaultView;
    const width = view?.innerWidth || Infinity;
    const height = view?.innerHeight || Infinity;
    let word = null;
    for (const p of this._popups) {
      if (p.node.hidden) continue;
      if (p.kind === 'score') this._placeImpact(p, blocks, width, height);
      else word = p;
    }
    if (word) this._placeImpact(word, blocks, width, height);
    blocks.length = 0;
  },

  _placeImpact(p, blocks, width, height) {
    const score = p.kind === 'score';
    const h = score ? SCORE_HEIGHT : WORD_HEIGHT;
    const half = Math.min(Math.ceil(p.halfWidth), width / 2 - IMPACT_GAP);
    const inset = half + IMPACT_GAP;
    const limit = height - h - IMPACT_GAP;
    const atX = Math.max(inset, Math.min(width - inset, Math.round(p.entry.x)));
    const atY = Math.max(IMPACT_GAP, Math.min(limit, p.lineY + (score ? -h : IMPACT_GAP)));
    let x = atX, y = atY, best = Infinity;
    // Prefer staying above/below the hit. At a deep corner panel a small sidestep
    // can keep the number much closer. Favour the previous seat on a close call.
    for (let i = -1; i < blocks.length * 2; i++) {
      const r = blocks[i >> 1];
      const cx = i < 0 ? atX : (i & 1) ? Math.ceil(r.right + inset) : Math.floor(r.left - inset);
      const dx = Math.abs(cx - atX);
      if (cx < inset || cx > width - inset || dx >= best) continue;
      for (let pass = 0; pass < 2; pass++) {
        const cy = impactTop(cx, atY, half, h, blocks, pass ? score : !score, limit);
        if (!Number.isFinite(cy)) continue;
        const drift = Number.isFinite(p.x) ? Math.min(24, (Math.abs(cx - p.x) + Math.abs(cy - p.y)) / 2) : 0;
        // A word belongs beneath its scores. Reverse it only if that saves a full row.
        const cost = dx + Math.abs(cy - atY) + drift + (!score && cy < atY ? h : 0);
        if (cost < best) { x = cx; y = cy; best = cost; }
        if (cy === atY) break;
      }
      if (x === atX && y === atY && best < Infinity) break;
    }
    p.left = x - half; p.right = x + half;
    p.top = y; p.bottom = y + h;
    blocks.push(p);
    if (p.x === x && p.y === y) return;
    p.x = x; p.y = y;
    p.node.style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
  },

  // --- bus receipts -------------------------------------------------------------------

  _onChain(p) {
    this._chain = p && Number.isFinite(p.chain) ? p.chain : 0;
    if (p && Number.isFinite(p.best) && p.best > this._chainBest) this._chainBest = p.best;
    this._chainCause = p && typeof p.cause === 'string' ? p.cause : null;
    this._chainStep = p && Number.isFinite(p.step) ? p.step : 0;
    this._chainAt = p && Number.isFinite(p.at) ? p.at : null;
    if (this._chain > 0) this._shatter = null;
  },

  _onChainBroken() {
    this._chain = 0;
    this._chainCause = null;
    this._chainStep = 0;
    this._chainAt = null;
    // The overdrive window is the chain's gift: the break spends it.
    this._overdriveRate = 0;
  },

  /** inf-overdrive-mark: the chain hero says OVERDRIVE · GUNS ×rate for the whole window. */
  _onHeroOverdrive(p) {
    this._overdriveRate = p && p.active ? Math.max(0, Number(p.rate) || 0) : 0;
  },

  _onChainTier(p) {
    if (!p || typeof p.name !== 'string') return;
    this._tierName = p.name;
    this._tierUntil = (this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0) + TIER_TTL_S;
  },

  _onShatter(p) {
    const ended = p && Number.isFinite(p.chain) ? p.chain : 0;
    if (ended <= 0) return;
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    // DEMO-SWARM-UX-2: plain words, not a scoring internal ("CHAIN 44 LOST").
    this._shatter = { text: `Chain ${ended} — broken`, until: now + SHATTER_TTL_S };
  },

  _queueImpactPopup(p, kind) {
    // The boss word's second line reads the final blow's cause: the last kill receipt
    // the word path saw, stamped on the sim clock. _onBossDown spends it within the
    // window or lets it lapse — a stale cause never names a later boss.
    if (p && typeof p.cause === 'string' && p.cause) {
      const atS = Number.isFinite(p.atS) ? p.atS
        : (this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0);
      this._lastKillCause = { cause: p.cause, atS };
    }
    if (!Number.isFinite(p?.atS) || !Number.isFinite(p.pos?.x) || !Number.isFinite(p.pos?.z)) return;
    let text = kind === 'score' ? swarmPopupText({ score: p.score, credits: p.wave == null ? p.credits : 0 }) : p.word;
    if (!text) return;
    if (kind !== 'score' && Number.isFinite(p.mult) && p.mult > 0) text += ` x${Math.round(p.mult * 10) / 10}`;
    this._impactPending.push({ atS: p.atS, pos: p.pos, text, kind, cause: p.cause || '' });
  },

  _showImpactPopup(popup) {
    if (popup.kind !== 'score') {
      const word = this._popups.find((p) => p.kind !== 'score');
      if (word) {
        if (popup.atS < word.atS || (word.kind === 'hero' && popup.kind !== 'hero')) return;
        this._removeImpactPopup(word);
      }
    }
    const priority = popup.kind === 'score' ? FT_PRIORITY.status : FT_PRIORITY.earned;
    const adm = floatLedger.admit({ text: popup.text, priority, mergeable: false });
    if (adm.action !== 'new') return;
    const node = this._popupPool.find((n) => !this._popups.some((p) => p.node === n));
    if (!node) { floatLedger.release(adm.entry); return; }
    node.textContent = popup.text;
    node.dataset.cause = popup.cause;
    node.dataset.kind = popup.kind;
    // Bound a glyph by its line height, avoiding a layout read for every kill.
    const halfWidth = popup.text.length * (popup.kind === 'score' ? SCORE_HEIGHT : WORD_HEIGHT) / 2;
    const record = { ...popup, node, entry: adm.entry, halfWidth, x: NaN, y: NaN, opacity: NaN };
    adm.entry.evict = () => this._removeImpactPopup(record);
    this._popups.push(record);
  },

  _removeImpactPopup(popup) {
    this._popups.splice(this._popups.indexOf(popup), 1);
    setHidden(popup.node, true);
    floatLedger.release(popup.entry);
  },

  _clearImpactPopups() {
    for (const p of this._popups || []) {
      setHidden(p.node, true);
      floatLedger.release(p.entry);
    }
    this._popups = [];
    this._impactPending = [];
  },

  /**
   * fh2-feel-verbs-mastery-marks — model only: the stamp lands top-centre for
   * SWARM_MASTERY_STAMP_TTL_S (0.9 s) and never queues behind the announcer; a newer
   * stamp replaces an older one still up; Adventure skill marks wait their turn. Painting happens in update(), in Swarm and
   * alone in Adventure flight.
   */
  _onMasteryStamp(p) {
    if (!p || typeof p.text !== 'string' || !p.text) return;
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    const stamp = {
      id: typeof p.id === 'string' ? p.id : '',
      text: p.text,
      until: now + SWARM_MASTERY_STAMP_TTL_S,
    };
    if (this._stamp && now < this._stamp.until
        && ['clean_tow', 'hopper_swing', 'tug_won'].includes(stamp.id)) this._stampQueue.push(stamp);
    else this._stamp = stamp;
    // fh2-u-line-techniques: a technique stamp is the learned moment — from here its card
    // never shows again (persisted across runs and sessions), and a card still up retires.
    if (typeof p.techniqueId === 'string' && p.techniqueId && /^[a-z][a-z0-9_]*$/.test(p.techniqueId)) {
      if (!this._learnedTechniques) this._learnedTechniques = readLearnedLineTechniques();
      if (!this._learnedTechniques.has(p.techniqueId)) {
        this._learnedTechniques.add(p.techniqueId);
        storeLearnedLineTechniques(this._learnedTechniques);
      }
      if (this._techCard && this._techCard.id === p.techniqueId) this._techCard = null;
    }
  },

  /**
   * fh2-u-line-techniques — model only: the near-miss card. At most once per run, and never
   * once the technique is learned (the stamp persisted it). Painting rides update() in Swarm
   * and beside the stamp alone in Adventure flight, exactly like the stamp itself.
   */
  _onLineTechniqueNear(p) {
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.text !== 'string' || !p.text) return;
    if (!this._techCardsSeen) this._techCardsSeen = new Set();
    if (!this._learnedTechniques) this._learnedTechniques = readLearnedLineTechniques();
    if (this._learnedTechniques.has(p.id) || this._techCardsSeen.has(p.id)) return;
    this._techCardsSeen.add(p.id);
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    this._techCard = { id: p.id, text: p.text, until: now + SWARM_TECHNIQUE_CARD_TTL_S };
  },

  // One announcer voice at a time (20_THE_FIRST_HOUR rule 2: danger > verb > objective > callout
  // > receipts). A lower-priority word arriving while a higher one is still up is dropped; an
  // equal or higher one replaces it; the same kind again updates in place (its text already
  // carries the count). The old two-line stack is gone.
  _onAnnounce(p) {
    if (!p || typeof p.text !== 'string' || !p.text || !this._dom) return;
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    const kind = p.kind || '';
    if (kind !== 'bossdown') {
      const mouth = readIronMawMouth(this.state, this._mawAperture);
      // The stuck-open safety rule is a permanent state, not a moment; let calls speak.
      if (mouth && mouth.stuckOpen !== true) return;
    }
    const displayText = swarmAnnounceDisplayText(p.text, kind);
    if (!displayText) return;
    const pri = CALL_PRIORITY[kind] ?? CALL_PRIORITY_DEFAULT;
    const cur = this._calls[0];
    // The stunt lane shares this voice: a first-beat word (LATCHED) holds the centre against a
    // lower kill word, and the reverse.
    if (!claimCalloutVoice(`sj:${kind}`, pri, CALL_TTL_S * 1000)) return;
    if (cur && cur.until > now) {
      if (cur.kind === kind) {
        cur.text = displayText;
        cur.until = now + CALL_TTL_S;
        return;
      }
      if (pri < cur.pri) return;
    }
    while (this._calls.length) {
      const dead = this._calls.shift();
      if (dead.node) dead.node.remove();
    }
    const node = makeNode(document, 'div', 'sf-sj__call', this._dom.calls);
    node.textContent = displayText;
    node.dataset.kind = kind;
    this._calls.push({ kind, pri, text: displayText, node, until: now + CALL_TTL_S });
  },

  _onSlam(p) {
    if (!p || !Number.isInteger(p.wave)) return;
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    const wave = Math.max(1, p.wave);
    const arenaId = this.state && this.state.run ? this.state.run.arenaId : null;
    // The Round Plate owns `ROUND N · <Name>`; the event line below carries only what the plate
    // cannot say. Kiln speaks at the first clear; later rounds can use her line on the slam.
    // A zone start additionally carries the chapter row (zone name + banked stars),
    // held for the chapter plate's own 2.2 s; `swarmJuice` puts that zone on the
    // payload only at rounds 1, 11 and 21 (zone-plate-data).
    const banner = { ...swarmSlamBanner({ ...p, wave, arenaId }) };
    // PLANT-REWARDS-1 — with KILN 7 at the Forge the host says nothing this round; the rest
    // of the slam (sub, answer, chapter) still speaks, exactly as before.
    if (kilnSilentFor(this.state, wave)) banner.kiln = null;
    this._slam = {
      wave: p.wave,
      ...banner,
      threat: !!(p.boss?.name || p.newcomer?.name),
      shownAt: null,
      at: now,
      until: now + (banner.chapter ? SWARM_ZONE_PLATE_S : banner.answer ? SLAM_ANSWER_S : SLAM_MAX_S),
    };
    this._fightWord = 'FIGHT';
    this._fightUntil = 0;
    // Retire a tally the player already saw. One still waiting behind BOSS DOWN gets its turn.
    if (this._clear?.shownAt != null) {
      this._clear = null;
      if (this._dom) this._dom.tally.hidden = true;
    }
  },

  _onFight(p) {
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    const wave = p && Number.isInteger(p.wave) ? p.wave : null;
    // `run:waveStarted` lands on the same beat as the round's intro. It must not wipe the plate:
    // round one used to show Madame Kiln's plate for a single frame, then a bare FIGHT. A plate
    // for THIS wave keeps its authored time; a stale plate from another wave is retired.
    if (this._slam && (wave == null || this._slam.wave === wave)) {
      this._fightUntil = 0;
      return;
    }
    this._fightUntil = now + SLAM_LINGER_S;
    this._slam = null;
  },

  _onClear(p) {
    if (!p || !Array.isArray(p.tally)) return;
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    if (p.wave === 1) {
      this._slam = null;
      this._fightUntil = 0;
      // Hold the hand even if the draft snapshot arrives before the tally is first painted.
      swarmChainBridge.clearActive = true;
    }
    this._clear = {
      wave: p.wave || 0,
      rows: p.tally,
      // The final kill's LAST ONE rides this tally line (one stencil), never a second call.
      lastOne: p.lastOne === true,
      at: now,
      shownAt: null,
      // SWARM-FIRST-RUN-1 — the host claps the round from under the tally. PLANT-REWARDS-1:
      // KILN 7 at the Forge keeps her quiet for the round; rows and title are untouched.
      kiln: kilnSilentFor(this.state, p.wave) ? null : kilnMomentLine('clear', { wave: p.wave || 0 }),
    };
  },

  // S5: Tab toggles the scoreboard — the live round's numbers pinned on the tally card.
  _onScoreboardToggle() {
    this._boardOn = !this._boardOn;
  },

  _onBossIntro(p) {
    if (!p || typeof p.name !== 'string' || !p.name) return;
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    // PLANT-REWARDS-1 — KILN 7 at the Forge mutes the host, never the boss's arrival: the card
    // keeps its title and line, and the phone clause falls back to the intro's own words.
    const silent = kilnSilentFor(this.state, p.wave);
    // Phone: no separate boss card. The intro line becomes one compact clause on the boss bar for
    // the card's duration (the bar already names the boss). The DOM probe is guarded — a
    // DOM-less lane (the sim worker, a headless Node runtime) must never read `document`.
    if (typeof document !== 'undefined'
        && document.documentElement?.getAttribute?.('data-sf-mobile-flight') === '1') {
      const kiln = silent ? null : kilnMomentLine('boss', { wave: Number.isInteger(p.wave) ? p.wave : 0 });
      const clause = kiln || String(p.line || '').split(/[.—–:]/)[0].trim();
      this._card = null;
      this._bossMove = clause.length > 34 ? `${clause.slice(0, 33).trim()}…` : clause;
      this._bossMoveUntil = now + CARD_TTL_S;
    } else {
      this._card = {
        title: p.name,
        line: p.line || '',
        at: now,
        shownAt: null,
        until: now + CARD_TTL_S,
        // SWARM-FIRST-RUN-1 — the boss's host line rides the boss card.
        kiln: silent ? null : kilnMomentLine('boss', { wave: Number.isInteger(p.wave) ? p.wave : 0 }),
      };
    }
    this._bossHp = { name: p.name, frac: 1, alive: 1, total: 1 };
    swarmChainBridge.bossHp = this._bossHp;
    this._bossDownUntil = 0;
  },

  _onBossHp(p) {
    if (!p) return;
    this._bossHp = {
      name: typeof p.name === 'string' && p.name ? p.name : (this._bossHp && this._bossHp.name) || 'CHAMPION',
      frac: Number.isFinite(p.frac) ? p.frac : 1,
      alive: Number.isInteger(p.alive) ? p.alive : 1,
      total: Number.isInteger(p.total) ? p.total : 1,
    };
    // Publish the fresh census to the layered HUD now: survivalHud updates before
    // swarmJuiceHud in the UI order and must not read last frame's bar.
    swarmChainBridge.bossHp = this._bossHp;
  },

  _paintBossDownWord(dom) {
    if (!dom || !this._bossDownWord) return;
    this._text(dom.bossDownTitle, this._bossDownWord.title);
    this._text(dom.bossDownCause, this._bossDownWord.cause);
    setHidden(dom.bossDownCause, !this._bossDownWord.cause);
  },

  /**
   * fh2-feel-verbs-boss-kill-moment — model only: the stencilled `<NAME> DOWN` word for
   * SWARM_BOSSDOWN_TTL_S, with the killing blow's cause line when the word path saw it
   * land with the fall. Painting happens in update() on the bossDown beat.
   */
  _onBossDown(p) {
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    const recorded = this._lastKillCause;
    const age = recorded ? now - recorded.atS : Infinity;
    const fresh = !!recorded && age >= -0.05 && age <= SWARM_BOSS_DOWN_CAUSE_WINDOW_S;
    const cause = (p && typeof p.cause === 'string' && p.cause) || (fresh ? recorded.cause : '');
    this._bossDownWord = swarmBossDownWord(p && p.name, cause);
    this._lastKillCause = null;
    this._bossDownUntil = now + BOSSDOWN_TTL_S;
    if (this._dom) this._paintBossDownWord(this._dom);
    this._bossHp = null;
    swarmChainBridge.bossHp = null;
  },

  // --- DOM ----------------------------------------------------------------------------

  _hide() {
    seatChapter(this._dom, false);
    seatAdventureInstruction(this._dom, false);
    if (this._dom && this._dom.root) this._dom.root.hidden = true;
    this._releaseStageBanner();
    swarmChainBridge.bannerActive = false;
    swarmChainBridge.subCallActive = false;
    swarmChainBridge.clearActive = this._clear?.wave === 1;
  },

  _show(dom) {
    if (dom.root.hidden) dom.root.hidden = false;
  },

  _text(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  },

  /** The answering verb under the question: key glyph(s) from the live bindings, then the verb's word. */
  _paintAnswer(dom, answer) {
    const node = dom.slamAnswer;
    if (!node) return;
    // Telekinesis keeps its word only: the left teaching card owns the RMB gesture and its key.
    const keys = answer && answer.verb !== 'telekinesis' ? swarmAnswerKeys(this.state, answer.verb).filter(Boolean) : [];
    const sig = answer ? `${answer.verb}|${keys.join('|')}` : '';
    if (node._sig === sig) return;
    node._sig = sig;
    while (node.firstChild) node.removeChild(node.firstChild);
    node.hidden = !answer;
    if (!answer) return;
    keys.forEach((k, i) => {
      if (i > 0) makeNode(document, 'span', '', node, 'or');
      makeNode(document, 'span', 'sf-sj__slamkey', node, k);
    });
    makeNode(document, 'span', '', node, answer.word);
  },

  _injectCss() {
    const doc = document;
    try { injectOrrery(doc); } catch (_) { /* shim documents stay safe */ }
    ensureStyle(doc, STYLE_ID, CSS);
  },

  _ensureDom() {
    if (this._dom && this._dom.root && this._dom.root.isConnected !== false) return this._dom;
    const doc = document;
    const host = doc.getElementById('hud') || doc.getElementById('ui-root') || doc.body;
    if (!host) return null;
    this._injectCss();

    const root = makeNode(doc, 'div', 'sf-sj');
    root.setAttribute('aria-hidden', 'true');
    root.hidden = true;

    // ONE centre column: every top-centre piece is a flow child of it, so nothing is positioned
    // by a private vh offset and two pieces can never draw on top of each other.
    const col = makeNode(doc, 'div', 'sf-sj__col', root);

    // The chain is the hero — top of the column, biggest figure in the arena.
    const hero = makeNode(doc, 'div', 'sf-sj__hero', col);
    const heroTier = makeNode(doc, 'div', 'sf-sj__herotier', hero);
    const heroRow = makeNode(doc, 'div', 'sf-sj__herorow', hero);
    const heroFig = makeNode(doc, 'span', 'sf-sj__herofig', heroRow);
    const heroMix = makeNode(doc, 'span', 'sf-sj__heromix', heroRow);
    const heroBest = makeNode(doc, 'span', 'sf-sj__herobest', heroRow);
    const heroTrack = makeNode(doc, 'div', 'sf-sj__herotrack', hero);
    const heroDeplete = makeNode(doc, 'div', 'sf-sj__herodeplete', heroTrack);
    hero.hidden = true;

    // The announcer, just under the hero.
    const calls = makeNode(doc, 'div', 'sf-sj__calls', col);
    calls.hidden = true;
    const shatter = makeNode(doc, 'div', 'sf-sj__shatter', col);
    shatter.hidden = true;
    // fh2-feel-verbs-mastery-marks — the once-ever first, stamped top-centre in stencil.
    const stamp = makeNode(doc, 'div', 'sf-sj__stamp', col);
    stamp.hidden = true;
    // fh2-u-line-techniques — the near-miss's one line, under the stamp.
    const techCard = makeNode(doc, 'div', 'sf-sj__techcard', col);
    techCard.hidden = true;

    // The round slam.
    const slam = makeNode(doc, 'div', 'sf-sj__slam', col);
    const slamKicker = makeNode(doc, 'div', 'sf-sj__slamkicker', slam);
    slamKicker.hidden = true;
    // The chapter row: the zone's stencil name with its banked stars beside it.
    // Hidden on every ordinary round (the persistent Round Plate owns the name there).
    const slamChapter = makeNode(doc, 'div', 'sf-sj__slamchapter', slam);
    const slamTitle = makeNode(doc, 'span', 'sf-sj__slamtitle', slamChapter);
    const slamStars = makeNode(doc, 'span', 'sf-sj__slamstars', slamChapter);
    slamStars.hidden = true;
    const slamSub = makeNode(doc, 'div', 'sf-sj__slamsub', slam);
    // The answering verb: key glyph(s) and the verb's word, one line under the question.
    const slamAnswer = makeNode(doc, 'div', 'sf-sj__slamanswer', slam);
    slamAnswer.hidden = true;
    // SWARM-FIRST-RUN-1 — Madame Kiln's host plate: her name, her one line, one beat. It
    // rides whichever card carries the moment (round start, round clear, the boss) — a
    // typographic plate, never a portrait, and it never blocks play or covers the fight.
    const makeKiln = (parent) => {
      const root = makeNode(doc, 'div', 'sf-sj__kiln', parent);
      const name = makeNode(doc, 'span', 'sf-sj__kilnname', root, 'MADAME KILN');
      const line = makeNode(doc, 'span', 'sf-sj__kilnline', root, '');
      root.hidden = true;
      return { root, line };
    };
    const slamKiln = makeKiln(slam);
    slam.hidden = true;

    // The clear tally.
    const tally = makeNode(doc, 'div', 'sf-sj__tally', col);
    const tallyTitle = makeNode(doc, 'div', 'sf-sj__tallytitle', tally);
    const tallyRows = [];
    for (let i = 0; i < 4; i++) {
      const row = makeNode(doc, 'div', 'sf-sj__tallyrow', tally);
      row.hidden = true;
      tallyRows.push(row);
    }
    const tallyKiln = makeKiln(tally);
    tally.hidden = true;

    // The boss furniture (lit Foundry machine-plate with heavy segmented bar).
    const card = makeNode(doc, 'div', 'sf-sj__card', col);
    const cardTitle = makeNode(doc, 'div', 'sf-sj__cardtitle', card);
    const cardLine = makeNode(doc, 'div', 'sf-sj__cardline', card);
    const cardKiln = makeKiln(card);
    card.hidden = true;
    const boss = makeNode(doc, 'div', 'sf-sj__boss', col);
    const bossHead = makeNode(doc, 'div', 'sf-sj__bosshead', boss);
    const bossName = makeNode(doc, 'div', 'sf-sj__bossname', bossHead);
    const bossCount = makeNode(doc, 'div', 'sf-sj__bosscount', bossHead);
    const bossTrack = makeNode(doc, 'div', 'sf-sj__bosstrack', boss);
    const bossBurn = makeNode(doc, 'div', 'sf-sj__bossburn', bossTrack);
    const bossFill = makeNode(doc, 'div', 'sf-sj__bossfill', bossTrack);
    makeNode(doc, 'div', 'sf-sj__bosssegs', bossTrack);
    const bossInstruction = makeNode(doc, 'div', 'sf-sj__bossinstruction', boss);
    bossInstruction.hidden = true;
    boss.hidden = true;
    const bossDown = makeNode(doc, 'div', 'sf-sj__bossdown', col);
    const bossDownTitle = makeNode(doc, 'div', 'sf-sj__bossdowntitle', bossDown);
    const bossDownCause = makeNode(doc, 'div', 'sf-sj__bossdowncause', bossDown);
    bossDownCause.hidden = true;
    bossDown.hidden = true;

    // The pooled kill popups — absolutely positioned, re-projected each frame.
    const popLayer = makeNode(doc, 'div', 'sf-sj__pops', root);
    // fh2-feel-swarm-curve-17 — the champion's hull plate: one persistent
    // stencilled name+trick over the round's one affixed hull, re-projected
    // each frame like the popups but never fading while the champion lives.
    const championPlate = makeNode(doc, 'div', 'sf-sj__champion', popLayer);
    championPlate.hidden = true;
    if (championPlate.style) championPlate.style.cssText = championNameplateCss();
    this._popupPool = [];
    for (let i = 0; i < POPUP_POOL; i++) {
      const pop = makeNode(doc, 'div', 'sf-sj__pop', popLayer);
      pop.hidden = true;
      this._popupPool.push(pop);
    }

    host.appendChild(root);
    this._dom = {
      root, hero, heroTier, heroFig, heroMix, heroBest, heroDeplete,
      roundPlates: doc.getElementsByClassName?.('sf-swhud__round'),
      wideChapter: doc.defaultView?.matchMedia?.('(min-width: 1100px) and (min-height: 580px) and (pointer: fine)'),
      calls, shatter, stamp, techCard, slam, slamKicker, slamChapter, slamTitle, slamStars, slamSub, slamAnswer, slamKiln,
      tally, tallyTitle, tallyRows, tallyKiln,
      col, card, cardTitle, cardLine, cardKiln, boss, bossName, bossBurn, bossFill, bossCount, bossInstruction, bossDown, bossDownTitle, bossDownCause,
      championPlate,
    };
    return this._dom;
  },
};

const _world = { x: 0, y: 0, z: 0 };
const _screen = { x: 0, y: 0, onScreen: false };

// The louder Swarm register: same ink and faces as the instrument grammar, bigger and
// brighter, with motion that collapses to still type under Reduced (or the global
// reduce-motion flag). No backdrop-filter, no second palette — tier colours ride the
// role tokens, and words are never the only channel for a beat (each carries its text).
const CSS = `
.sf-sj { position:fixed; inset:0; z-index:14; pointer-events:none; overflow:hidden;
  font-family:var(--dp-face-etch, var(--sf-subhead-face)); font-synthesis:none; font-variant-numeric:tabular-nums; }
.sf-sj[hidden] { display:none; }
/* Desktop Swarm owns the upper centre for chain and announcer. The existing alert floor
   and receipt lane remain live in the upper right, clear of that arcade register. The
   mobile HUD has its own measured placement and must keep control of its lanes. */
@media (min-width: 1100px) and (min-height: 580px) {
  html:not([data-sf-mobile-flight="1"]) body.sf-swarm-flight #alerts {
    position:fixed !important; left:auto !important; right:18px !important; top:102px !important;
    bottom:auto !important; width:300px !important; transform:none !important; align-items:flex-end;
  }
  html:not([data-sf-mobile-flight="1"]) body.sf-swarm-flight #alerts .sf-alert {
    max-width:100%; white-space:normal; text-align:left;
  }
  html:not([data-sf-mobile-flight="1"]) body.sf-swarm-flight #toasts {
    position:fixed !important; left:auto !important; right:18px !important;
    /* Measured by the HUD from the live alert stack (hud:receiptGeometryChanged). */
    top:var(--sf-swarm-receipt-top, 164px) !important; bottom:auto !important;
    width:300px !important; transform:none !important;
  }
}
/* — ONE high, compact top-centre headline slot (DEMO-SWARM-HUD-2 Item 2) — */
body.sf-swarm-hud .sf-sj { z-index:16; }
.sf-sj__col { position:absolute; top:calc(28px + var(--sf-safe-inset-top, 0px)); left:50%; transform:translateX(-50%);
  width:max-content; max-width:min(520px, 78vw); display:flex; flex-direction:column; align-items:center; gap:4px; }
#alerts > .sf-sj__col { position:static; transform:none; order:-2; max-width:min(100%, 48vw); pointer-events:none; }
#alerts > .sf-sj__col .sf-sj__techcard { order:-1; max-width:100%; box-sizing:border-box; white-space:normal; text-wrap:balance; }
/* When swarmHudLayer owns the Round/Boss Plate and only a transient call/shatter is firing,
   seat it cleanly directly beneath the plate regardless of update order. */
body.sf-swarm-hud .sf-sj__col[data-beat="call"],
body.sf-swarm-hud .sf-sj__col[data-beat="shatter"],
.sf-sj[data-layer-owned="1"] .sf-sj__col[data-subcall="1"] { top:max(calc(114px + var(--sf-safe-inset-top, 0px)), calc(var(--sf-swhud-centre-foot, 0px) + 8px)); }
/* DEMO-SWARM-UX-2: the round header never leaves its seat, so every event word (round banner,
   FIGHT, clear tally, BOSS DOWN, boss card, calls) is one row BELOW it instead of replacing it.
   CX-138 Fault 1: the centre lane's live foot (published by swarmHudLayer when the chain chip
   shows, hides or resizes) seats that row below the chip too, so a clear tally or boss card never
   lands on "×2 · Scrap · 18". */
body.sf-swarm-hud .sf-sj__col { top:max(calc(114px + var(--sf-safe-inset-top, 0px)), calc(var(--sf-swhud-centre-foot, 0px) + 8px)); }
@media (max-width: 760px) {
  body.sf-swarm-hud .sf-sj__col { top:max(calc(118px + var(--sf-safe-inset-top, 0px)), calc(var(--sf-swhud-centre-foot, 0px) + 8px)); }
  body.sf-swarm-hud .sf-sj__col[data-beat="call"],
  body.sf-swarm-hud .sf-sj__col[data-beat="shatter"] { top:max(calc(118px + var(--sf-safe-inset-top, 0px)), calc(var(--sf-swhud-centre-foot, 0px) + 8px)); }
}
.sf-sj__hero { display:flex; flex-direction:column; align-items:center; gap:3px; padding:2px 16px 3px;
  background:linear-gradient(90deg, transparent, rgb(8 10 14 / .74) 16%, rgb(8 10 14 / .74) 84%, transparent); }
.sf-sj__hero[hidden] { display:none; }
body.sf-swarm-hud .sf-sj__hero,
body.sf-swarm-hud .sf-sj__boss,
.sf-sj[data-layer-owned="1"] .sf-sj__hero,
.sf-sj[data-layer-owned="1"] .sf-sj__boss { display:none; }
.sf-sj__col.is-boss .sf-sj__boss { order:0; }
.sf-sj__col.is-boss .sf-sj__calls, .sf-sj__col.is-boss .sf-sj__slam { margin-top:4px; }
.sf-sj__herotier { font-weight:700; font-size:12px; letter-spacing:.24em; text-transform:uppercase;
  color:var(--dp-ink-mute, var(--sf-calm)); }
.sf-sj__herorow { display:flex; align-items:baseline; gap:10px; }
.sf-sj__herofig { font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif); font-weight:800; font-size:24px; line-height:1; font-variant-numeric:tabular-nums;
  color:var(--dp-lamp, #f2b950); }
.sf-sj__heromix { font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-weight:600; font-size:13px; letter-spacing:.02em; color:var(--dp-ink, #e8e2d4); }
.sf-sj__herobest { font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-weight:500; font-size:12px; font-variant-numeric:tabular-nums; color:var(--dp-ink-dim, #b7b4a6); }
.sf-sj__herotrack { width:112px; height:3px; background:var(--dp-rule-hi, rgb(232 226 212 / .20)); overflow:hidden; }
.sf-sj__herodeplete { width:100%; height:100%; transform-origin:left center; background:var(--dp-lamp, #f2b950); }
/* — the announcer — */
.sf-sj__calls { order:2; display:flex; flex-direction:column; align-items:center; gap:2px; }
.sf-sj__calls[hidden] { display:none; }
.sf-sj__call { padding:4px 16px; font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:18px; line-height:1.15; letter-spacing:.12em; text-transform:uppercase;
  color:var(--visor-copy, var(--dp-ink, var(--sf-paper)));
  border:1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15))); border-radius:5px;
  background:var(--visor-flight-glass, var(--dp-fin-sheen), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(12 21 30 / .88), rgb(7 13 20 / .92))));
  box-shadow:var(--dp-fin-plate);
  text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)), 0 1px 4px rgb(3 8 12 / .92);
  animation:sf-sj-pop .22s var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) both; }
.sf-sj__call[data-kind="pileup"], .sf-sj__call[data-kind="collateral"] { color:var(--dp-lamp, #f2b950); }
.sf-sj__call[data-kind="revenge"], .sf-sj__call[data-kind="closecall"] { color:var(--dp-danger-hot, #ff8a70); }
.sf-sj__call[data-kind="lastone"], .sf-sj__call[data-kind="bossdown"] { color:var(--dp-lamp-hot, #ffd98c); }
.sf-sj__call[data-kind="chainstar"] { color:var(--dp-lamp-hot, #ffd98c); }
.sf-sj__shatter { order:2; padding:4px 14px;
  font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight:750; font-size:15px; letter-spacing:.14em; text-transform:uppercase;
  color:var(--dp-danger-hot, #ff6c54);
  border:1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15))); border-radius:5px;
  background:var(--visor-flight-glass, var(--dp-fin-sheen), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(12 21 30 / .88), rgb(7 13 20 / .92))));
  box-shadow:var(--dp-fin-plate);
  text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
  animation:sf-sj-drop .42s ease-out both; }
.sf-sj__shatter[hidden] { display:none; }
/* — the mastery stamp: a once-ever first, slapped on slightly crooked in the stencil face — */
.sf-sj__stamp { order:2; padding:5px 18px 6px; text-align:center;
  font-family:var(--dp-face-stencil, "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:21px; line-height:1.1; letter-spacing:.18em; text-transform:uppercase;
  color:var(--dp-lamp-hot, #ffd98c);
  border:2px solid var(--dp-lamp, #f2b950); border-radius:4px;
  background:rgb(8 10 14 / .72);
  text-shadow:0 1px 0 rgb(0 0 0 / .6);
  transform:rotate(-2deg);
  animation:sf-sj-stampin .18s ease-out both; }
.sf-sj__stamp[hidden] { display:none; }
/* — the Line technique card: one quiet line under the stamp (name · how) — */
.sf-sj__techcard { order:2; padding:4px 14px; text-align:center;
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight:600; font-size:13px; line-height:1.25; letter-spacing:.05em; white-space:nowrap;
  color:var(--dp-ink, var(--sf-paper));
  border:1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15))); border-radius:5px;
  background:var(--visor-flight-glass, var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(12 21 30 / .88), rgb(7 13 20 / .92))));
  box-shadow:var(--dp-fin-plate);
  text-shadow:0 1px 0 rgb(0 0 0 / .6), 0 1px 4px rgb(3 8 12 / .92);
  animation:sf-sj-pop .22s var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) both; }
.sf-sj__techcard[hidden] { display:none; }
@keyframes sf-sj-stampin { from { opacity:0; transform:rotate(-6deg) scale(1.6); }
  to { opacity:1; transform:rotate(-2deg) scale(1); } }
/* — the round banner (name + one line, clears <= ~2 s) — */
.sf-sj__slam { order:2; max-width:94vw; padding:7px 22px 8px; display:flex; flex-direction:column;
  align-items:center; gap:2px;
  border:1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15))); border-radius:6px;
  background:var(--visor-flight-glass, var(--dp-fin-sheen), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(14 19 26 / .92), rgb(8 12 18 / .94))));
  box-shadow:var(--dp-fin-plate);
  animation:sf-sj-slam .22s var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) both; }
.sf-sj__slam[hidden] { display:none; }
.sf-sj__slamkicker { font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight:600; font-size:12px; letter-spacing:.12em; text-transform:uppercase;
  font-variant-caps:small-caps; color:var(--dp-lamp, #f2b950); }
.sf-sj__slamkicker[hidden] { display:none; }
/* The chapter row: zone name in the title's stencil face beside its banked stars.
   The title node also carries the bare FIGHT fallback word, cut the same way. */
.sf-sj__slamchapter { display:inline-flex; align-items:baseline; justify-content:center; gap:12px; max-width:100%; }
.sf-sj__slamchapter[hidden] { display:none; }
.sf-sj__slamtitle { font-family:var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:28px; line-height:1.05; letter-spacing:.06em; text-transform:uppercase;
  color:var(--dp-ink, var(--sf-paper));
  /* 2px spray edge in the plate colour at 35%, under the ink drop */
  text-shadow:0 2px 2px rgb(8 12 18 / .35), 0 1px 6px rgb(3 8 12 / .92); }
.sf-sj__slamtitle[hidden] { display:none; }
.sf-sj__slamstars { font-family:var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:19px; line-height:1; letter-spacing:.22em; white-space:nowrap;
  color:var(--dp-lamp-hot, #ffd98c); text-shadow:0 1px 0 rgb(0 0 0 / .6); }
.sf-sj__slamstars[hidden] { display:none; }
.sf-sj__slamsub { font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight:550; font-size:13px; letter-spacing:.01em;
  color:var(--visor-copy, var(--dp-ink, var(--sf-paper))); text-align:center; }
.sf-sj__slamanswer { display:inline-flex; align-items:center; gap:6px; margin-top:3px;
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-weight:600; font-size:13px; color:var(--dp-ink-dim, #c9c6b8); }
.sf-sj__slamanswer[hidden] { display:none; }
.sf-sj__slamkey { display:inline-flex; align-items:center; justify-content:center; min-width:24px; height:22px; padding:0 7px; box-sizing:border-box;
  border-radius:5px; font-weight:700; font-size:12px; color:#f4f5f7; background:var(--dp-fin-key-face, rgb(255 255 255 / .08)); box-shadow:var(--dp-fin-key, inset 0 0 0 1px rgb(255 255 255 / .18)); }
.sf-sj__slam[data-tone="threat"] { border-top:2px solid var(--dp-lamp, #f2b950); }
.sf-sj__slam[data-tone="threat"] .sf-sj__slamsub { color:var(--dp-lamp-hot, #ffd98c); }
.sf-sj__slamsub[hidden] { display:none; }
/* Zone starts share one row with the count. The middle cell can wrap for
   large text. The question and the actual binding remain separate nodes. */
.sf-swhud__round > .sf-sj__slam {
  order:0; min-width:0; max-width:min(475px, 42vw); gap:3px 14px;
  display:grid; grid-template-columns:auto auto; justify-content:center;
  padding:0 0 0 16px; border:0; border-left:1px solid rgb(242 185 80 / .48);
  border-radius:0; background:none; box-shadow:none; animation:none;
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  color:var(--dp-ink, #f5f3ef); text-align:center;
}
.sf-swhud__round > .sf-sj__slam .sf-sj__slamchapter { gap:9px; justify-self:end; }
.sf-swhud__round > .sf-sj__slam .sf-sj__slamtitle { font-size:17px; letter-spacing:.09em; }
.sf-swhud__round > .sf-sj__slam .sf-sj__slamstars { font-size:15px; }
.sf-swhud__round > .sf-sj__slam .sf-sj__slamanswer { margin-top:0; grid-area:1 / 2; justify-self:start; }
.sf-swhud__round > .sf-sj__slam .sf-sj__slamsub,
.sf-swhud__round > .sf-sj__slam .sf-sj__kiln { grid-column:1 / -1; text-wrap:balance; }
.sf-swhud__round > .sf-sj__slam:has(.sf-sj__slamanswer[hidden]) .sf-sj__slamchapter {
  grid-column:1 / -1; justify-self:center;
}
.sf-swhud__round > .sf-sj__slam[hidden] { display:none; }
/* — Madame Kiln's host plate: her name, her one line, one beat. Typographic, in the Pit's
   display face; no portrait, no chrome. Rides whichever card carries the moment. — */
.sf-sj__kiln { display:flex; align-items:baseline; justify-content:center; gap:8px; flex-wrap:wrap;
  text-align:center; max-width:94vw; padding:4px 12px; margin-top:2px; border-radius:4px;
  background:rgb(var(--visor-smoke, 5 11 17) / .32); box-shadow:var(--dp-fin-well);
  border-left:2px solid var(--dp-lamp, #f2b950); border-right:2px solid var(--dp-lamp, #f2b950); }
.sf-sj__kiln[hidden] { display:none; }
.sf-sj__kilnname { font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight:700; font-size:12px; letter-spacing:.08em; text-transform:uppercase;
  color:var(--dp-lamp, #f2b950); }
.sf-sj__kilnline { font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight:600; font-size:14px; font-style:normal; letter-spacing:0;
  color:var(--dp-ink, var(--sf-paper)); text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)); }
/* — the clear tally — */
.sf-sj__tally { order:2; padding:7px 18px; display:flex; flex-direction:column;
  align-items:center; gap:3px;
  border:1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  border-top:2px solid color-mix(in srgb, var(--dp-lamp, #f2b950) 75%, transparent); border-radius:6px;
  background:var(--visor-flight-glass, var(--dp-fin-sheen), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(14 19 26 / .92), rgb(8 12 18 / .94))));
  box-shadow:var(--dp-fin-plate); }
.sf-sj__tally[hidden] { display:none; }
.sf-sj__tallytitle { font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:20px; letter-spacing:.04em;
  color:var(--dp-lamp-hot, #ffd98c); text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)); }
.sf-sj__col[data-beat="clear"] .sf-sj__tallytitle {
  font-family:var(--dp-face-stencil, "Archivo", system-ui, sans-serif); letter-spacing:.12em; text-transform:uppercase; }
.sf-sj__tallyrow { font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight:600; font-size:13px; letter-spacing:.04em;
  font-variant-numeric:tabular-nums; color:var(--dp-ink, var(--sf-paper));
  animation:sf-sj-rise .24s var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) both; }
.sf-sj__tallyrow[hidden] { display:none; }
/* The boss's red edge and armor mark danger on the shared flight glass. */
.sf-sj__card, .sf-sj__boss {
  background:var(--visor-glass, linear-gradient(145deg, rgb(23 51 73 / .94), rgb(13 32 50 / .94)));
  border:1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  border-top:2px solid var(--dp-danger, #ff5038);
  border-radius:6px;
  box-shadow:var(--dp-fin-plate);
}
.sf-sj__card { order:2; display:flex; flex-direction:column; align-items:center; gap:3px; padding:8px 22px;
  text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6));
  animation:sf-sj-slam .22s var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) both; }
.sf-sj__card[hidden] { display:none; }
.sf-sj__cardtitle { font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:20px; letter-spacing:-.01em; color:var(--visor-copy, var(--dp-ink, var(--sf-paper))); }
.sf-sj__cardline { font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight:500; font-size:13px; color:var(--visor-flight-muted, var(--dp-ink-dim, #b7b4a6)); }
.sf-sj__boss { order:0; width:min(420px, 56vw); padding:7px 14px 9px;
  display:flex; flex-direction:column; gap:5px; }
.sf-sj__boss[hidden] { display:none; }
.sf-sj__bosshead { display:flex; align-items:baseline; justify-content:space-between; gap:10px; width:100%; }
.sf-sj__bossname { font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:16px; color:var(--dp-ink, #e8e2d4); }
.sf-sj__bosstrack { position:relative; width:100%; height:12px; padding:1px; border-radius:2px;
  background:var(--dp-fin-well-bg, rgb(255 255 255 / .08)); border:1px solid rgb(232 226 212 / .18);
  box-shadow:var(--dp-fin-well, inset 0 1px 2px rgb(0 0 0 / .5), 0 1px 0 rgb(255 255 255 / .07)); overflow:hidden; }
.sf-sj__bossburn, .sf-sj__bossfill { position:absolute; inset:1px; transform-origin:left center; }
.sf-sj__bossburn { background:#ffd98c; opacity:.55; transition:transform .40s var(--dp-ease-out, ease-out); }
.sf-sj__bossfill { background:var(--dp-fin-lit), linear-gradient(180deg, #ff7a58 0%, var(--dp-danger, #ff5038) 38%, #a61e16 100%);
  transition:transform 180ms var(--dp-ease-out, ease-out); }
.sf-sj__bosssegs { position:absolute; inset:0;
  background:
    repeating-linear-gradient(90deg, transparent 0, transparent calc(10% - 2px), rgb(8 9 12 / .94) calc(10% - 2px), rgb(8 9 12 / .94) 10%),
    repeating-linear-gradient(90deg, transparent 0, transparent calc(25% - 3px), rgb(8 9 12 / .98) calc(25% - 3px), rgb(8 9 12 / .98) 25%); }
.sf-sj__bosscount { font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:16px; font-variant-numeric:tabular-nums; color:var(--dp-ink, #e8e2d4); }
.sf-sj__bossinstruction { width:100%; font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight:600; font-size:13px; line-height:1.3; text-align:center; color:var(--dp-lamp-hot, #ffd98c);
  text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)); }
.sf-sj__bossinstruction[hidden] { display:none; }
.sf-sj__bossdown { order:2; max-width:94vw; padding:10px 26px 12px; text-align:center;
  display:flex; flex-direction:column; align-items:center; gap:4px;
  border:1px solid var(--visor-flight-glass-rim, var(--dp-fin-border, rgb(214 232 240 / .15)));
  border-top:2px solid var(--dp-lamp, #f2b950); border-radius:6px;
  background:var(--visor-flight-glass, var(--dp-fin-sheen), var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(14 19 26 / .92), rgb(8 12 18 / .94))));
  box-shadow:var(--dp-fin-plate);
  animation:sf-sj-slam .24s var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) both; }
.sf-sj__bossdown[hidden] { display:none; }
/* The boss word: stencil face, twice the 26px kill-pop word, so it out-shouts every
   heavy kill word under it. Long boss names wrap centred inside the one column. */
.sf-sj__bossdowntitle { font-family:var(--dp-face-stencil, "Archivo", system-ui, sans-serif);
  font-weight:800; font-size:clamp(28px, 4vw, 52px); line-height:1.08; letter-spacing:.06em;
  text-transform:uppercase; color:var(--dp-lamp-hot, #ffd98c);
  text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)); }
.sf-sj__bossdowncause { font-family:var(--dp-face-stencil, "Archivo", system-ui, sans-serif);
  font-weight:700; font-size:16px; line-height:1.2; letter-spacing:.28em; text-transform:uppercase;
  color:var(--dp-ink, var(--sf-paper));
  text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)); }
.sf-sj__bossdowncause[hidden] { display:none; }
/* — the kill popups — */
.sf-sj__pops { position:absolute; inset:0; }
.sf-sj__pop { position:absolute; top:0; left:0; line-height:${WORD_HEIGHT}px; font-family:var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight:850; font-size:26px; letter-spacing:.14em; paint-order:stroke fill; -webkit-text-stroke:3px rgb(6 9 14 / .85); text-transform:uppercase; font-variant-numeric:tabular-nums;
  color:var(--dp-ink, var(--sf-paper)); text-shadow:var(--dp-etch-shadow, 0 1px 2px rgb(0 0 0 / .8));
  will-change:transform, opacity; white-space:nowrap; }
.sf-sj__pop[data-kind="multi"], .sf-sj__pop[data-kind="hero"] {
  font-family:var(--dp-face-stencil, "Archivo", system-ui, sans-serif); }
.sf-sj__pop[data-kind="score"] { font-size:21px; line-height:${SCORE_HEIGHT}px; letter-spacing:.06em; }
.sf-sj__pop[data-kind="hero"] { font-size:34px; color:var(--dp-lamp-hot, #ffd98c); }
.sf-sj__pop[data-cause="terrain"], .sf-sj__pop[data-cause="collision"],
.sf-sj__pop[data-cause="explosive"] { color:var(--dp-lamp-hot, #ffd98c); }
/* — the champion's hull plate: stencilled name + trick, warm lamp ink, no box,
   never fading or animating while the champion lives (fh2-feel-swarm-curve-17).
   The same declarations ride inline from hudBrackets.championNameplateCss so the
   plate reads even before this stylesheet lands; this rule owns the hidden state. — */
.sf-sj__champion { font-family:var(--dp-face-stencil, "Archivo", system-ui, sans-serif);
  font-size:14px; font-weight:800; letter-spacing:.14em; text-transform:uppercase;
  color:var(--dp-lamp-hot, #ffd98c); white-space:nowrap; will-change:transform; }
.sf-sj__champion[hidden] { display:none; }
/* — beats — */
@keyframes sf-sj-pop { from { opacity:0; transform:scale(.72); } to { opacity:1; transform:scale(1); } }
@keyframes sf-sj-rise { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:none; } }
@keyframes sf-sj-slam { from { opacity:0; transform:scale(1.18); }
  60% { opacity:1; transform:scale(.98); } to { opacity:1; transform:scale(1); } }
@keyframes sf-sj-drop { from { opacity:1; transform:translateY(0) rotate(0deg); }
  to { opacity:0; transform:translateY(34px) rotate(4deg); } }
/* Phones: the column is 94vw at most; the big words scale down instead of clipping. */
@media (max-width: 700px) {
  .sf-sj__slamtitle { font-size:clamp(30px, 11vw, 64px); letter-spacing:.14em; }
  /* A chapter name is the long word: it may wrap at its space instead of clipping,
     with the stars dropping under it rather than pushing it off the plate. */
  .sf-sj__slamchapter { flex-wrap:wrap; row-gap:2px; }
  .sf-sj__slamchapter .sf-sj__slamtitle { font-size:clamp(24px, 8.5vw, 34px); }
  .sf-sj__slamstars { font-size:16px; }
  .sf-sj__slamsub { letter-spacing:.14em; text-align:center; }
  .sf-sj__call { font-size:clamp(18px, 6vw, 30px); letter-spacing:.12em; text-align:center; }
  .sf-sj__bossdowntitle { font-size:clamp(24px, 8vw, 44px); letter-spacing:.1em; }
  .sf-sj__tallytitle { font-size:clamp(22px, 7vw, 34px); letter-spacing:.14em; }
  .sf-sj__herofig { font-size:44px; }
}
/* Reduced keeps every word and drops the motion; accessibility flags read as reduced
   through arcadeEffectsLevel, so the class alone governs. */
.sf-sj[data-level="reduced"] .sf-sj__call, .sf-sj[data-level="reduced"] .sf-sj__slam,
.sf-sj[data-level="reduced"] .sf-sj__tallyrow, .sf-sj[data-level="reduced"] .sf-sj__card,
.sf-sj[data-level="reduced"] .sf-sj__shatter, .sf-sj[data-level="reduced"] .sf-sj__bossdown,
.sf-sj[data-level="reduced"] .sf-sj__stamp, .sf-sj__techcard { animation:none; }
.sf-sj[data-level="reduced"] .sf-sj__bossburn, .sf-sj[data-level="reduced"] .sf-sj__bossfill { transition:none; }
html.sf-reduce-motion .sf-sj__call, html.sf-reduce-motion .sf-sj__slam,
html.sf-reduce-motion .sf-sj__tallyrow, html.sf-reduce-motion .sf-sj__card,
html.sf-reduce-motion .sf-sj__shatter, html.sf-reduce-motion .sf-sj__bossdown,
html.sf-reduce-motion .sf-sj__stamp, .sf-sj__techcard { animation:none; }
html.sf-reduce-motion .sf-sj__bossburn, html.sf-reduce-motion .sf-sj__bossfill { transition:none; }

  html.sf-reduce-motion .sf-sj__call, html.sf-reduce-motion .sf-sj__slam, html.sf-reduce-motion .sf-sj__tallyrow, html.sf-reduce-motion .sf-sj__card, html.sf-reduce-motion .sf-sj__shatter, html.sf-reduce-motion .sf-sj__bossdown, html.sf-reduce-motion .sf-sj__pop { animation:none; }
  html.sf-reduce-motion .sf-sj__bossburn, html.sf-reduce-motion .sf-sj__bossfill { transition:none; }

@media (forced-colors: active) {
  .sf-sj__herofig, .sf-sj__call, .sf-sj__slamtitle, .sf-sj__slamstars, .sf-sj__bossdowntitle, .sf-sj__bossdowncause, .sf-sj__kilnline, .sf-sj__kilnname, .sf-sj__stamp, .sf-sj__techcard { color:CanvasText; text-shadow:none; }
  .sf-sj__bossfill, .sf-sj__herodeplete { background:Highlight; forced-color-adjust:none; }
}
`;

export default swarmJuiceHud;
