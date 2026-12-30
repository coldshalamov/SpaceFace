// wingMorale.js - BP-02.1/C12 Wing Morale.
//
// A thin observer over existing combat/AI seams. It does not rebuild squad logic: it reads the
// live AI roster shape already written on entities (`data.ai.squadId` / `preferredRole`) and writes
// only short-lived morale intent flags on those same AI records.

import { compactKillCausality, KillCause } from '../combat/killCausality.js';
import { isRunSealed } from '../core/runSeal.js';
import { AURA_TITLES, isPlayerTitleHolder } from '../data/titles.js';
import { indexedShipLikeScan } from '../world/livingWorldViews.js';

const STATE_VERSION = 1;
const SCATTER_S = 6;
const ROLE_LEADER = 'leader';
const ROLE_ESCORT = 'escort';

// Morale owns the gameplay tuning; the shared kill-causality layer owns only facts.
const MORALE_SHOCK_BY_KILL_CAUSE = Object.freeze({
  [KillCause.GENERIC]: 1,
  [KillCause.KINETIC]: 1,
  [KillCause.EXPLOSIVE]: 1.15,
  [KillCause.SHIP_COLLISION]: 1.35,
  [KillCause.TERRAIN_COLLISION]: 1.6,
});

function moraleShockMultiplierForKillCause(cause) {
  return MORALE_SHOCK_BY_KILL_CAUSE[cause] || 1;
}

function ensureState(state) {
  if (!state) return null;
  if (!state.wingMorale || typeof state.wingMorale !== 'object') {
    state.wingMorale = freshState();
  }
  const own = state.wingMorale;
  own.schemaVersion = STATE_VERSION;
  if (!own.brokenSquads || typeof own.brokenSquads !== 'object') own.brokenSquads = {};
  if (!own.scatter || typeof own.scatter !== 'object') own.scatter = {};
  if (!own.enraged || typeof own.enraged !== 'object') own.enraged = {};
  if (!own.blockedSquads || typeof own.blockedSquads !== 'object') own.blockedSquads = {};
  return own;
}

function freshState() {
  return { schemaVersion: STATE_VERSION, brokenSquads: {}, scatter: {}, enraged: {}, blockedSquads: {} };
}

export function wingMoraleState(state) {
  const own = ensureState(state);
  return {
    brokenSquads: { ...(own && own.brokenSquads || {}) },
    scatter: { ...(own && own.scatter || {}) },
    enraged: { ...(own && own.enraged || {}) },
    blockedSquads: { ...(own && own.blockedSquads || {}) },
  };
}

