import { ENEMY_MIND_PROFILES, ENEMY_MIND_TUNING, resolveEnemyMindTuning } from '../../data/enemyMindTuning.js';
import { enemyMindArchetypeFor, ENEMY_MIND_ARCHETYPES } from '../../data/enemies.js';
import { boundedGoal, cleanCopy, compare, keyFor, point, unitValue } from './math.js';
import { authorityFor, hearPeers, observePilot } from './observation.js';
import { advancePlan, choosePlan, makePlan, steerPlan, updateMorale } from './decision.js';
import { hashUnit } from '../contracts.js';
import { SIM_DT } from '../../core/clock.js';

export const ENEMY_MIND_STATE_VERSION = 1;
const TRAITS = Object.freeze(['courage', 'discipline', 'loyalty', 'cunning', 'aggression', 'patience']);
const EPS = 1e-9;

function pilotTraits(profile, overrides, variation) {
  const traits = {};
  for (const key of TRAITS) {
    const sample = variation(); // a stable slot per trait, including authored traits
    traits[key] = unitValue(overrides?.[key] ?? (profile[key] + (sample - 0.5) * 0.28));
  }
  return traits;
}

const ROW_PERIOD = Math.round(ENEMY_MIND_TUNING.thinkInterval / SIM_DT);

// Pack pilots use the same personality profiles and plan solver, without enrolling
// a second observation service or consuming the world's random sequence.
export function createPackPilot(seed, id, arch, tick, slot) {
  const archetype = enemyMindArchetypeFor(arch.doctrineId);
  const profile = archetype?.traits ?? ENEMY_MIND_PROFILES.crew;
  let index = 0;
  const traits = pilotTraits(profile, null, () => hashUnit(seed, id, index++));
  const initiative = hashUnit(seed, id, index);
  const target = { pos: {}, vel: {} };
  return {
    id, key: keyFor(id), traits, initiative, side: initiative < 0.5 ? -1 : 1,
    tuning: archetype ? { ...ENEMY_MIND_TUNING, ...archetype.weights } : ENEMY_MIND_TUNING,
    nextTick: tick + slot % ROW_PERIOD, lastTick: tick, lastHull: 1, fear: 0, shock: 0,
    plan: null, planSerial: 0, baitReadyAt: 0, order: null,
    obs: { id, friends: [], target, known: target, authority: 'combat', heat: 0,
      preferredRange: arch.ringWU ?? ENEMY_MIND_TUNING.preferredRange },
    report: { pos: {} }, prior: { pos: {} },
  };
}

