// The sim names a hero beat once; presentation hangs every layer of the hit off that one name.
// A hero beat is one of these hard moves (dossier 06 section 6.3, and the haul's burst):
//
//   throwKillHeavy - a body the player threw kills a heavy (or capital) hull
//   ploughKill     - a body the player threw, still carrying, kills anything
//   razorRelease   - the line is let go at the top of a real swing (classification 'razor')
//   bossBreak      - a Swarm champion wing is down
//   haulBurst      - a haul let go bursts, and has hit something
//   caromKill      - a wreck or ship the player threw, no longer ploughing, kills a hostile ship
//
// One gate for all: at most one beat per HERO_BEAT_REARM_S of SIM time (0.8 s). The clock is
// state.simTime, so replays stay exact. The renderer subscribes to hero:beat to request
// the wall-time stop through timeEffects. The simulation keeps its fixed step.
// The payload is deliberately free of wall time:
//
//   { cause, pos: { x, z }, impactNormal: { x, z }, massClass }
//
// `massClass` is the existing hull class table's answer (hullClassForMass). `impactNormal` is the
// contact normal for the three collision causes and the zero vector for the rest.
//
// Event-only by design: the sources are existing receipts or call sites
// (tether:releaseRated, swarm:bossDown, haul:burst, and the three collision receipts emitted by
// collisionConsequences/ploughFlight). The declared table clock keeps the manifest's
// combat-flight scope; there is no per-tick work.
import { HAUL } from '../data/haul.js';
import { hullClassForMass } from '../data/hullFractureSeams.js';
import { queryLane } from '../core/entityQuery.js';

/** The one rearm window for hero beats, in sim seconds. */
export const HERO_BEAT_REARM_S = 0.8;
export const HERO_BEAT_EVENT = 'hero:beat';

export const HERO_BEAT_CAUSES = Object.freeze({
  THROW_KILL_HEAVY: 'throwKillHeavy',
  PLOUGH_KILL: 'ploughKill',
  RAZOR_RELEASE: 'razorRelease',
  BOSS_BREAK: 'bossBreak',
  WING_BREAK: 'wingBreak',
  HAUL_BURST: 'haulBurst',
  CAROM_KILL: 'caromKill',
});

const ZERO_NORMAL = Object.freeze({ x: 0, z: 0 });
const _bossShipScratch = [];

function simTimeOf(state) {
  if (Number.isFinite(state && state.simTime)) return state.simTime;
  return Math.max(0, Number(state && state.tick) || 0) / 60;
}

function xz(value) {
  return {
    x: Number.isFinite(value && value.x) ? value.x : 0,
    z: Number.isFinite(value && value.z) ? value.z : 0,
  };
}

/** Has this haul (state.haul, state.haulFlying) enough aboard for its burst to earn the beat? */
function haulEarnsBeat(haul) {
  return !!haul && haul.ships.length >= HAUL.beatFrom;
}

