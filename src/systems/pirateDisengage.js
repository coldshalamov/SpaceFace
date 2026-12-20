// BP-13/B8 Intentional combat exits.
//
// Trigger layer only: detects lawful patrol pressure, bad robbery economics, critical damage, and
// wing collapse, waits a short nerve beat, then supplies existing AI-facing surrender/flee fields
// and one readable bark. Authored bosses, aces, fanatics, and named hunters remain exempt.
import { barkFor, FRONTIER_FIRST_NAMES, FRONTIER_LAST_NAMES } from '../data/barks.js';
import { pirateDoctrineForEntity } from '../data/pirateDoctrines.js';
import { hash32 } from '../core/rng.js';
import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../ai/doctrine.js';
import { indexedShipLikeScan } from '../world/livingWorldViews.js';
import { spawnPayloadEntity } from '../combat/industrialBeam.js';
import { JETTISONED_CARGO_PAYLOAD_TYPE } from './lootShards.js';
import { rememberMoralDebt } from './moralMemory.js';

const PATROL_RADIUS = 900;
const NERVE_DELAY_S = 1.0;
const FLEE_DURATION_S = 18.0;
// How long the deck holds an accepted-yield offer before neglect reads as "let them go".
const SURRENDER_OFFER_WINDOW_S = 12.0;
// What a yielding crew dumps for passage: their take, as ordinary scoopable pods. Stolen goods
// on purpose — mercy pays in hot cargo, and the fence is the player's problem.
const YIELD_COMMODITY_ID = 'cmdty_stolen_goods';
const PLAYER_TEAM = 0;
const SURRENDER_HULL_FRACTION = 0.16;
const DAMAGE_RETREAT_HULL_FRACTION = 0.28;
const WING_LOSS_HULL_FRACTION = 0.62;
const WING_LOSS_LIVE_RATIO = 0.5;
// Massline tumble morale (Wave M2 §3.4): the fling-shock window and the "already worn" bar a crew
// must be under for a squadmate's tumble to break them (healthy crews shrug one tumble off).
const TUMBLE_MORALE_WINDOW_S = 8;
const TUMBLE_RETREAT_HULL_FRACTION = 0.8;

