// PL-03 Rubberneckers — After any wreck, two passing civilians slow down to look;
// a scavenger arrives within a minute. The player can shoo them, or take the wreck first.
//
// When any ship is destroyed in a traffic sector:
// 1. Up to two nearby passing civilians slow down (throttle drops to crawl, nose aims toward wreck)
//    to look at the wreck for up to 20 seconds of sim time.
// 2. If the player approaches within shoo distance (50 WU) or shoves/bumps them, they get shooed:
//    they immediately break out of rubbernecking, bark ("Just looking! Moving along!"), and flee
//    away from the player at top speed for 8 seconds.
// 3. Within a minute (45 seconds of sim time), a scavenger is dispatched / arrives at the wreck
//    to inspect and scavenge it, unless the player took or cleared the wreck first.
// 4. Cooldown between incidents prevents cascading wreck rubbernecking storms.
//
// Deterministic: uses state.simTime and state.rng only. No wall time or ambient randomness.
// Preserves single intent writer: mixed into traffic.js as rubberneckersOps.

import { occupantGenerationOf } from '../core/entity.js';
import { queryLane } from '../core/entityQuery.js';
import { plantWalkOrder } from './plantEntityViews.js';
import { requestTrafficReaction, releaseTrafficReaction } from './trafficReactionLease.js';

const rubberneckersWitnessScratch = [];

export const RUBBERNECKERS_ACTIVE_EVENT = 'traffic:rubberneckersActive';
export const RUBBERNECKERS_SHOO_EVENT = 'traffic:rubberneckerShooed';
export const RUBBERNECKERS_SCAVENGER_EVENT = 'traffic:scavengerArrived';
export const RUBBERNECKERS_SCAVENGER_DISPATCHED_EVENT = 'traffic:scavengerDispatched';
export const RUBBERNECKERS_SCAVENGER_TURNED_BACK_EVENT = 'traffic:scavengerTurnedBack';
export const RUBBERNECKERS_SCAVENGER_MISSED_EVENT = 'traffic:scavengerMissed';

export const RUBBERNECKERS_TUNING = Object.freeze({
  maxViewDistWu: 420,          // passing civilians within 420 WU can notice the wreck
  minViewDistWu: 25,           // not right on top of the explosion
  lookDurationS: 20,           // two passing civilians slow down to look for 20 s
  shooDistanceWu: 50,          // player getting within 50 WU shoos them away
  fleeDurationS: 8,            // shooed civilians flee at speed for 8 s
  scavengerDelayS: 45,         // scavenger commissioned well inside the minute
  scavengerNoticeS: 6,         // the salvor notices the wreck this long after the death
  scavengerGraceS: 15,         // give up commissioning at scavengerDelayS + this (60 s)
  scavengerCheckS: 0.5,        // sim seconds between scavenger checks
  scavengerFlightMaxS: 60,     // an en-route salvor is reported missed after this long
  scavengerArriveWu: 70,       // within this of the wreck counts as arrived
  wreckBodyRadiusWu: 160,      // the wreck body the kill left sits within this of the death point
  cooldownS: 60,               // cooldown between rubbernecking incidents
  maxRubberneckers: 2,         // exactly two passing civilians
  slowThrottle: 0.12,          // crawl throttle while looking
  memoryCap: 48,
});

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const CIVILIAN_ROLES = new Set([
  'hauler', 'courier', 'miner', 'trader', 'tourist', 'tug',
  'ore_carrier', 'prospector', 'civilian', 'fleeing_trader',
  'shuttle', 'salvor', 'tender', 'sweeper',
]);

/**
 * Returns true if the entity is an eligible civilian ship.
 */