// One radio packet in flight and one delivered. Peers read only reports from
// their own formation, never another pilot's live intent or an enemy through cloak.
export function planPackPilot(row, head, player, tick, distance) {
  const mind = row.mind, { obs, tuning } = mind;
  const e = row.entity;
  const dt = (tick - mind.lastTick) * SIM_DT;
  const now = tick * SIM_DT;
  mind.lastTick = tick;
  mind.nextTick = tick + ROW_PERIOD;
  obs.pos = e.pos;
  obs.hull = e.hullMax > 0 ? unitValue(e.hull / e.hullMax) : 1;
  obs.energy = e.capMax > 0 ? unitValue(e.cap / e.capMax) : 1;
  obs.range = distance;
  obs.incoming = tick < row.dodgeUntil ? 1 : 0;
  obs.validUntil = now + tuning.maxSensorAge;
  const target = obs.target;
  target.id = player.id;
  target.targetId = player.data?.combat?.targetId;
  target.pos.x = player.pos.x; target.pos.z = player.pos.z;
  target.vel.x = player.vel?.x || 0; target.vel.z = player.vel?.z || 0;
  obs.targeted = target.targetId === row.id;
  const peers = obs.friends;
  peers.length = 0;
  let reads = 0;
  for (let peer = head; peer && reads++ <= tuning.maxPeers && peers.length < tuning.maxPeers; peer = peer.nextPeer) {
    if (peer === row || !peer.mind || peer.entity.team !== e.team) continue;
    const { report, prior } = peer.mind;
    const msg = report.readyAt <= now ? report : prior;
    if (msg.wing !== row.wing || !(msg.readyAt <= now && now <= msg.expiresAt)) continue;
    const dx = msg.pos.x - e.pos.x, dz = msg.pos.z - e.pos.z;
    if (dx * dx + dz * dz <= tuning.radioRange * tuning.radioRange) peers.push(msg);
  }
  obs.casualties = 0;
  const hit = Math.max(0, mind.lastHull - obs.hull);
  mind.shock = unitValue(mind.shock - tuning.shockDecay * dt + hit * tuning.hitShock);
  mind.lastHull = obs.hull;
  updateMorale(mind, obs, peers, dt, tuning);
  let choice = choosePlan(mind, obs, peers, now, tuning);
  // A damaged straggler cannot keep calling escorts over to cover a retreat
  // it has already finished. The same latch governs steering and radio.
  if (e.data.ai.woundedFallbackSpent && tick >= row.woundedFallbackUntil
      && (choice.verb === 'withdraw' || choice.verb === 'panic')) {
    choice = { verb: 'press', score: 1, reason: 'fallback_complete' };
  }
  const old = mind.plan;
  if (!old || old.verb !== choice.verb || old.chargeId !== (choice.charge?.id ?? null)
      || old.targetId !== player.id || now >= old.endsAt) {
    mind.plan = makePlan(mind, choice, obs, peers, now, tuning);
  }
  advancePlan(mind, obs, now, tuning);
  mind.order = steerPlan(mind, obs, peers, now, tuning);
  if (!head) return;
  const msg = mind.prior;
  mind.prior = mind.report;
  mind.report = msg;
  msg.id = row.id; msg.key = mind.key; msg.wing = row.wing;
  msg.targetId = target.id; msg.chargeId = mind.plan.chargeId;
  msg.verb = mind.plan.verb; msg.phase = mind.plan.phase;
  msg.pos.x = e.pos.x; msg.pos.z = e.pos.z;
  msg.hull = obs.hull;
  msg.bid = mind.initiative;
  msg.readyAt = now + tuning.radioLatency;
  msg.expiresAt = now + tuning.radioTTL;
}

// DUST P6 (BS-7): the authored doctrine-keyed archetype table (src/data/enemies.js) must fail
// loudly at import — a misspelled trait or verb weight silently ships an untunable mind.
(function validateEnemyMindArchetypes() {
  for (const [doctrineId, archetype] of Object.entries(ENEMY_MIND_ARCHETYPES)) {
    const traits = archetype && archetype.traits;
    if (!traits) throw new TypeError(`Enemy Mind archetype ${doctrineId} requires traits`);
    for (const [key, value] of Object.entries(traits)) {
      if (!TRAITS.includes(key)) throw new TypeError(`Unknown Enemy Mind trait on ${doctrineId}: ${key}`);
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError(`Trait ${key} on ${doctrineId} must be in [0,1]`);
    }
    const weights = archetype.weights || {};
    for (const [key, value] of Object.entries(weights)) {
      if (!(key in ENEMY_MIND_TUNING)) throw new TypeError(`Unknown Enemy Mind verb weight on ${doctrineId}: ${key}`);
      if (!Number.isFinite(value) || value < 0) throw new RangeError(`Invalid Enemy Mind verb weight on ${doctrineId}: ${key}`);
    }
    resolveEnemyMindTuning(weights); // full tuning-shape validation, same rules as the constructor
  }
})();

export function createEnemyMindState() {
  return { version: ENEMY_MIND_STATE_VERSION, lastTime: null, lastTick: -1, cursorKey: null,
    pilots: {}, signals: [], pending: [], events: [], eventSequence: 0, stats: {} };
}

/**
 * Serializable state is caller-owned (production: state.enemyMind). This object owns only tuning.
 * All stochastic draws are from the supplied state.rng, seven per newly admitted pilot, in
 * canonical ID order. Decision frequency, radio traffic and diagnostics never consume RNG.
 */