export const pirateDisengage = {
  name: 'pirateDisengage',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._subs = [];
    // The surrendered crew's offered yield: the deck answers here.
    this._listen('pirateDisengage:verdict', (p) => this._onYieldVerdict(p || {}));
    // Killing a yielding crew is itself the answer — close the open offer at the
    // kill, not at the deck's stale-card grace.
    this._listen('entity:killed', (p) => this._onYieldCrewKilled(p));
  },

  _listen(evt, fn) {
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const off = this.bus.on(evt, fn);
    if (typeof off === 'function') this._subs.push(off);
  },

  newGame() {
    if (this.state) this.state.pirateDisengage = freshState();
  },

  // FND-LIFE-64: disengage/yield records and wing baselines ride the envelope.
  // Without this a Continue orphaned an open yield offer (no accept, no expiry)
  // and reset every wing-loss baseline to the survivors it woke up with (D4).
  serialize() {
    const own = (this.state && this.state.pirateDisengage) || freshState();
    return clonePlain({ squads: own.squads || {}, baselines: own.baselines || {} });
  },

  deserialize(data, entityIdRemap) {
    const state = this.state;
    if (!state) return;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      state.pirateDisengage = freshState();
      return;
    }
    const out = freshState();
    const squadsIn = isPlainBag(data.squads) ? data.squads : {};
    for (const [key, raw] of Object.entries(squadsIn)) {
      if (!isPlainBag(raw)) continue;
      const rec = clonePlain(raw);
      const memberIds = [];
      const members = [];
      for (const oldId of Array.isArray(rec.memberIds) ? rec.memberIds : []) {
        const newId = remappedEntityId(entityIdRemap, oldId);
        if (newId == null || memberIds.includes(newId)) continue;
        const entity = state.entities && state.entities.get && state.entities.get(newId);
        if (!entity || entity.alive === false) continue;
        memberIds.push(newId);
        members.push(entity);
      }
      // Ephemeral drop: a crew whose hulls did not survive leaves no record
      // behind — its open yield (if any) simply never existed in this run.
      if (!memberIds.length) continue;
      let squadId = typeof rec.squadId === 'string' && rec.squadId ? rec.squadId : key;
      if (squadId.startsWith('entity:')) {
        const oldId = squadId.slice('entity:'.length);
        const newId = remappedEntityId(entityIdRemap, oldId) ?? remappedEntityId(entityIdRemap, Number(oldId));
        squadId = `entity:${newId != null ? newId : memberIds[0]}`;
      }
      rec.squadId = squadId;
      rec.memberIds = memberIds;
      rec.patrolId = rec.patrolId == null ? null : remappedEntityId(entityIdRemap, rec.patrolId);
      for (const field of ['firstSeenAt', 'triggerAt', 'disengagedAt', 'until', 'offerUntil']) {
        rec[field] = finiteOrZero(rec[field]);
      }
      out.squads[squadId] = rec;
      restampDisengageOutcome(state, rec, members);
    }
    const baselinesIn = isPlainBag(data.baselines) ? data.baselines : {};
    for (const [key, value] of Object.entries(baselinesIn)) {
      if (!Number.isFinite(value)) continue;
      let squadId = key;
      if (squadId.startsWith('entity:')) {
        const oldId = squadId.slice('entity:'.length);
        const newId = remappedEntityId(entityIdRemap, oldId) ?? remappedEntityId(entityIdRemap, Number(oldId));
        if (newId == null) continue;
        squadId = `entity:${newId}`;
      }
      out.baselines[squadId] = value;
    }
    state.pirateDisengage = out;
  },

  update(_dt, state) {
    if (state.mode && state.mode !== 'flight') return;
    this.state = state;
    const own = ensureState(state);
    const now = state.simTime || 0;
    const patrols = lawfulPatrols(state);
    const squads = combatantSquads(state);
    // The yield window is producer-owned: the deck display-expires a stale card,
    // but this system's own deterministic resolution stays authoritative. An open
    // offer resolves on neglect (neglect reads as "let them go"), and a crew that
    // died waiting closes on the corpses — even once it no longer scans as a
    // combatant squad.
    for (const squadId of Object.keys(own.squads)) {
      const rec = own.squads[squadId];
      if (!rec) continue;
      if (rec.yieldState === 'offered') this._tickOpenYield(rec, now, state);
      // A wing destroyed during the nerve delay never reaches disengaged.
      // Forget its deadline and baseline before a new wing can reuse its ID.
      if (rec.yieldState === 'offered' || now < (rec.until || 0)) continue;
      if (rec.memberIds?.some(id => {
        const e = entityFor(state, id);
        return e && e.alive !== false;
      })) continue;
      delete own.squads[squadId];
      delete own.baselines[squadId];
    }
    for (const [squadId, members] of squads) {
      let rec = own.squads[squadId];
      if (rec && rec.disengaged) continue;
      const baseline = Math.max(own.baselines[squadId] || 0, members.length);
      own.baselines[squadId] = baseline;
      const patrol = nearestPatrol(members, patrols);
      const decision = moraleDecision(members, state, baseline, patrol);
      if (!decision) {
        if (rec && !rec.disengaged) delete own.squads[squadId];
        continue;
      }
      const { reason, outcome, threat } = decision;
      if (!rec) {
        rec = {
          squadId,
          patrolId: patrol ? patrol.id : null,
          reason,
          outcome,
          firstSeenAt: now,
          triggerAt: now + NERVE_DELAY_S,
          disengaged: false,
          spoken: false,
        };
        own.squads[squadId] = rec;
      } else if (rec.reason !== reason || rec.outcome !== outcome) {
        rec.reason = reason;
        rec.outcome = outcome;
        rec.firstSeenAt = now;
        rec.triggerAt = now + NERVE_DELAY_S;
      }
      rec.memberIds = members.map((e) => e.id);
      rec.patrolId = patrol ? patrol.id : null;
      rec.reason = reason;
      rec.outcome = outcome;
      if (now < rec.triggerAt) continue;
      if (outcome === 'surrendered') this._surrender(rec, members, now, state);
      else this._disengage(rec, members, threat, now, state);
    }
    for (const squadId of Object.keys(own.baselines)) {
      if (!own.squads[squadId] && !squads.has(squadId)) delete own.baselines[squadId];
    }
  },

  _disengage(rec, members, threat, now, state) {
    rec.disengaged = true;
    rec.disengagedAt = now;
    rec.until = now + FLEE_DURATION_S;
    for (const entity of members) markFleeing(entity, threat, rec, state);
    this._speak(rec, members[0] || null);
    rememberFledWing(state, rec, members, threat, now);
    this._emit('pirateDisengage:triggered', {
      squadId: rec.squadId,
      patrolId: rec.patrolId,
      memberIds: rec.memberIds.slice(),
      reason: rec.reason,
      outcome: 'fled',
      t: now,
    });
  },

  _surrender(rec, members, now, state) {
    rec.disengaged = true;
    rec.disengagedAt = now;
    rec.until = now + FLEE_DURATION_S;
    rec.outcome = 'surrendered';
    for (const entity of members) {
      markSurrendered(entity, rec, state);
      this._emit('combat:surrendered', {
        entityId: entity.id,
        squadId: rec.squadId,
        reason: rec.reason,
        factionId: entity.factionId || null,
        type: entity.type,
        t: now,
      });
    }
    this._speak(rec, members[0] || null);
    this._emit('pirateDisengage:triggered', {
      squadId: rec.squadId,
      patrolId: rec.patrolId,
      memberIds: rec.memberIds.slice(),
      reason: rec.reason,
      outcome: 'surrendered',
      t: now,
    });
    // A surrendered crew offers its take for passage. The deck surfaces the offer; silence or
    // refusal leaves them drifting passive exactly as before — the verb adds, never takes away.
    rec.yieldState = 'offered';
    rec.offerUntil = now + SURRENDER_OFFER_WINDOW_S;
    this._emit('pirateDisengage:surrenderOffer', {
      squadId: rec.squadId,
      memberIds: rec.memberIds.slice(),
      leaderId: (members[0] && members[0].id) != null ? members[0].id : null,
      factionId: (members[0] && members[0].factionId) || null,
      offerUntil: rec.offerUntil,
      t: now,
    });
  },

  // A negotiated safe-passage offer uses the same AI authority as a combat surrender.
  acceptCrewSurrender(entityId, reason = 'safe_passage') {
    const entity = this.state.entities.get(entityId);
    if (!entity?.alive || entity.id === this.state.playerId) return false;
    const rec = { squadId: `parley:${entityId}`, reason, until: (this.state.simTime || 0) + 90 };
    markSurrendered(entity, rec, this.state);
    this._emit('combat:surrendered', { entityId, reason, factionId: entity.factionId, t: this.state.simTime });
    return true;
  },

  attemptCustodyBreakout(entityId) {
    const entity=this.state.entities.get(entityId),pilot=this.state.entities.get(this.state.playerId);
    if(!entity?.alive||!pilot?.alive)return false;
    markFleeing(entity,pilot,{squadId:`custody:${entityId}`,reason:'maintenance_intrusion',until:(this.state.simTime||0)+20},this.state);
    this._emit('ai:flee',{entityId,reason:'intrusion_breakout'});
    return true;
  },

  _onYieldVerdict(payload) {
    const state = this.state;
    if (!state || !payload || payload.squadId == null) return;
    const own = ensureState(state);
    const rec = own.squads[payload.squadId];
    if (!rec || rec.outcome !== 'surrendered' || rec.yieldState !== 'offered') return;
    if (this._liveYieldMembers(rec, state).length === 0) {
      // A verdict landing on a corpse: the kill was the answer, not the button.
      this._closeYieldKilled(rec, state);
      return;
    }
    if (payload.accept !== true) {
      this._refuseYield(rec, state, 'refused');
      return;
    }
    this._acceptYield(rec, state);
  },

  _onYieldCrewKilled(payload) {
    const state = this.state;
    const id = payload && payload.id;
    if (!state || id == null) return;
    const own = ensureState(state);
    for (const squadId of Object.keys(own.squads)) {
      const rec = own.squads[squadId];
      if (!rec || rec.yieldState !== 'offered') continue;
      if (!Array.isArray(rec.memberIds) || rec.memberIds.indexOf(id) === -1) continue;
      this._tickOpenYield(rec, state.simTime || 0, state);
    }
  },

  _liveYieldMembers(rec, state) {
    return (Array.isArray(rec && rec.memberIds) ? rec.memberIds : [])
      .map((id) => entityFor(state, id))
      .filter((entity) => entity && entity.alive !== false && entity.pos);
  },

  _tickOpenYield(rec, now, state) {
    const members = (Array.isArray(rec && rec.memberIds) ? rec.memberIds : [])
      .map((id) => entityFor(state, id));
    let corpses = 0;
    let live = 0;
    for (const entity of members) {
      if (!entity) continue;
      if (entity.alive === false) corpses += 1;
      else if (entity.pos) live += 1;
    }
    if (live === 0) {
      // Every yielding body is gone. A corpse the player left is the receipt —
      // close the deck now, not at the stale-card grace. Bodies that simply left
      // the sim close quietly; there is no dead crew to toast about.
      if (corpses > 0) this._closeYieldKilled(rec, state);
      else rec.yieldState = 'void';
      return;
    }
    // Neglect reads as "let them go": the deck display-expires the card on the
    // window, and the producer's own deterministic timeout stays authoritative.
    if (Number.isFinite(rec.offerUntil) && now >= rec.offerUntil) {
      this._refuseYield(rec, state, 'expired');
    }
  },

  _refuseYield(rec, state, reason) {
    rec.yieldState = 'refused';
    this._emit('pirateDisengage:yieldResolved', {
      squadId: rec.squadId, accepted: false, pods: 0, reason: reason || 'refused',
      t: (state && state.simTime) || 0,
    });
  },

  _closeYieldKilled(rec, state) {
    rec.yieldState = 'killed';
    this._emit('pirateDisengage:yieldResolved', {
      squadId: rec.squadId, accepted: false, pods: 0, reason: 'killed',
      t: (state && state.simTime) || 0,
    });
  },

  // The generous verb: the squad dumps its take as ordinary jettisoned-cargo pods, then runs
  // for the lane empty. Provenance files it as a secured nonlethal resolution; moral memory
  // remembers the mercy. Killing the same crew would have paid nothing and cost the ledger.
  _acceptYield(rec, state) {
    const now = state.simTime || 0;
    const members = (rec.memberIds || [])
      .map((id) => (state.entities ? state.entities.get(id) : null))
      .filter((entity) => entity && entity.alive !== false && entity.pos);
    const seed = state.meta && state.meta.seed;
    let pods = 0;
    for (const entity of members) {
      const bearing = ((hash32(seed == null ? 0 : seed, entity.id, 'yield_bearing') % 6283) / 1000);
      const range = 14 + (hash32(seed == null ? 0 : seed, entity.id, 'yield_range') % 12);
      const amount = 6 + (hash32(seed == null ? 0 : seed, entity.id, 'yield_amount') % 9);
      const pod = spawnPayloadEntity(state, {
        pos: { x: entity.pos.x + Math.cos(bearing) * range, z: entity.pos.z + Math.sin(bearing) * range },
        vel: { x: 0, z: 0 },
        radius: 5,
        mass: 24,
        physicsBody: { mass: 24 },
        hull: 100,
        hullMax: 100,
        ownerId: null,
        factionId: entity.factionId || null,
        salvagePool: { [YIELD_COMMODITY_ID]: amount },
        payloadType: JETTISONED_CARGO_PAYLOAD_TYPE,
        worldRecordId: null,
        transientSector: false,
      }, this.helpers);
      if (!pod) continue;
      pods += 1;
      entity.data = entity.data || {};
      const ai = entity.data.ai || (entity.data.ai = {});
      ai.disengageUntil = now + FLEE_DURATION_S;
    }
    for (const entity of members) {
      markFleeing(entity, state.entities ? state.entities.get(state.playerId) : null, rec, state);
      // markFleeing owns the pirateDisengage data shape — stamp after it, not before.
      entity.data.pirateDisengage.yieldDumped = true;
    }
    rec.yieldState = 'accepted';
    rec.until = now + FLEE_DURATION_S;
    if (members.length) {
      rememberMoralDebt(state, {
        id: `yield:${rec.squadId}`,
        name: 'Yielded Crew',
        cause: 'accepted_surrender',
        factionId: members[0].factionId || null,
        archetype: 'pirate_squad',
        t: now,
        source: 'pirateDisengage:yield',
      });
      this._emit('combat:nonlethalResolution', {
        squadId: rec.squadId,
        count: members.length,
        factionId: members[0].factionId || null,
        sectorId: state.world && state.world.currentSectorId || null,
        text: `Squad ${rec.squadId} yielded its take and ran clean.`,
        t: now,
      });
    }
    const leader = members[0] || null;
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      voice.say({
        channel: 'bark',
        text: 'Yield\'s in the drift. Count it fair. We\'re gone.',
        kind: 'pirateDisengage',
        // ttl doubles as the queue stale-drop deadline: 1 s expired inside the 1.5 s bark gap.
        ttl: 3,
        id: `pirateDisengage:yield:${rec.squadId}`,
        factionId: (leader && leader.factionId) || 'faction_reach',
      });
    } else {
      this._emit('toast', { text: 'Yield\'s in the drift. We\'re gone.', kind: 'pirateDisengage', ttl: 3 });
    }
    this._emit('pirateDisengage:yieldResolved', {
      squadId: rec.squadId, accepted: true, pods, t: now,
    });
  },

  _speak(rec, entity) {
    if (rec.spoken) return;
    rec.spoken = true;
    const seed = this.state && this.state.meta && this.state.meta.seed;
    const factionId = entity && entity.factionId || 'faction_reach';
    const situation = rec.outcome === 'surrendered' ? 'surrender' : 'flee';
    const text = decisionBark(rec, entity, seed);
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      voice.say({
        channel: 'bark',
        text,
        kind: 'pirateDisengage',
        ttl: 3,
        id: `pirateDisengage:${rec.squadId}`,
        factionId,
      });
    } else {
      this._emit('toast', { text, kind: 'pirateDisengage', ttl: 3 });
    }
    this._emit('pirateDisengage:voice', {
      squadId: rec.squadId,
      patrolId: rec.patrolId,
      situation,
      reason: rec.reason,
      text,
      factionId,
    });
  },

  _emit(evt, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(evt, payload);
  },
  destroy() {
    for (const off of this._subs || []) {
      try { off(); } catch (err) { /* cleanup must not throw */ }
    }
    this._subs = [];
  },
};

