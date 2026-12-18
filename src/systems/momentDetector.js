// Moment detector: rates `stunt:trickDetected` receipts (rarity x momentum x collateral) and
// publishes one stable bus event, `moment:holyShit`, for camera and audio stingers. Physics
// receipts only, never button presses. Nothing slows time for a moment (R23, 2026-11-20); the
// telekinesis system (src/systems/telekinesis.js) hosts this as a helper and owns every time
// request. Split out of the retired bulletTime system, behaviour unchanged.
import { createTimeEffects } from '../core/timeEffects.js';
import { stuntAssistProfile } from '../combat/stuntRunRules.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { queryMapCandidates } from '../core/entityQuery.js';

const _framingSafeScratch = [];

// --- Moment detector (PQ-146.03) -----------------------------------------------------------
// Rates `stunt:trickDetected` receipts (rarity x momentum x collateral) and exposes one stable
// bus event — `moment:holyShit` — for slow-mo (this system), camera and audio stingers.
// Detection is from physics receipts only (never button presses): ordinary
// traffic produces no tricks, so it can never produce a moment.
//
// The feel pulse is a SEPARATE time-effects source ('moment:slow-mo') that min-wins with the
// held 'player:bullet-time' source and every other request. It NEVER touches the player's
// held bullet-time meter (no drain, no engage floor, no require-release latch).
export const MOMENT_EVENT = 'moment:holyShit';
const MOMENT_TIME_SOURCE = 'moment:slow-mo';
// Retained worldToScreen scratch — projection results are consumed synchronously.
const _btScreenA = { x: 0, y: 0, onScreen: false };
const _btScreenB = { x: 0, y: 0, onScreen: false };
export const MOMENT_THRESHOLD = 3.6;
export const MOMENT_SLOWMO_SCALE = 0.80;  // moment pulse bound (shallower than the held 0.35)
export const MOMENT_SLOWMO_DUR_S = 0.20;  // pulse length in SIM seconds (deterministic)
export const MOMENT_COOLDOWN_S = 12.0;    // pulse re-arm gap; bus events still fire inside it
const MOMENT_RECENT_MAX = 16;
const MOMENT_PRIMARY_WINDOW_S = 30;
const MOMENT_PER_MINUTE_MAX = 3;
const MOMENT_PER_MINUTE_WINDOW_S = 60;
const MOMENT_EPISODE_MAX = 128;
const MOMENT_EPISODE_AGE_TICKS = 480;
const MOMENT_AUDIO_CUE = 'moment.stinger';
const RARITY_WEIGHT = Object.freeze({ common: 1, uncommon: 1.4, rare: 1.8, legendary: 2.2 });

/** Display grade for a rated weight. Cut points are RARITY_WEIGHT. */
function gradeFromRarityWeight(weight) {
  if (weight >= RARITY_WEIGHT.legendary) return 'legendary';
  if (weight >= RARITY_WEIGHT.rare) return 'rare';
  if (weight >= RARITY_WEIGHT.uncommon) return 'uncommon';
  if (weight >= RARITY_WEIGHT.common) return 'common';
  return '';
}

function finiteNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Rate one `stunt:trickDetected` receipt as a potential holy-shit moment.
 * Pure and deterministic: no RNG, no wall clock, no allocation beyond the result.
 * score = rarityWeight x momentumFactor x collateralFactor.
 */