export class EnemyMindRuntime {
  constructor({ tuning = {}, profile = 'crew', profilesByDoctrine = {}, traitsByEntity = {} } = {}) {
    this.tuning = resolveEnemyMindTuning(tuning);
    if (!ENEMY_MIND_PROFILES[profile]) throw new TypeError(`Unknown Enemy Mind profile: ${profile}`);
    this.profile = profile;
    this.profilesByDoctrine = { ...profilesByDoctrine };
    this.traitsByEntity = { ...traitsByEntity };
    for (const value of Object.values(this.profilesByDoctrine)) {
      if (!ENEMY_MIND_PROFILES[value]) throw new TypeError(`Unknown Enemy Mind profile: ${value}`);
    }
    for (const traits of Object.values(this.traitsByEntity)) {
      for (const [key, value] of Object.entries(traits)) {
        if (!TRAITS.includes(key)) throw new TypeError(`Unknown Enemy Mind trait: ${key}`);
        if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError(`Trait ${key} must be in [0,1]`);
      }
    }
  }

  step({ memory, rng, simTime, tick, roster, perceptionsByEntity, directivesByEntity }) {
    assertState(memory);
    if (typeof rng !== 'function') throw new TypeError('Enemy Mind requires state.rng()');
    if (!Number.isFinite(simTime) || simTime < 0) throw new RangeError('Enemy Mind requires nonnegative state.simTime');
    if (!Number.isInteger(tick) || tick < 0) throw new RangeError('Enemy Mind requires a nonnegative simulation tick');
    if (memory.lastTime != null && (simTime < memory.lastTime - EPS || tick < memory.lastTick)) throw new RangeError('Enemy Mind clock moved backwards; restore its snapshot with the world');
    if (tick === memory.lastTick) {
      if (simTime !== memory.lastTime) throw new RangeError('Same tick with a different simulation time');
      return cachedOutput(memory);
    }
    if (!Array.isArray(roster) || !(perceptionsByEntity instanceof Map) || !(directivesByEntity instanceof Map)) throw new TypeError('Enemy Mind requires roster and perception/directive Maps');
    const tuning = this.tuning;
    const stats = { pilots: 0, overflow: 0, thinks: 0, reflexes: 0, contactReads: 0, contactsTruncated: 0,
      radioReads: 0, signalsSent: 0, rngDraws: 0, maxThinkAge: 0, decisionsChanged: 0 };
    const dt = memory.lastTime == null ? 0 : Math.max(0, simTime - memory.lastTime);
    // The canonical roster doubles as this turn's workspace. Only record belongs to the save.
    const byKey = new Map();
    const entries = canonicalEntries(roster, byKey);
    deliverRadio(memory, simTime, tuning, byKey);
    // Preserve the radio's original bounded prefix and delivery order. A pilot
    // can only hear its own flight, so partition that prefix once per update.
    const bySquad = new Map();
    const end = Math.min(memory.signals.length, tuning.maxRadioReads);
    for (let i = 0; i < end; i++) {
      const signal = memory.signals[i];
      let group = bySquad.get(signal.squadKey);
      if (!group) bySquad.set(signal.squadKey, group = []);
      group.push(signal);
    }
    const active = [];
    for (const entry of entries) {
      const perception = perceptionsByEntity.get(entry.member.id);
      const directive = directivesByEntity.get(entry.member.id);
      const authority = authorityFor(entry.member, perception, directive);
      if (authority === 'none' || authority === 'reserved') {
        const previous = memory.pilots[entry.key];
        if (previous) { previous.output = null; previous.plan = null; }
        continue;
      }
      if (active.length >= tuning.maxPilots) {
        stats.overflow++;
        if (memory.pilots[entry.key]) memory.pilots[entry.key].output = null;
        continue;
      }
      let record = memory.pilots[entry.key];
      if (!record || record.squadKey !== entry.squadKey) {
        record = this._admit(entry, rng, simTime, stats, record);
        memory.pilots[entry.key] = record;
      }
      active.push(entry);
      entry.record = record;
      const obs = observePilot(record, entry.member, perception, directive, simTime, tick, tuning, stats, authority, entry.solo);
      entry.obs = obs;
      const signals = bySquad.get(record.squadKey);
      const peers = signals ? hearPeers(record, obs, signals, simTime, tuning, stats) : [];
      entry.peers = peers;
      updateMorale(record, obs, peers, dt, record.tuning || tuning);
      record.output = null;
    }
    stats.pilots = active.length;
    // Bound dormant personality retention as well as active cognition. Active records win.
    let retained = active.length;
    for (const key of Object.keys(memory.pilots).sort(compare)) {
      const entry = byKey.get(key);
      if (entry?.record) continue;
      if (!entry || retained >= tuning.maxPilots) delete memory.pilots[key];
      else retained++;
    }

    // O(N) emergency/freshness lane runs independently of the bounded utility-planning queue.
    // Cold-start excess pilots coast safely until serviced; they do not get free attacks.
    for (const entry of active) {
      const { record, obs, peers } = entry;
      const old = record.plan;
      let forced = null;
      if (obs.disabled) forced = { verb: 'regroup', score: 2, reason: 'drive_unavailable' };
      else if (obs.authority === 'retreat' || obs.hull <= tuning.criticalHull) forced = { verb: 'withdraw', score: 2, reason: obs.authority === 'retreat' ? 'retreat_order' : 'critical_hull' };
      else if (record.fear >= tuning.panicFear && record.traits.discipline < 0.46) forced = { verb: 'panic', score: 1.8, reason: 'discipline_broken' };
      else if (!obs.target && old && old.verb !== 'withdraw' && old.verb !== 'panic' && old.verb !== 'regroup') forced = { verb: 'regroup', score: 1.4, reason: 'contact_not_current' };
      if (forced && (!old || old.verb !== forced.verb || old.targetId !== (obs.known?.id ?? null))) {
        this._commit(memory, record, forced, obs, peers, simTime, tick, stats);
        stats.reflexes++;
      }
      if (forced) {
        entry.reflex = true;
        record.lastThinkAt = simTime;
        record.nextThinkAt = simTime + tuning.thinkInterval;
      }
      if (advancePlan(record, obs, simTime, record.tuning || tuning)) {
        emitFact(memory, tuning, 'phase', record, simTime, tick, { reason: record.plan.reason });
      }
    }
    // Round-robin by stable key, saved with the world. A hot pilot cannot starve the last ship.
    const start = nextIndex(active, memory.cursorKey);
    for (let offset = 0; offset < active.length && stats.thinks < tuning.maxThinksPerUpdate; offset++) {
      const { record, obs, peers, reflex } = active[(start + offset) % active.length];
      if (reflex || simTime + EPS < record.nextThinkAt) continue;
      const choice = choosePlan(record, obs, peers, simTime, record.tuning || tuning);
      const plan = record.plan;
      const changed = !plan || plan.verb !== choice.verb || plan.targetId !== (obs.known?.id ?? null)
        || plan.chargeId !== (choice.charge?.id ?? null) || simTime + EPS >= plan.endsAt;
      if (changed) this._commit(memory, record, choice, obs, peers, simTime, tick, stats);
      else if (choice.reason === 'overcommitted_under_pressure' && plan.reason !== choice.reason) {
        plan.reason = choice.reason;
        emitFact(memory, tuning, 'mistake', record, simTime, tick, { reason: choice.reason });
      }
      record.lastThinkAt = simTime;
      record.nextThinkAt = simTime + tuning.thinkInterval;
      memory.cursorKey = record.key;
      stats.thinks++;
    }

    const outputs = new Map();
    for (const entry of active) {
      const { record, obs, peers } = entry;
      const output = steerPlan(record, obs, peers, simTime, record.tuning || tuning) || coldStartOutput(record, obs, simTime, tuning);
      output.goal = boundedGoal(output.goal, obs.pos, tuning.maxGoalDistance);
      output.tick = tick;
      Object.freeze(output.goal);
      Object.freeze(output);
      record.output = output;
      stats.maxThinkAge = Math.max(stats.maxThinkAge, simTime - (record.lastThinkAt ?? record.admittedAt));
      outputs.set(record.id, output);
      if (record.plan && simTime + EPS >= record.nextSignalAt) {
        entry.posting = true;
        postSignal(memory, record, obs, simTime, tuning);
        record.nextSignalAt = simTime + tuning.signalInterval;
        stats.signalsSent++;
      }
    }
    // Keep the first packet in flight and supersede only the newest successor on a repost.
    // One stable compaction preserves the order of both the old queue and this turn's sends.
    memory.pending = memory.pending.filter((signal) => {
      const sender = byKey.get(signal.key);
      return sender.record && !(sender.posting && sender.successor === signal);
    });
    memory.lastTime = simTime;
    memory.lastTick = tick;
    memory.stats = stats;
    return outputs;
  }