function freshState() {
  return { squads: {}, baselines: {} };
}

function clonePlain(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function isPlainBag(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function finiteOrZero(value) {
  return Number.isFinite(value) ? value : 0;
}

// Session remap keys are strings; saved ids may be numbers. String key first, then
// the raw id. A provided map that lacks the id means the hull did not survive
// restore — the caller drops it, never reuses the old number.
function remappedEntityId(entityIdRemap, id) {
  if (id == null) return null;
  if (entityIdRemap && typeof entityIdRemap.get === 'function') {
    const byString = entityIdRemap.get(String(id));
    if (byString != null) return byString;
    const byRaw = entityIdRemap.get(id);
    return byRaw != null ? byRaw : null;
  }
  return id;
}

// Re-assert the outcome stamp on restored hulls before the first tick: an open
// yield stays surrendered (answerable), a refused yield stays surrendered, a
// fled or accepted-yield crew stays fleeing. Pending nerve records carry no
// stamp yet in live play, so they restore unstamped.
function restampDisengageOutcome(state, rec, members) {
  if (rec.yieldState === 'offered') {
    for (const entity of members) markSurrendered(entity, rec, state);
    return;
  }
  if (!rec.disengaged) return;
  if (rec.outcome === 'surrendered' && rec.yieldState !== 'accepted') {
    for (const entity of members) markSurrendered(entity, rec, state);
    return;
  }
  const getEntity = (id) => (id != null && state.entities && state.entities.get ? state.entities.get(id) : null);
  const patrol = getEntity(rec.patrolId) || getEntity(state.playerId);
  for (const entity of members) markFleeing(entity, patrol, rec, state);
  if (rec.yieldState === 'accepted') {
    for (const entity of members) {
      if (entity.data && entity.data.pirateDisengage) entity.data.pirateDisengage.yieldDumped = true;
    }
  }
}

function ensureState(state) {
  if (!state.pirateDisengage || typeof state.pirateDisengage !== 'object') state.pirateDisengage = freshState();
  if (!state.pirateDisengage.squads || typeof state.pirateDisengage.squads !== 'object') state.pirateDisengage.squads = {};
  if (!state.pirateDisengage.baselines || typeof state.pirateDisengage.baselines !== 'object') state.pirateDisengage.baselines = {};
  return state.pirateDisengage;
}

function lawfulPatrols(state) {
  const out = [];
  const list = indexedShipLikeScan(state);
  for (const entity of list) {
    if (!entity || entity.alive === false || (entity.type !== 'ship' && entity.type !== 'drone')) continue;
    const ai = entity.data && entity.data.ai || {};
    const context = String(ai.spawnContext || ai.context || '').toLowerCase();
    const archetype = String(ai.archetype || ai.role || '').toLowerCase();
    if (ai.lawful === true && (context.includes('patrol') || archetype.includes('patrol') || ai.doctrine === 'official')) {
      out.push(entity);
    }
  }
  return out;
}

function combatantSquads(state) {
  const out = new Map();
  const list = indexedShipLikeScan(state);
  for (const entity of list) {
    if (!isActiveCombatant(entity, state)) continue;
    const ai = entity.data && entity.data.ai || {};
    if (ai.pirateDisengaged === true) continue;
    const squadId = String(ai.squadId || ai.encounterId || `entity:${entity.id}`);
    if (!out.has(squadId)) out.set(squadId, []);
    out.get(squadId).push(entity);
  }
  return out;
}

/** The shared "hostile pirate-class hull" predicate (also read by ai/podHunt.js). */
export function isActiveCombatant(entity, state) {
  if (!entity || entity.alive === false || (entity.type !== 'ship' && entity.type !== 'drone')) return false;
  if (entity.id === state.playerId || entity.team === PLAYER_TEAM || entity.team === 2) return false;
  const data = entity.data || {};
  const ai = data.ai || {};
  if (!ai || ai.lawful || ai.passive || moraleExempt(entity)) return false;
  const doctrine = pirateDoctrineForEntity(entity);
  const words = `${ai.doctrine || ''} ${ai.archetype || ''} ${ai.role || ''} ${data.role || ''} ${data.encounterKind || ''}`.toLowerCase();
  const pirate = !!doctrine || words.includes('pirate') || words.includes('raider') || words.includes('scavenger');
  if (pirate) return true;
  const combat = data.combat || {};
  const playerTeam = entityFor(state, state.playerId)?.team ?? PLAYER_TEAM;
  return ai.forcePlayerTarget === true
    || ai.huntPlayer === true
    || combat.targetId === state.playerId
    || combat.lockTarget === state.playerId
    || Array.isArray(ai.hostileTeams) && ai.hostileTeams.includes(playerTeam);
}

function moraleExempt(entity) {
  const data = entity && entity.data || {};
  const ai = data.ai || {};
  if (data.boss?.kind === 'sector' || data.encounterBoss === true
    || data.aceMemory || data.storyTargetId || data.missionTag || data.missionId
    || ai.isBoss === true || ai.fanatic === true || ai.ace === true
    || ai.moraleImmune === true || ai.surrenderImmune === true) return true;
  const authored = [
    ai.archetype, ai.aiArchetype, ai.role, ai.preferredRole, ai.encounterRole,
    ai.spawnContext, ai.encounterKind, ai.engagementTrigger, data.aiArchetype,
    data.role, data.storyTargetRole, data.encounterKind,
  ].filter(Boolean).join(' ').toLowerCase();
  return /(^|[\s_-])(boss|miniboss|fanatic)([\s_-]|$)/.test(authored)
    || authored.includes('named_hunter')
    || authored.includes('ace_return')
    || authored.includes('named_ace');
}

function nearestPatrol(members, patrols) {
  let best = null;
  let bestD2 = Infinity;
  const limit2 = PATROL_RADIUS * PATROL_RADIUS;
  for (const member of members) {
    for (const patrol of patrols) {
      const d2 = dist2(member, patrol);
      if (d2 <= limit2 && d2 < bestD2) {
        bestD2 = d2;
        best = patrol;
      }
    }
  }
  return best;
}

function moraleDecision(members, state, baseline, patrol) {
  const player = entityFor(state, state.playerId);
  // X-02 v4: the Claim Jumper's wing holds its nerve while its raid beat is live — a lawful
  // patrol on glass does not send it home. Its designed exits stay: ≤30% hull or beat done.
  const wingBeat = (m) => m && m.data?.onboardingRaidWing === true
    && state?.onboarding?.raid?.active && !state?.onboarding?.raid?.wingDone;
  if (patrol && !members.every(wingBeat)) return { reason: 'lawful-patrol-nearby', outcome: 'fled', threat: patrol };
  if (badProfitRisk(members, state)) return { reason: 'profit-risk-bad', outcome: 'fled', threat: player };

  const average = averageHullFraction(members);
  // A squadmate physically flung into a helpless spin
  // inside the last few seconds is a morale shock. Healthy crews shrug ONE tumble off; a crew
  // already worn below the retreat-adjacent bar breaks and leaves — routing an enemy by yeeting
  // his wingman is a story, not a kill. Deterministic (no RNG); relentless narrative combatants
  // keep their authored contract.
  if (!members.some(isRelentlessNarrativeCombatant)
    && average <= TUMBLE_RETREAT_HULL_FRACTION && squadTumbledRecently(members, state)) {
    return { reason: 'massline-tumbled', outcome: 'fled', threat: player };
  }
  // Authored vendettas retain their distinct dramatic contract. Explicit boss/ace/fanatic cases
  // are already filtered by moraleExempt; this narrower exception preserves the existing hunter
  // behavior without making every ordinary hostile suicidal.
  const relentless = members.some(isRelentlessNarrativeCombatant);
  if (!relentless && average <= SURRENDER_HULL_FRACTION) {
    return { reason: 'damage-critical', outcome: 'surrendered', threat: player };
  }
  if (!relentless && average <= DAMAGE_RETREAT_HULL_FRACTION) {
    return { reason: 'damage-retreat', outcome: 'fled', threat: player };
  }
  if (baseline > 1
    && members.length / baseline <= WING_LOSS_LIVE_RATIO
    && average <= WING_LOSS_HULL_FRACTION) {
    const outcome = average <= SURRENDER_HULL_FRACTION ? 'surrendered' : 'fled';
    return { reason: 'wing-loss', outcome, threat: player };
  }
  return null;
}

function dist2(a, b) {
  const dx = (a.pos && a.pos.x || 0) - (b.pos && b.pos.x || 0);
  const dz = (a.pos && a.pos.z || 0) - (b.pos && b.pos.z || 0);
  return dx * dx + dz * dz;
}

// True when any squadmate carries a fresh tumble stamp (written by systems/tumbleStates.js at
// tumble entry; durable past recovery so the shock window outlives the spin itself).
function squadTumbledRecently(members, state) {
  const now = state.simTime || 0;
  for (const m of members) {
    const at = m && m.data && m.data.tumbledAt;
    if (Number.isFinite(at) && now - at <= TUMBLE_MORALE_WINDOW_S) return true;
  }
  return false;
}

// The wing that ran from the pilot keeps its face: the leader is remembered on the moral
// ledger as a spared escape, so the return encounter can bring that named crew back —
// grateful or armed, the seed's own roll — and the band's hails and news desk can say the
// name. Only a flight FROM the pilot records (a patrol that merely scared them off is not
// the pilot's mercy). Deterministic id per squad: a wing that breaks off twice is still
// one account, and rememberMoralDebt's dedupe never double-counts the mercy.
function rememberFledWing(state, rec, members, threat, now) {
  if (!threat || threat.id !== state.playerId || !members.length) return null;
  const leader = members[0];
  const seed = state.meta && state.meta.seed;
  const roll = hash32(seed == null ? 0 : seed, rec.squadId, 'fled-wing-name');
  const name = `${FRONTIER_FIRST_NAMES[roll % FRONTIER_FIRST_NAMES.length]} `
    + `${FRONTIER_LAST_NAMES[(roll >>> 9) % FRONTIER_LAST_NAMES.length]}`;
  return rememberMoralDebt(state, {
    id: `wing:${rec.squadId}`,
    name,
    cause: 'spared_escape',
    factionId: leader.factionId || 'faction_reach',
    archetype: 'pirate_squad',
    t: now,
    source: 'pirateDisengage:fled',
    witness: { kind: 'crew', source: 'pirateDisengage:fled' },
  });
}

function markFleeing(entity, patrol, rec, state) {
  const data = entity.data || (entity.data = {});
  const ai = data.ai || (data.ai = {});
  ai.fsm = 'flee';
  ai.passive = true;
  ai.forcePlayerTarget = false;
  ai.huntPlayer = false;
  ai.pirateDisengaged = true;
  ai.disengageUntil = rec.until;
  ai.engagementTrigger = 'risk_disengage';
  ai.roe = RulesOfEngagement.HOLD_FIRE;
  ai.activity = normalizeActivity({
    kind: ActivityKind.FLEE,
    reason: `pirate_disengage:${rec.reason}`,
    anchor: entity.pos,
    leashRadius: PATROL_RADIUS * 2,
    startedTick: state.tick | 0,
    targetId: null,
  });
  if (rec.reason === 'profit-risk-bad') ai.motiveSatisfied = true;
  if (Array.isArray(ai.hostileTeams)) ai.hostileTeams = ai.hostileTeams.filter((team) => team !== PLAYER_TEAM);
  const combat = data.combat || (data.combat = {});
  if (combat.targetId === state.playerId) combat.targetId = null;
  if (combat.lockTarget === state.playerId) combat.lockTarget = null;
  const intent = data.intent || (data.intent = {});
  intent.fire = false;
  intent.fireGroup = null;
  const away = fleeVector(entity, patrol);
  intent.moveX = away.x;
  intent.moveZ = away.z;
  data.pirateDisengage = {
    squadId: rec.squadId,
    patrolId: rec.patrolId,
    phase: 'flee',
    reason: rec.reason,
    until: rec.until,
  };
}

function markSurrendered(entity, rec, state) {
  const data = entity.data || (entity.data = {});
  const ai = data.ai || (data.ai = {});
  ai.fsm = 'surrender';
  ai.passive = true;
  ai.forcePlayerTarget = false;
  ai.huntPlayer = false;
  ai.pirateDisengaged = true;
  ai.disengageUntil = rec.until;
  ai.motiveSatisfied = true;
  ai.engagementTrigger = 'combat_surrender';
  ai.roe = RulesOfEngagement.HOLD_FIRE;
  ai.activity = normalizeActivity({
    kind: ActivityKind.DISENGAGE,
    reason: `combat_surrender:${rec.reason}`,
    anchor: entity.pos,
    leashRadius: 0,
    startedTick: state.tick | 0,
    targetId: null,
  });
  if (Array.isArray(ai.hostileTeams)) ai.hostileTeams = ai.hostileTeams.filter((team) => team !== PLAYER_TEAM);
  const combat = data.combat || (data.combat = {});
  combat.targetId = null;
  combat.lockTarget = null;
  const intent = data.intent || (data.intent = {});
  intent.fire = false;
  intent.fireGroup = null;
  intent.moveX = 0;
  intent.moveZ = 0;
  intent.boost = false;
  data.pirateDisengage = {
    squadId: rec.squadId,
    patrolId: rec.patrolId,
    phase: 'surrender',
    reason: rec.reason,
    until: rec.until,
  };
}

function badProfitRisk(members, state) {
  if (!members.length || !members.every(isProfitMotivated)) return false;
  const player = entityFor(state, state.playerId);
  if (!player || player.alive === false || hullFraction(player) < 0.35) return false;
  const average = members.reduce((sum, entity) => sum + hullFraction(entity), 0) / members.length;
  return average <= 0.38;
}

function isProfitMotivated(entity) {
  const ai = entity && entity.data && entity.data.ai || {};
  return ai.motive === 'cargo_extortion' || ai.motive === 'toll_collection';
}

function isRelentlessNarrativeCombatant(entity) {
  const ai = entity && entity.data && entity.data.ai || {};
  return ai.motive === 'personal_vendetta';
}

function averageHullFraction(members) {
  return members.length
    ? members.reduce((sum, entity) => sum + hullFraction(entity), 0) / members.length
    : 1;
}

function hullFraction(entity) {
  const max = Math.max(1, Number(entity && entity.hullMax) || 1);
  return Math.max(0, Math.min(1, (Number(entity && entity.hull) || 0) / max));
}

function entityFor(state, id) {
  return id == null || !state.entities || typeof state.entities.get !== 'function'
    ? null
    : state.entities.get(id) || null;
}

function fleeVector(entity, patrol) {
  const dx = (entity.pos && entity.pos.x || 0) - (patrol && patrol.pos && patrol.pos.x || 0);
  const dz = (entity.pos && entity.pos.z || 0) - (patrol && patrol.pos && patrol.pos.z || 0);
  const len = Math.hypot(dx, dz) || 1;
  return { x: dx / len, z: dz / len };
}

function decisionBark(rec, entity, seed) {
  if (rec.outcome === 'surrendered') return 'Weapons cold. We yield.';
  if (rec.reason === 'damage-retreat') return "Drive's failing. Breaking off.";
  if (rec.reason === 'wing-loss') return "Wing broken. We're pulling out.";
  const factionId = entity && entity.factionId || 'faction_reach';
  return barkFor(factionId, 'flee', hash32(seed == null ? 0 : seed, rec.squadId, 'pirateDisengageFlee'));
}

export function isPirateDisengaged(entity) {
  const data = entity?.data;
  if (!data) return false;
  const ai = data.ai;
  if (ai?.pirateDisengaged === true || ai?.fsm === 'surrender') return true;
  const pd = data.pirateDisengage;
  if (pd && (pd.phase === 'flee' || pd.phase === 'surrender')) return true;
  // Wing morale temporarily orders the surviving pack to flee when its leader dies.
  // They remain hostile on the scope and resume pursuit when the scatter expires.
  return ai?.fsm === 'flee' && !(data.runCohort === 'survival' && data.morale === 'scattered');
}

export default pirateDisengage;