export function rateMoment(trick) {
  if (!trick || typeof trick !== 'object') {
    return { score: 0, rarityWeight: 0, momentumFactor: 1, collateralFactor: 1, qualifies: false };
  }
  const count=finiteNum(trick.modifiers?.collateralCount,1);
  const rarityWeight = Math.max(RARITY_WEIGHT[trick.rarity] || 0,
    trick.modifiers?.razorRelease==='razor'?1.8:0,count>=5?2.2:count>=3?1.8:count>=2?1.4:0);
  const metrics = (trick.metrics && typeof trick.metrics === 'object') ? trick.metrics : {};
  const secondaryIds = Array.isArray(trick.secondaryIds) ? trick.secondaryIds : [];
  const causeChain = Array.isArray(trick.causeChain) ? trick.causeChain : [];

  // A trick without a consequence chain is not a trick (PQ-146) — never a moment.
  if (causeChain.length < 2 || rarityWeight <= 0) {
    return { score: 0, rarityWeight, momentumFactor: 1, collateralFactor: 1, qualifies: false };
  }

  const momentum = Math.max(0,finiteNum(metrics.availableMomentum));
  const reference=finiteNum(metrics.referenceMomentum);
  const momentumFactor = reference>0?Math.min(3,momentum/reference):0;
  const terminals=Math.max(1,finiteNum(trick.modifiers?.collateralCount,1));
  const collateralFactor = 1 + .25 * Math.min(terminals-1,3);
  const score = rarityWeight * momentumFactor * collateralFactor;
  return {
    score,
    rarityWeight,
    momentumFactor,
    collateralFactor,
    qualifies: score >= MOMENT_THRESHOLD,
  };
}