  _admit(entry, rng, now, stats, previous = null) {
    // Reassignment keeps the same pilot personality and consumes no additional world RNG.
    let traits = previous?.traits;
    let initiative = previous?.initiative;
    let side = previous?.side;
    // DUST P6: the authored archetype table outranks the constructor's doctrine→profile mapping
    // for the doctrines it names (the data layer owns per-archetype personality); everything
    // else keeps the constructor resolution. Verb weights ride the record, never the shared
    // runtime tuning, so two archetypes in one squad cannot leak weights into each other.
    const archetype = enemyMindArchetypeFor(entry.member.combatDoctrineId);
    const tuning = archetype ? Object.freeze({ ...this.tuning, ...archetype.weights }) : this.tuning;
    if (!traits) {
      const profileName = archetype ? null : (this.profilesByDoctrine[entry.member.combatDoctrineId] || this.profile);
      const profile = archetype ? archetype.traits : ENEMY_MIND_PROFILES[profileName];
      const overrides = this.traitsByEntity[entry.key] || this.traitsByEntity[String(entry.member.id)] || {};
      traits = pilotTraits(profile, overrides, () => draw(rng));
      initiative = draw(rng);
      side = initiative < 0.5 ? -1 : 1;
      stats.rngDraws += 7;
    }
    return {
      key: entry.key, id: entry.member.id, squadKey: entry.squadKey, squadId: entry.squadId,
      traits, initiative, side, admittedAt: now, fear: previous?.fear || 0, shock: 0, support: 0,
      lastHull: previous?.lastHull ?? 1, observedAt: null, frameTick: null, frameAt: null,
      lastTarget: null, contactCursor: 0, targetSlot: null, plan: null, planSerial: previous?.planSerial || 0, scores: [], output: null,
      baitReadyAt: now, nextThinkAt: now, lastThinkAt: null, nextSignalAt: now,
      tuning,
    };
  }