export function isCivilianShip(entity) {
  if (!entity || entity.type !== 'ship' || entity.alive === false) return false;
  const data = entity.data || {};
  const ai = data.ai || {};

  // Non-police / non-lawful:
  if (ai.lawful === true) return false;
  const role = String(data.trafficRole || data.role || data.presentationRole || ai.role || ai.archetype || '').toLowerCase();
  if (role.includes('patrol') || role.includes('police') || role.includes('security') || role.includes('customs')) return false;

  // Non-hostile:
  if (entity.team === 1 || ai.hostile === true || data.isHostile === true) return false;

  // Civilian:
  if (entity.team === 2 || ai.spawnContext === 'convoy_civilian') return true;
  for (const word of CIVILIAN_ROLES) {
    if (role.includes(word)) return true;
  }
  return false;
}

function isEntityDisabled(entity) {
  if (!entity || entity.alive === false) return true;
  const data = entity.data || {};
  if (data.disabled || data.derelict || data.engineDead || data.deadInWater || data.surrendered) return true;
  if (entity.flags && (entity.flags.disabled || entity.flags.derelict)) return true;
  if (data.hp != null && data.maxHp && data.hp <= data.maxHp * 0.25) return true;
  return false;
}

export const rubberneckersOps = {
  _initRubberneckers(ctx = {}) {
    this._rubberneckersMemory = new Map();
    this._activeWreckIncident = null;
    this._incidentCooldownUntil = -Infinity;

    if (this.bus && typeof this.bus.on === 'function') {
      this.bus.on('entity:killed', (p) => this._onRubberneckersEntityKilled(p));
      this.bus.on('sector:exit', () => this._resetRubberneckers());
      this.bus.on('save:loaded', () => this._resetRubberneckers());
      this.bus.on('combat:hitstunImpulse', (p) => this._onRubberneckerShoved(p));
    }
  },

  _resetRubberneckers() {
    if (this._rubberneckersMemory instanceof Map) {
      this._rubberneckersMemory.clear();
    }
    this._activeWreckIncident = null;
    this._incidentCooldownUntil = -Infinity;
  },

  _getRubberneckersMemory() {
    if (!(this._rubberneckersMemory instanceof Map)) {
      this._rubberneckersMemory = new Map();
    }
    return this._rubberneckersMemory;
  },

  _onRubberneckersEntityKilled(payload) {
    if (!payload) return;
    const victimId = payload.id ?? payload.victimId ?? payload.entityId ?? payload.victim?.id;
    let victim = (victimId != null && this.state && this.state.entities && this.state.entities.get)
      ? this.state.entities.get(victimId)
      : null;
    if (!victim) {
      victim = payload.victim || null;
    }
    if (!victim || !victim.pos) {
      if (victimId != null && (payload.pos || payload.victim?.pos)) {
        victim = {
          id: victimId,
          type: payload.type || payload.victim?.type || (victim && victim.type),
          pos: payload.pos || payload.victim?.pos,
        };
      }
    }

    // Only wrecks of ships trigger rubbernecking (not asteroids, projectiles, or debris):
    if (!victim || victim.type !== 'ship' || !victim.pos) return;
    const state = this.state;
    if (!state || (state.mode && state.mode !== 'flight')) return;

    const now = finite(state.simTime, 0);
    if (now < this._incidentCooldownUntil) return;

    const wreckPos = { x: finite(victim.pos.x), z: finite(victim.pos.z) };
    const wreckId = victim.id;

    // Search for eligible passing civilians:
    const candidates = [];
    const memory = this._getRubberneckersMemory();

    const checkEntity = (e) => {
      if (!e || e.id === wreckId) return;
      if (state.playerId != null && e.id === state.playerId) return;
      if (!isCivilianShip(e) || isEntityDisabled(e)) return;
      if (!e.pos || !Number.isFinite(e.pos.x) || !Number.isFinite(e.pos.z)) return;

      const dx = e.pos.x - wreckPos.x;
      const dz = e.pos.z - wreckPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= RUBBERNECKERS_TUNING.minViewDistWu && dist <= RUBBERNECKERS_TUNING.maxViewDistWu) {
        candidates.push({ entity: e, dist });
      }
    };

    const ships = queryLane(state, 'ships', rubberneckersWitnessScratch, plantWalkOrder(state));
    for (let i = 0; i < ships.length; i++) checkEntity(ships[i]);
    rubberneckersWitnessScratch.length = 0;

    // No passers-by is still a wreck: the scavenger half of the plant needs no audience.

    // Pick up to 2 closest passing civilians:
    candidates.sort((a, b) => a.dist - b.dist);
    const chosen = candidates.slice(0, RUBBERNECKERS_TUNING.maxRubberneckers);
    const chosenIds = [];

    for (const item of chosen) {
      const e = item.entity;
      const generation = occupantGenerationOf(e);
      const row = {
        entityId: e.id,
        generation,
        status: 'looking',
        targetWreckPos: { x: wreckPos.x, z: wreckPos.z },
        wreckId,
        startedAt: now,
        until: now + RUBBERNECKERS_TUNING.lookDurationS,
      };
      memory.set(e.id, row);
      if (e.data) e.data.civilianReaction = 'rubbernecking';
      chosenIds.push(e.id);
    }

    this._activeWreckIncident = {
      wreckId,
      wreckPos,
      at: now,
      scavengerAt: now + RUBBERNECKERS_TUNING.scavengerDelayS,
      scavengerDispatched: false,
      phase: 'seek',
      nextCheckAt: 0,
      rubberneckerIds: chosenIds,
    };
    this._incidentCooldownUntil = now + RUBBERNECKERS_TUNING.cooldownS;

    if (chosenIds.length > 0 && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit(RUBBERNECKERS_ACTIVE_EVENT, {
        wreckId,
        wreckPos,
        rubberneckerIds: [...chosenIds],
        scavengerDueAt: this._activeWreckIncident.scavengerAt,
        t: now,
      });
    }
  },

  _onRubberneckerShoved(payload) {
    if (!payload || payload.victimId == null) return;
    const memory = this._getRubberneckersMemory();
    const row = memory.get(payload.victimId);
    if (!row || row.status !== 'looking') return;

    const state = this.state;
    const now = finite(state && state.simTime, 0);
    this._shooRubbernecker(payload.victimId, row, now, 'shoved');
  },

  _shooRubbernecker(entityId, row, now, reason = 'approach') {
    row.status = 'shooed';
    row.until = now + RUBBERNECKERS_TUNING.fleeDurationS;

    const e = this.state && this.state.entities && this.state.entities.get
      ? this.state.entities.get(entityId) : null;
    if (e && e.data) e.data.civilianReaction = 'shooed';

    const barkText = 'Just looking! Moving along!';
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit(RUBBERNECKERS_SHOO_EVENT, {
        entityId,
        wreckId: row.wreckId,
        reason,
        barkText,
        pos: e && e.pos ? { x: e.pos.x, z: e.pos.z } : null,
        t: now,
      });
    }

    if (this.helpers && this.helpers.voice && typeof this.helpers.voice.say === 'function') {
      this.helpers.voice.say({
        channel: 'bark',
        text: barkText,
        kind: 'traffic',
        ttl: 3,
        id: `rubbernecker:${entityId}:shoo`,
      });
    }
  },

  /**
   * Called per-hull inside traffic update loop.
   * Returns true while this hull is controlled by rubbernecking or shooed flee.
   */
  _reactRubberneckers(e, rec, stations, state, player) {
    if (!state || (state.mode && state.mode !== 'flight')) return false;
    if (!e || e.alive === false) return false;

    const memory = this._getRubberneckersMemory();
    const row = memory.get(e.id);
    if (!row) return false;

    const now = finite(state.simTime, 0);
    const gen = occupantGenerationOf(e);
    if (gen != null && row.generation != null && row.generation !== gen) {
      memory.delete(e.id);
      releaseTrafficReaction(this, e);
      return false;
    }

    // A job hull's steering rides the npcJobs lease; when the look ends the job resumes.
    const endLook = (reactionName) => {
      row.status = 'idle';
      memory.delete(e.id);
      if (e.data && e.data.civilianReaction === reactionName) delete e.data.civilianReaction;
      if (rec && rec.civilianReaction === reactionName) delete rec.civilianReaction;
      releaseTrafficReaction(this, e);
      return false;
    };

    // 1. If currently in looking state:
    if (row.status === 'looking') {
      if (now >= row.until) return endLook('rubbernecking');

      // Check if player approaches close enough to shoo them:
      if (player && player.alive !== false && player.pos && e.pos) {
        const pdx = player.pos.x - e.pos.x;
        const pdz = player.pos.z - e.pos.z;
        const pdist = Math.hypot(pdx, pdz);
        if (pdist <= RUBBERNECKERS_TUNING.shooDistanceWu) {
          this._shooRubbernecker(e.id, row, now, 'player_proximity');
        }
      }

      // If shooed on this tick, fall through to shooed behavior below:
      if (row.status === 'looking') {
        // Slow down and aim nose toward wreck:
        const dx = row.targetWreckPos.x - e.pos.x;
        const dz = row.targetWreckPos.z - e.pos.z;
        const aim = Math.atan2(dz, dx);
        const throttle = RUBBERNECKERS_TUNING.slowThrottle;
        const owned = requestTrafficReaction(this, e, {
          moveX: 0, moveZ: throttle, boost: false, brake: true, aimAngle: aim,
          strafe: 0, throttle, aim,
        }, row.until - now);
        if (!owned) return endLook('rubbernecking'); // owner will not lease: the look ends
        if (e.data) e.data.civilianReaction = 'rubbernecking';
        if (rec) rec.civilianReaction = 'rubbernecking';
        return true;
      }
    }

    // 2. If shooed, flee away from player / wreck at full boost:
    if (row.status === 'shooed') {
      if (now >= row.until) return endLook('shooed');

      const awayX = player && player.pos ? player.pos.x : row.targetWreckPos.x;
      const awayZ = player && player.pos ? player.pos.z : row.targetWreckPos.z;
      const fx = e.pos.x - awayX;
      const fz = e.pos.z - awayZ;
      const fleeAim = Math.atan2(fz, fx);
      const owned = requestTrafficReaction(this, e, {
        moveX: 0, moveZ: 1.0, boost: true, brake: false, aimAngle: fleeAim,
        strafe: 0, throttle: 1.0, aim: fleeAim,
      }, row.until - now);
      if (!owned) return endLook('shooed');
      if (e.data) e.data.civilianReaction = 'shooed';
      if (rec) rec.civilianReaction = 'shooed';
      return true;
    }

    return false;
  },

  /**
   * Stepper called each traffic update tick: the scavenger half of PL-03.
   *
   * The scavenger is the sector's own general salvor (trafficRoleOps/trafficTugOps): a real
   * cutter hull commissioned from the nearest yard station through helpers.npcJobs, flying the
   * job route yard -> wreck. The incident only hurries the notice the salvor would otherwise
   * take 18-45 s to have (salvorNoticeAt) and asks the existing dispatcher to commission. The
   * salvor job itself turns back if the wreck is taken or emptied first (_maintainGeneralSalvorJobs).
   *
   *   seek     -> find the real wreck body the kill left (it can spawn a few ticks after the kill)
   *   enroute  -> the salvor is claimed to the wreck and flying; watch it arrive or turn back
   *   done     -> arrived / turned back / out of time
   */
  _stepRubberneckers(state) {
    if (!state || (state.mode && state.mode !== 'flight')) return;
    const incident = this._activeWreckIncident;
    if (!incident || incident.scavengerDispatched) return;

    const now = finite(state.simTime, 0);
    const T = RUBBERNECKERS_TUNING;
    if (now < (incident.nextCheckAt || 0)) return;
    incident.nextCheckAt = now + T.scavengerCheckS;
    const deadline = incident.at + T.scavengerDelayS + T.scavengerGraceS;
    const finish = (event, extra = {}) => {
      incident.scavengerDispatched = true;
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit(event, {
          wreckId: incident.wreckId,
          wreckPos: incident.wreckPos,
          bodyId: incident.bodyId ?? null,
          scavengerId: incident.scavengerId ?? null,
          scavengerRole: 'salvor',
          t: now,
          ...extra,
        });
      }
    };

    const entities = state.entities && typeof state.entities.get === 'function' ? state.entities : null;

    if (incident.phase !== 'enroute') {
      if (now >= deadline) return finish(RUBBERNECKERS_SCAVENGER_MISSED_EVENT);
      if (typeof this._listSalvageTargets !== 'function' || typeof this._dispatchGeneralSalvors !== 'function') return;
      // The body the kill left: a salvageable wreck beside the death point.
      this._salvageTargetCache = null;
      this._salvageTargetCacheTick = null;
      let body = null;
      let bodyD2 = T.wreckBodyRadiusWu * T.wreckBodyRadiusWu;
      for (const target of this._listSalvageTargets()) {
        if (!target || target.type !== 'wreck' || !target.pos) continue;
        const dx = target.pos.x - incident.wreckPos.x;
        const dz = target.pos.z - incident.wreckPos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 <= bodyD2) { bodyD2 = d2; body = target; }
      }
      if (!body) return;
      incident.bodyId = body.id;
      const data = body.data || (body.data = {});
      // Hurry the salvor's notice: it saw the death, it does not have to stumble on the hulk.
      const hurried = incident.at + T.scavengerNoticeS;
      if (!Number.isFinite(data.salvorNoticeAt) || data.salvorNoticeAt > hurried) data.salvorNoticeAt = hurried;
      if (now < data.salvorNoticeAt) return;
      const sectorId = state.world && state.world.currentSectorId;
      this._dispatchGeneralSalvors(sectorId);
      const claimId = typeof this._salvorClaimantOf === 'function' ? this._salvorClaimantOf(body) : null;
      if (!claimId) return; // no free cutter or no yard yet: ask again next check
      let salvor = null;
      if (entities && Array.isArray(state.traffic && state.traffic.freighters)) {
        for (const rec of state.traffic.freighters) {
          if (!rec || rec.role !== 'salvor') continue;
          const ent = entities.get(rec.id);
          if (ent && ent.data && ent.data.worldRecordId === claimId) { salvor = ent; break; }
        }
      }
      if (!salvor) return;
      incident.phase = 'enroute';
      incident.scavengerId = salvor.id;
      incident.dispatchedAt = now;
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit(RUBBERNECKERS_SCAVENGER_DISPATCHED_EVENT, {
          wreckId: incident.wreckId, bodyId: body.id, scavengerId: salvor.id, t: now,
        });
      }
      return;
    }

    // enroute
    const body = entities && incident.bodyId != null ? entities.get(incident.bodyId) : null;
    const salvor = entities && incident.scavengerId != null ? entities.get(incident.scavengerId) : null;
    const bodyOpen = !!(body && body.alive !== false && body.pos
      && typeof this._salvagePoolTotal === 'function' && this._salvagePoolTotal(body.data && body.data.salvagePool) > 0);
    if (!bodyOpen) {
      // The player took the wreck first: the salvor job releases and heads home on its own.
      return finish(RUBBERNECKERS_SCAVENGER_TURNED_BACK_EVENT, { playerTook: true });
    }
    if (!salvor || salvor.alive === false || !salvor.pos) return finish(RUBBERNECKERS_SCAVENGER_MISSED_EVENT);
    const dx = salvor.pos.x - body.pos.x;
    const dz = salvor.pos.z - body.pos.z;
    if (Math.hypot(dx, dz) <= T.scavengerArriveWu) {
      const player = state.playerId != null && entities ? entities.get(state.playerId) : null;
      const playerAtWreck = !!(player && player.alive !== false && player.pos
        && Math.hypot(player.pos.x - body.pos.x, player.pos.z - body.pos.z) <= 45);
      return finish(RUBBERNECKERS_SCAVENGER_EVENT, { playerAtWreck });
    }
    if (now >= incident.dispatchedAt + T.scavengerFlightMaxS) finish(RUBBERNECKERS_SCAVENGER_MISSED_EVENT);
  },
};