export const momentDetector = {
  id: 'momentDetector',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.timeEffects = ctx.timeEffects || createTimeEffects(ctx.state);
    this._unsubs = [];
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const clearOn = (event, resetHistory) => {
      this._unsubs.push(this.bus.on(event, () => this._clearMoment(resetHistory)));
    };
    clearOn('save:restoring', false);
    clearOn('save:loaded', false);
    clearOn('game:started', true);
    clearOn('game:newGame', true);
    clearOn('run:started', true);
    clearOn('dock:docked', false);
    clearOn('player:death', false);
    this._onTrickBound = (trick) => this._onTrickDetected(trick);
    this._unsubs.push(this.bus.on('stunt:trickDetected', this._onTrickBound));
    this._unsubs.push(this.bus.on('stunt:trickAmended', this._onTrickBound));
  },

  destroy() {
    this._clearMoment();
    for (const off of this._unsubs || []) { if (typeof off === 'function') off(); }
    this._unsubs = [];
    this._onTrickBound = null;
  },

  update(dt, state) {
    this._updateMomentPulse(state);
  },

  // --- Moment detector wiring ------------------------------------------------------------
  // Rates one trick receipt. Qualifying tricks always emit the bus moment before the
  // suppression gates below; the slow-mo pulse is re-armed only outside the cooldown so a
  // collateral burst cannot thrash the time scalar. The meter is never touched.
  _onTrickDetected(trick) {
    const state = this.state;
    if (!state || state.mode !== 'flight' || !trick) return;
    if (state.playerId == null || trick.actorId !== state.playerId) return;
    if (typeof trick.episodeId !== 'string' || trick.episodeId.length === 0) return;
    if (typeof trick.rootId !== 'string' || trick.rootId.length === 0) return;
    if (!Array.isArray(trick.causeChain) || trick.causeChain.length < 2) return;
    const consequence = trick.consequence;
    const material = consequence != null && typeof consequence === 'object'
      && (consequence.killed === true || consequence.escaped === true
        || (consequence.hullMax > 0 && consequence.hullDamage >= 0.25 * consequence.hullMax
          && consequence.helmLossSeconds >= 1));
    if (!material) return;
    if (!Number.isFinite(trick.rootTick)) return;
    const now = Math.max(0, finiteNum(state.simTime));
    const tick = Number.isFinite(Number(trick.tick)) ? Number(trick.tick) : Math.floor(now * 60);
    if (tick < trick.rootTick || tick - trick.rootTick > MOMENT_EPISODE_AGE_TICKS) return;
    const stateTick = Number.isInteger(state.tick) ? state.tick : Math.floor(now * 60);
    if (Math.abs(stateTick - tick) > 1) return;
    const rating = rateMoment(trick);
    if (!rating.qualifies) return;
    const moment = ensureMoment(state);
    for (const [seenRootId, seenTick] of Object.entries(moment.seenEpisodes)) {
      if (tick - seenTick > MOMENT_EPISODE_AGE_TICKS) delete moment.seenEpisodes[seenRootId];
    }
    if (Object.hasOwn(moment.seenEpisodes,trick.rootId)) {
      const i=moment.recentMoments.findIndex(m=>m.rootId===trick.rootId);
      if(i>=0&&rating.score>moment.recentMoments[i].peakScore){
        const grade=gradeFromRarityWeight(rating.rarityWeight);
        moment.recentMoments[i]={
          ...moment.recentMoments[i],
          peakScore:rating.score,score:rating.score,
          rarityWeight:rating.rarityWeight,momentumFactor:rating.momentumFactor,collateralFactor:rating.collateralFactor,
          name:trick.name,latestTick:tick,
          ...(grade?{rarity:grade}:{}),
        };
        this.bus?.emit('moment:amended',moment.recentMoments[i]);
      }
      return;
    }
    // The first chronological threshold crossing owns the live decision, including suppression.
    if(Object.keys(moment.seenEpisodes).length>=MOMENT_EPISODE_MAX)delete moment.seenEpisodes[Object.keys(moment.seenEpisodes)[0]];
    moment.seenEpisodes[trick.rootId]=trick.rootTick;
    if(!this._visibleMoment(trick))return;
    const record = Object.freeze({
      trickId: trick.trickId || 'unknown',
      name: trick.name || trick.trickId || 'Unknown stunt',
      rarity: trick.rarity || 'common',
      score: rating.score,
      peakScore:rating.score,presentationOwner:'stuntGrammar',profile:stuntAssistProfile(state),framingSafe:this._framingSafe(trick),
      rarityWeight: rating.rarityWeight,
      momentumFactor: rating.momentumFactor,
      collateralFactor: rating.collateralFactor,
      actorId: trick.actorId != null ? trick.actorId : null,
      targetId: trick.targetId != null ? trick.targetId : null,
      secondaryIds: Array.isArray(trick.secondaryIds) ? [...trick.secondaryIds] : [],
      episodeId: trick.episodeId,
      rootId: trick.rootId,
      tick,
      simTime: now,
    });
    if (now < moment.cooldownUntil) return;
    const perMinute = moment.recentMoments.filter((m) => now >= m.simTime && now - m.simTime < MOMENT_PER_MINUTE_WINDOW_S);
    if (perMinute.length >= MOMENT_PER_MINUTE_MAX) return;
    if (perMinute.some((m) => m.trickId === record.trickId && now - m.simTime < MOMENT_PRIMARY_WINDOW_S)) return;
    moment.totalMoments += 1;
    moment.recentMoments.push(record);
    if (moment.recentMoments.length > MOMENT_RECENT_MAX) moment.recentMoments.shift();
    moment.pulseUntil = now + MOMENT_SLOWMO_DUR_S;
    moment.cooldownUntil = now + MOMENT_COOLDOWN_S;
    if (this.bus) {
      this.bus.emit(MOMENT_EVENT, record);
      this.bus.emit('audio:cue', { id: MOMENT_AUDIO_CUE, importance: 0.9, duck: true });
    }
    // R23 (2026-11-20): nothing slows time unless the player asked for it. The moment stays a
    // bus record and an audio stinger; the automatic slow-motion pulse is gone. Bullet Time held
    // by the player is the only slow motion.
  },

  _visibleMoment(trick) {
    const project=this.helpers?.worldToScreen;if(typeof project!=='function')return false;
    const scratchA=_btScreenA,scratchB=_btScreenB;
    const player=this.state.entities?.get(this.state.playerId);
    if(!player?.pos||!project(player.pos,scratchA)?.onScreen)return false;
    const target=this.state.entities?.get(trick.targetId),terminal=target?.pos??trick.terminalPos;
    if(!terminal||!project(terminal,scratchA)?.onScreen)return false;
    const source=this.state.entities?.get(trick.secondaryIds?.[0]);
    const pos=source?.pos??trick.causeChain?.find(n=>n.pos)?.pos;
    if(!pos)return false;
    const center=project(pos,scratchA),edge=project({x:pos.x+(source?.radius??trick.sourceRadius??0),z:pos.z},scratchB);
    return center?.onScreen===true&&edge&&Math.hypot(edge.x-center.x,edge.y-center.y)>=3;
  },
  _framingSafe(trick) {
    const viewport=this.helpers?.viewportSize?.();
    if(!this.helpers?.worldToScreen||!viewport||!Number.isFinite(viewport.width)||!Number.isFinite(viewport.height))return false;
    const player=this.state.entities.get(this.state.playerId);
    if(Math.hypot(player?.vel?.x??0,player?.vel?.z??0)>=1.25*(trick.metrics?.referenceCruise??0))return false;
    const w=viewport.width,h=viewport.height;
    // The per-entity `collides !== false` re-check keeps membership identical to the map walk:
    // post-spawn flips run both directions (spent/retire T→F; decorate/recollect F→T — the
    // latter re-keyed via syncEntityCollisionIndexMembership) and T→F husks can linger in the
    // bucket, so the live flag test here is load-bearing, not redundant.
    const source = queryMapCandidates(
      this.state,
      entityIndexLane(this.state, 'collidables'),
      (e) => !!(e && e.pos && e.collides !== false && e.alive !== false),
      _framingSafeScratch,
    );
    for (let i = 0; i < source.length; i++) {
      const p = this.helpers.worldToScreen(source[i].pos, _btScreenA);
      if (p?.onScreen && (p.x < w * .08 || p.x > w * .92 || p.y < h * .08 || p.y > h * .92)) {
        _framingSafeScratch.length = 0;
        return false;
      }
    }
    _framingSafeScratch.length = 0;
    return true;
  },

  // Maintains the moment pulse from SIM time only (never wall clock, never the meter).
  // Runs even when the held bullet-time flag path idles so headless proof and flag-off
  // builds still expose the moment; min-wins composition with every other source is automatic.
  _updateMomentPulse(state) {
    const moment = ensureMoment(state);
    const now = Math.max(0, finiteNum(state && state.simTime));
    const live = !!(state && state.mode === 'flight' && now < moment.pulseUntil
      && !motionReduced(state) && stuntAssistProfile(state)==='cinematic');
    // Edge-triggered: set/clear once per transition — per-tick clear() was a Map delete +
    // applyMinimum forEach every sim tick for a request that almost never exists.
    if (this.timeEffects && live !== this._momentPulseLive) {
      if (live) this.timeEffects.set(MOMENT_TIME_SOURCE, { scale: MOMENT_SLOWMO_SCALE });
      else this.timeEffects.clear(MOMENT_TIME_SOURCE);
      this._momentPulseLive = live;
    }
    if (!live && !(now < moment.pulseUntil)) moment.pulseUntil = 0;
  },

  _clearMoment(resetHistory) {
    const state = this.state;
    if (state) {
      const moment = ensureMoment(state);
      moment.pulseUntil = 0;
      if (resetHistory === true) {
        moment.cooldownUntil = 0;
        moment.totalMoments = 0;
        moment.recentMoments = [];
        moment.seenEpisodes = {};
      }
    }
    if (this.timeEffects) this.timeEffects.clear(MOMENT_TIME_SOURCE);
    this._momentPulseLive = false;
  },
};

function motionReduced(state) {
  const settings = state && state.settings;
  return !!(settings && (settings.video?.motionReduce || settings.accessibility?.flashReduce));
}

function ensureMoment(state) {
  const root = state.stunts || (state.stunts = {});
  if (!root.moment || typeof root.moment !== 'object') {
    root.moment = { totalMoments: 0, recentMoments: [], pulseUntil: 0, cooldownUntil: 0, seenEpisodes: {} };
  }
  const moment = root.moment;
  if (!Array.isArray(moment.recentMoments)) moment.recentMoments = [];
  if (!moment.seenEpisodes || moment.seenEpisodes instanceof Map) moment.seenEpisodes = {};
  (state.massline2 ||= {}).moment=moment;
  if (!Number.isFinite(Number(moment.pulseUntil))) moment.pulseUntil = 0;
  if (!Number.isFinite(Number(moment.cooldownUntil))) moment.cooldownUntil = 0;
  if (!Number.isFinite(Number(moment.totalMoments))) moment.totalMoments = 0;
  return moment;
}