function entityFor(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

function aiOf(entity) {
  const data = entity && entity.data;
  return data && data.ai || null;
}

/** A hull stamped morale-immune never scatters, enrages or loses its reinforcement call. */
function moraleImmune(entity) {
  const ai = aiOf(entity);
  return !!(ai && ai.moraleImmune === true);
}

/** The hull's faction, so an Adventure bark speaks in that faction's register. */
function factionOf(entity) {
  if (!entity) return null;
  const data = entity.data || {};
  return entity.factionId || data.factionId || null;
}

function squadIdOf(entity) {
  const ai = aiOf(entity);
  return ai && (ai.squadId || ai.wingId || ai.formationGroupId) ? String(ai.squadId || ai.wingId || ai.formationGroupId) : null;
}

function roleOf(entity) {
  const ai = aiOf(entity) || {};
  const data = entity && entity.data || {};
  return String(ai.preferredRole || ai.role || ai.encounterRole || data.role || '').toLowerCase();
}

function isLeader(entity) {
  const role = roleOf(entity);
  return role === ROLE_LEADER || role === 'lead' || role === 'captain' || role === 'boss';
}

function isEscort(entity) {
  const role = roleOf(entity);
  return role === ROLE_ESCORT || role === 'guard' || role === 'screen';
}

function liveSquadMembers(state, squadId, includeDead = null) {
  const out = [];
  if (!state || !squadId) return out;
  for (const entity of indexedShipLikeScan(state)) {
    if (!entity || entity.id === state.playerId || entity.type !== 'ship') continue;
    if (squadIdOf(entity) !== squadId) continue;
    if (entity.alive === false && entity !== includeDead) continue;
    out.push(entity);
  }
  if (includeDead && !out.includes(includeDead) && squadIdOf(includeDead) === squadId) out.push(includeDead);
  return out;
}

function fallbackLeader(members) {
  let best = null;
  for (const entity of members) {
    if (!entity) continue;
    if (!best || massOf(entity) > massOf(best) || (massOf(entity) === massOf(best) && compareId(entity.id, best.id) < 0)) {
      best = entity;
    }
  }
  return best;
}

function massOf(entity) {
  const mass = Number(entity && entity.mass);
  return Number.isFinite(mass) ? mass : 0;
}

function compareId(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

function killedId(payload) {
  return payload && (payload.id != null ? payload.id : payload.entityId);
}

function targetId(payload) {
  return payload && (payload.targetId != null ? payload.targetId : payload.entityId != null ? payload.entityId : payload.id);
}

function isCommsSubsystem(subsystemId) {
  const id = String(subsystemId || '').toLowerCase();
  return id.includes('comm') || id.includes('sensor');
}

function wardFor(state, escort, payload) {
  const ai = aiOf(escort) || {};
  const data = escort && escort.data || {};
  const explicit = ai.wardId || ai.guardTargetId || ai.escortTargetId || data.wardId || data.guardTargetId || data.escortTargetId;
  const entity = entityFor(state, explicit);
  if (entity) return entity;
  const killer = entityFor(state, payload && payload.killerId);
  if (killer && killer.alive !== false && killer.id !== escort.id) return killer;
  return null;
}

function titleHolderEntity(state, rec) {
  if (!rec || !rec.holderKey) return null;
  // The player holds by the 'player' key — the persistent ship, not a world-record hull.
  if (isPlayerTitleHolder(rec)) {
    const entities = state && state.entities;
    const player = entities && typeof entities.get === 'function' ? entities.get(state.playerId) : null;
    return player && player.alive !== false ? player : null;
  }
  for (const entity of indexedShipLikeScan(state)) {
    if (entity && entity.alive !== false && entity.data && entity.data.worldRecordId === rec.holderKey) {
      return entity;
    }
  }
  return null;
}

/**
 * FB-060 — the aura law, generalized: every held aura title (the thunderchild hold and the
 * counter titles) steadies its holder's wing inside its radius. Auras never stack — a wingman
 * takes the single strongest applicable aura, so two titles near one wing cannot multiply.
 * Returns { def, holder } or null.
 */
export function titleAuraForWingmate(state, entity) {
  const byId = state && state.story && state.story.titles && state.story.titles.byId;
  if (!byId || !entity || entity.type !== 'ship' || entity.alive === false
    || !entity.pos || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return null;
  let best = null;
  for (const def of AURA_TITLES) {
    const rec = byId[def.id];
    if (!rec || rec.status !== 'held' || !rec.holderKey || !def.aura) continue;
    const holder = titleHolderEntity(state, rec);
    if (!holder || holder.id === entity.id || holder.team == null || holder.team !== entity.team
      || !holder.pos) continue;
    const dx = holder.pos.x - entity.pos.x;
    const dz = holder.pos.z - entity.pos.z;
    if (dx * dx + dz * dz > def.aura.radius * def.aura.radius) continue;
    if (!best || def.aura.morale > best.def.aura.morale
      || (def.aura.morale === best.def.aura.morale && def.id < best.def.id)) {
      best = { def, holder };
    }
  }
  return best;
}

export const wingMorale = {
  name: 'wingMorale',

  init(ctx) {
    this.state = ctx && ctx.state;
    this.bus = ctx && ctx.bus;
    this.helpers = ctx && ctx.helpers || {};
    ensureState(this.state);
    this._onKilled = (payload) => this._onEntityKilled(payload || {});
    this._onSubsystemDisabled = (payload) => this._onSubsystem(payload || {});
    this._onNewGame = () => this.newGame();
    if (this.bus && typeof this.bus.on === 'function') {
      this.bus.on('entity:killed', this._onKilled);
      this.bus.on('combat:subsystemDisabled', this._onSubsystemDisabled);
      this.bus.on('game:newGame', this._onNewGame);
    }
  },

  newGame() {
    if (this.state) this.state.wingMorale = freshState();
  },

  update(_dt, state) {
    const own = ensureState(state);
    const now = state && state.simTime || 0;
    // Scratch key list instead of Object.keys — ran every flight tick. The fill still
    // snapshots keys up front, so delete-in-loop keeps the exact old semantics.
    const scatterIds = this._scatterKeysScratch || (this._scatterKeysScratch = []);
    scatterIds.length = 0;
    for (const key in own.scatter) scatterIds.push(key);
    for (const entityId of scatterIds) {
      const rec = own.scatter[entityId];
      if (!rec || now < rec.until) continue;
      const entity = entityFor(state, Number(entityId));
      if (entity && entity.data) {
        const ai = entity.data.ai || (entity.data.ai = {});
        if (ai.wingMorale && ai.wingMorale.reason === rec.reason) delete ai.wingMorale;
        if (ai.forceFlee === true && ai._wingMoraleUntil === rec.until) delete ai.forceFlee;
        // The scatter stamp's fsm must end with the hold: effectiveActivityForAI reads fsm:'flee'
        // at every decision gate, so a survivor that keeps it would flee forever (the 10k WU
        // kite) instead of re-pressing once the shock expires.
        if (ai.fsm === 'flee' && ai._wingMoraleUntil === rec.until) delete ai.fsm;
        if (ai._wingMoraleUntil === rec.until) delete ai._wingMoraleUntil;
        if (ai._moraleUntil === rec.until) delete ai._moraleUntil;
        if (entity.data.morale === 'scattered') delete entity.data.morale;
      }
      delete own.scatter[entityId];
    }
  },

  _onEntityKilled(payload) {
    const state = this.state;
    // A sealed run is the Pit, where morale never orders a hull out of the count.
    if (isRunSealed(state)) return null;
    const entity = entityFor(state, killedId(payload));
    if (!entity || entity.id === state.playerId) return null;
    const squadId = squadIdOf(entity);
    if (squadId) this._maybeBreakSquad(entity, squadId, payload);
    if (isEscort(entity)) this._maybeEnrageWard(entity, payload);
    return null;
  },

  _maybeBreakSquad(killed, squadId, payload) {
    const state = this.state;
    const own = ensureState(state);
    const members = liveSquadMembers(state, squadId, killed);
    if (members.length < 2) return null;
    const explicitLeader = members.find(isLeader);
    const leader = explicitLeader || fallbackLeader(members);
    if (!leader || leader.id !== killed.id) return null;
    if (own.brokenSquads[squadId]) return own.brokenSquads[squadId];

    const now = state.simTime || 0;
    const destruction = compactKillCausality(payload, state.playerId);
    const shockMultiplier = moraleShockMultiplierForKillCause(destruction.cause);
    const duration = SCATTER_S * shockMultiplier;
    const until = now + duration;
    // Morale-immune hulls never scatter; non-immune squadmates still feel the shock.
    const survivors = members.filter((entity) => entity && entity.id !== killed.id
      && entity.alive !== false && !moraleImmune(entity));
    if (!survivors.length) return null;
    const rec = {
      squadId,
      leaderId: killed.id,
      survivorIds: survivors.map((entity) => entity.id),
      reason: 'leader_killed',
      destruction,
      shockMultiplier,
      duration,
      tick: state.tick || 0,
      t: now,
      until,
    };
    own.brokenSquads[squadId] = rec;
    for (const survivor of survivors) this._scatter(survivor, rec, payload);
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('ai:formationBroken', {
        groupId: squadId,
        squadId,
        leaderId: killed.id,
        reason: rec.reason,
        destruction,
        shockMultiplier,
      });
      this.bus.emit('wingMorale:broken', { ...rec });
    }
    this._sayBroken(squadId, killed);
    return rec;
  },

  _scatter(entity, rec, payload) {
    const state = this.state;
    if (moraleImmune(entity)) return false;
    const own = ensureState(state);
    const data = entity.data || (entity.data = {});
    const ai = data.ai || (data.ai = {});
    const intent = data.intent || (data.intent = {});
    const aura = titleAuraForWingmate(state, entity);
    const duration = Number.isFinite(rec.duration) && rec.duration > 0 ? rec.duration : SCATTER_S;
    const until = rec.t + duration * (aura ? 1 - aura.def.aura.morale : 1);
    ai.forceFlee = true;
    ai.fsm = 'flee';
    ai._wingMoraleUntil = until;
    ai._moraleUntil = until;
    ai._scatterFrom = payload && payload.pos ? { x: payload.pos.x || 0, z: payload.pos.z || 0 } : null;
    ai.wingMorale = {
      squadId: rec.squadId,
      reason: rec.reason,
      leaderId: rec.leaderId,
      until,
      destructionCause: rec.destruction && rec.destruction.cause || 'generic',
      shockMultiplier: rec.shockMultiplier || 1,
      auraTitleId: aura ? aura.def.id : null,
    };
    data.morale = 'scattered';
    intent.fire = false;
    intent.fireGroup = null;
    intent.boost = true;
    own.scatter[entity.id] = {
      squadId: rec.squadId,
      reason: rec.reason,
      until,
      destructionCause: rec.destruction && rec.destruction.cause || 'generic',
      shockMultiplier: rec.shockMultiplier || 1,
      auraTitleId: aura ? aura.def.id : null,
    };
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('ai:flee', {
        entityId: entity.id,
        squadId: rec.squadId,
        reason: 'wingMorale:leaderDown',
        until,
        destructionCause: rec.destruction && rec.destruction.cause || 'generic',
        shockMultiplier: rec.shockMultiplier || 1,
        auraTitleId: aura ? aura.def.id : null,
      });
    }
  },

  _sayBroken(squadId, speaker) {
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    return voice.say({
      channel: 'bark',
      kind: 'combat',
      id: `wingMorale:${squadId}:broken`,
      text: "Their squad's broken. They're running.",
      factionId: factionOf(speaker),
      ttl: 4,
    });
  },

  _sayEnraged(wardId, ward) {
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    return voice.say({
      channel: 'bark',
      kind: 'combat',
      id: `wingMorale:${wardId}:enraged`,
      text: "They're furious now, coming at you.",
      factionId: factionOf(ward),
      ttl: 4,
    });
  },

  _sayReinforcementBlocked(squadId, speaker) {
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    return voice.say({
      channel: 'bark',
      kind: 'combat',
      id: `wingMorale:${squadId}:reinforcementBlocked`,
      text: "Their backup can't get through.",
      factionId: factionOf(speaker),
      ttl: 4,
    });
  },

  _maybeEnrageWard(escort, payload) {
    const state = this.state;
    const ward = wardFor(state, escort, payload);
    if (!ward || ward.id === escort.id) return null;
    if (moraleImmune(ward)) return null;
    const own = ensureState(state);
    const data = ward.data || (ward.data = {});
    const ai = data.ai || (data.ai = {});
    ai.enraged = true;
    ai.focusTargetId = payload && payload.killerId != null ? payload.killerId : ai.focusTargetId || null;
    ai.wingMorale = { reason: 'escort_lost', escortId: escort.id, at: state.simTime || 0 };
    data.morale = 'enraged';
    const rec = {
      wardId: ward.id,
      escortId: escort.id,
      killerId: payload && payload.killerId != null ? payload.killerId : null,
      tick: state.tick || 0,
      t: state.simTime || 0,
    };
    own.enraged[ward.id] = rec;
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('wingMorale:enraged', { ...rec });
    this._sayEnraged(ward.id, ward);
    return rec;
  },

  _onSubsystem(payload) {
    if (isRunSealed(this.state)) return null;
    if (!isCommsSubsystem(payload.subsystemId)) return null;
    const entity = entityFor(this.state, targetId(payload));
    const squadId = squadIdOf(entity);
    if (!entity || !squadId) return null;
    // Morale-immune members skip the block; non-immune squadmates still lose their call.
    const members = liveSquadMembers(this.state, squadId).filter((member) => !moraleImmune(member));
    if (!members.length) return null;
    const own = ensureState(this.state);
    const rec = {
      squadId,
      entityId: entity.id,
      subsystemId: String(payload.subsystemId || ''),
      tick: this.state.tick || 0,
      t: this.state.simTime || 0,
    };
    own.blockedSquads[squadId] = rec;
    for (const member of members) {
      const data = member.data || (member.data = {});
      const ai = data.ai || (data.ai = {});
      ai.reinforcementBlocked = true;
      ai.requestingReinforcement = false;
      data.reinforcements = null;
    }
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('wingMorale:reinforcementBlocked', { ...rec });
    this._sayReinforcementBlocked(squadId, entity);
    return rec;
  },

  destroy() {
    if (this.bus && typeof this.bus.off === 'function') {
      if (this._onKilled) this.bus.off('entity:killed', this._onKilled);
      if (this._onSubsystemDisabled) this.bus.off('combat:subsystemDisabled', this._onSubsystemDisabled);
      if (this._onNewGame) this.bus.off('game:newGame', this._onNewGame);
    }
    this._onKilled = this._onSubsystemDisabled = this._onNewGame = null;
  },
};

export default wingMorale;