function entityOf(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

function playerPos(state) {
  const player = entityOf(state, state && state.playerId);
  return xz(player && player.pos);
}

/** The champion hull a boss-down receipt belongs to, if it is still in the entity graph. */
function bossBody(state, wave) {
  const entities = state && state.entities;
  if (!entities || typeof entities.values !== 'function') return null;
  const isSwarmBoss = (entity) => entity && entity.data && entity.data.boss
    && entity.data.boss.kind === 'swarm' && entity.data.boss.wave === wave
    && (!entities.get(entity.id) || entities.get(entity.id) === entity);
  for (const entity of queryLane(state, 'shipLike', _bossShipScratch, 'map')) {
    if (isSwarmBoss(entity) && entity.alive !== false) return entity;
  }
  // bossDown fires when the census reads zero alive: the champion body may still sit
  // in the graph as a dead row, and its pos/mass name the beat (dead-row semantics,
  // event-only lookup). A removed body simply yields the playerPos/200 fallback.
  for (const entity of entities.values()) {
    if (isSwarmBoss(entity)) return entity;
  }
  return null;
}

export const heroBeat = {
  name: 'heroBeat',
  id: 'heroBeat',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this._lastBeatAtS = -Infinity;
    this._unsubs = [];
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._listen('tether:releaseRated', (payload) => this._onReleaseRated(payload));
    this._listen('swarm:bossDown', (payload) => this._onBossDown(payload));
    this._listen('swarmBoss:formationBroken', p => {
      if (p?.first && p.bossId === 'corsair_wing') this._beat(HERO_BEAT_CAUSES.WING_BREAK, p.pos, ZERO_NORMAL, 200);
    });
    this._listen('combat:ploughKill', (payload) => this._onCollisionBeat(
      HERO_BEAT_CAUSES.PLOUGH_KILL, payload));
    this._listen('combat:throwKillHeavy', (payload) => this._onCollisionBeat(
      HERO_BEAT_CAUSES.THROW_KILL_HEAVY, payload));
    this._listen('combat:caromKill', (payload) => this._onCollisionBeat(HERO_BEAT_CAUSES.CAROM_KILL, payload));
    // A throw that hits nothing gets no held breath, or the one that does hit has nothing left to say.
    // It can hit with the lump, or a moment after the burst with one of its ships.
    for (const event of ['haul:burst', 'haul:landed']) this._listen(event, p => {
      if (p.count >= HAUL.beatFrom && p.struck >= 1) this._beat(HERO_BEAT_CAUSES.HAUL_BURST, p, ZERO_NORMAL, 200);
    });
  },

  _listen(event, fn) {
    const off = this.bus.on(event, fn);
    if (typeof off === 'function') this._unsubs.push(off);
    else if (this.bus && typeof this.bus.off === 'function') {
      this._unsubs.push(() => this.bus.off(event, fn));
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._lastBeatAtS = -Infinity;
  },

  // Every beat is named by a receipt handler; the manifest declares the table clock so the
  // combat-flight scope is explicit, but no per-tick pass is needed.
  update() {},

  _onReleaseRated(payload) {
    if (!payload || payload.classification !== 'razor') return;
    const state = this.state;
    const target = entityOf(state, payload.targetId);
    const mass = Number.isFinite(payload.tonnageU)
      ? payload.tonnageU
      : Number(target && target.mass);
    const hasTarget = Number.isFinite(payload.targetX) && Number.isFinite(payload.targetZ);
    this._beat(
      HERO_BEAT_CAUSES.RAZOR_RELEASE,
      hasTarget ? { x: payload.targetX, z: payload.targetZ } : playerPos(state),
      ZERO_NORMAL,
      mass,
    );
  },

  _onBossDown(payload) {
    const boss = bossBody(this.state, payload && payload.wave);
    this._beat(
      HERO_BEAT_CAUSES.BOSS_BREAK,
      boss ? boss.pos : playerPos(this.state),
      ZERO_NORMAL,
      boss ? boss.mass : 200,
    );
  },

  _onCollisionBeat(cause, payload) {
    if (!payload) return;
    const mass = Number.isFinite(payload.mass) ? payload.mass : 0;
    // The heavy cause exists only for a heavy/capital victim; a light victim is the plough's.
    if (cause === HERO_BEAT_CAUSES.THROW_KILL_HEAVY && hullClassForMass(mass) !== 'heavy') return;
    this._beat(cause, payload.pos, payload.impactNormal || payload.normal, mass);
  },

  _beat(cause, pos, normal, mass) {
    const state = this.state;
    const bus = this.bus;
    if (!state || !bus || typeof bus.emit !== 'function') return false;
    // The gate is one for all, so letting a haul go, or a kill on its way, would take the burst's beat.
    if (cause === HERO_BEAT_CAUSES.RAZOR_RELEASE && haulEarnsBeat(state.haul)) return false;
    if (cause !== HERO_BEAT_CAUSES.HAUL_BURST && haulEarnsBeat(state.haulFlying)) return false;
    const now = simTimeOf(state);
    // A new run can reset simTime behind the last beat: forget the old window instead of
    // refusing every beat until the new clock catches up.
    if (now < this._lastBeatAtS) this._lastBeatAtS = -Infinity;
    if (now - this._lastBeatAtS < HERO_BEAT_REARM_S) return false;
    this._lastBeatAtS = now;
    bus.emit(HERO_BEAT_EVENT, {
      cause,
      pos: xz(pos),
      impactNormal: xz(normal),
      massClass: hullClassForMass(mass),
    });
    return true;
  },
};

export default heroBeat;