  _commit(memory, record, choice, obs, peers, now, tick, stats) {
    record.plan = makePlan(record, choice, obs, peers, now, record.tuning || this.tuning);
    emitFact(memory, this.tuning, 'decision', record, now, tick, { reason: choice.reason });
    if (choice.read) emitFact(memory, this.tuning, 'pursuit_read', record, now, tick,
      { chargeId: choice.read.peer.id, alignment: choice.read.alignment, observedSpeed: choice.read.speed });
    stats.decisionsChanged++;
  }

  inspect(memory, entityId = null) {
    assertState(memory);
    return cleanCopy(entityId == null ? memory : memory.pilots[keyFor(entityId)] || null);
  }

  forget(memory, entityId) {
    assertState(memory);
    const key = keyFor(entityId);
    delete memory.pilots[key];
    memory.pending = memory.pending.filter((signal) => signal.key !== key);
    // Leave delivered reports to expire: other pilots have not necessarily seen the loss.
  }
}

function assertState(memory) {
  if (!memory || memory.version !== ENEMY_MIND_STATE_VERSION || !memory.pilots
    || !Array.isArray(memory.signals) || !Array.isArray(memory.pending) || !Array.isArray(memory.events)) {
    throw new TypeError('Invalid Enemy Mind snapshot (expected version 1)');
  }
}
function draw(rng) {
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError('state.rng() must return [0,1)');
  return value;
}
function canonicalEntries(roster, byKey) {
  const entries = [];
  for (const squad of roster) {
    const squadKey = keyFor(squad.id);
    if (!Array.isArray(squad.members)) throw new TypeError('Squad members must be an array');
    for (const member of squad.members) {
      const key = keyFor(member.id);
      if (byKey.has(key)) throw new Error(`Duplicate Enemy Mind member ${key}`);
      const entry = { key, squadKey, squadId: squad.id, member, solo: squad.members.length === 1, record: null, obs: null, peers: null,
        reflex: false, inFlight: false, successor: null, posting: false };
      byKey.set(key, entry);
      entries.push(entry);
    }
  }
  return entries.sort((a, b) => compare(a.key, b.key));
}
function nextIndex(records, cursorKey) {
  if (!cursorKey) return 0;
  const index = records.findIndex((record) => compare(record.key, cursorKey) > 0);
  return index < 0 ? 0 : index;
}
function deliverRadio(memory, now, tuning, byKey) {
  // Removal stops a mind, but its already-delivered report lives until TTL. No death oracle.
  const latest = new Map();
  for (const signal of memory.signals) if (signal.expiresAt >= now) latest.set(signal.key, signal);
  const pending = [];
  for (const signal of memory.pending) {
    const sender = byKey.get(signal.key);
    if (!sender) continue;
    if (signal.deliverAt <= now + EPS) {
      if (signal.expiresAt >= now && (!latest.has(signal.key) || latest.get(signal.key).sentAt <= signal.sentAt)) latest.set(signal.key, signal);
    } else {
      if (sender.inFlight) sender.successor = signal;
      sender.inFlight = true;
      pending.push(signal);
    }
  }
  // Churn cannot create an unbounded afterlife of radio messages. Keep newest reports,
  // then canonicalize scan order; truncation is conservative under extreme fleet sizes.
  const signals = [...latest.values()];
  if (signals.length > tuning.maxPilots) {
    signals.sort((a, b) => b.sentAt - a.sentAt || compare(a.key, b.key));
    signals.length = tuning.maxPilots;
  }
  memory.signals = signals.sort((a, b) => compare(a.key, b.key));
  memory.pending = pending;
}
function postSignal(memory, record, obs, now, tuning) {
  memory.pending.push({
    key: record.key, id: record.id, squadKey: record.squadKey, squadId: record.squadId,
    team: obs.team, pos: point(obs.pos), vel: point(obs.vel), hull: obs.hull,
    verb: record.plan.verb, phase: record.plan.phase, chargeId: record.plan.chargeId,
    targetId: record.plan.targetId, bid: record.initiative,
    sentAt: now, deliverAt: now + tuning.radioLatency, expiresAt: now + tuning.radioTTL,
  });
}
function emitFact(memory, tuning, kind, record, now, tick, details) {
  const event = { sequence: ++memory.eventSequence, kind, simTime: now, tick,
    entityId: record.id, squadId: record.squadId, serial: record.plan.serial,
    targetId: record.plan.targetId, chargeId: record.plan.chargeId, startedAt: record.plan.startedAt,
    verb: record.plan.verb, phase: record.plan.phase, fear: record.fear, ...details };
  memory.events.push(event);
  if (memory.events.length > tuning.maxEvents) memory.events.splice(0, memory.events.length - tuning.maxEvents);
}
function cachedOutput(memory) {
  const outputs = new Map();
  for (const key of Object.keys(memory.pilots).sort(compare)) {
    const record = memory.pilots[key];
    if (record.output) outputs.set(record.id, record.output);
  }
  return outputs;
}
function coldStartOutput(record, obs, now, tuning) {
  return { entityId: record.id, serial: 0, verb: 'regroup', phase: 'awaiting_think',
    reason: 'bounded_planning_queue', targetId: null, chargeId: null, goal: point(obs.pos),
    maneuverKind: 'formation', faceTarget: false, ownManeuver: true, fireAllowed: false,
    emergency: false, fear: record.fear, confidence: 0, startedAt: now, phaseAt: now,
    tellUntil: now, validUntil: now + tuning.maxSensorAge };
}
