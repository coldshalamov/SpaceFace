// SG-06 planning memory only. Ports, native objects, entity objects, traces and scratch caches
// never cross this boundary. The owning system rebuilds those against the restored GameState.
import { occupantGenerationOf } from '../core/entity.js';
import { stableId } from './contracts.js';
import { boundFighterRows, captureFighterRows, restoredFighterRows, restoreHeldOrders } from './core/save.js';

const VERSION = 2;
const MAX_ACTORS = 256;
const MAX_CONTACTS = 256;
const MAX_ITEMS = 4096;
const MAX_NODES = 100000;
const MAX_BYTES = 1024 * 1024;
const COMPONENTS = Object.freeze({
  commander: ['squads', 'acceptedLeaderGeneration'],
  executor: ['byEntity'],
  maneuver: ['byEntity'],
  combatDoctrine: ['byEntity'],
});
const HELD_FIELDS = ['memberCursor', 'lastTick', 'lastResult', 'lastDecisionByEntity', 'entitySquad'];
const MEMORY_FIELDS = ['self', 'contacts', 'events', 'tick', 'revision'];
const FRAME_FIELDS = ['frames', 'byEntity', 'lastTick'];
const COHORT_FIELDS = ['cohorts', 'byEntity', 'lastTick'];
const CADENCE_FIELDS = ['lastDecisionTick', 'lastOwnershipRefreshTick', 'lastManeuverRequests', 'bodyLaunches'];
// These are actual sensor, directive, formation and maneuver identity fields. Labels, reason
// strings, action IDs, squad IDs, role names and other arbitrary strings are never rewritten.
const ID_FIELDS = new Set(['id', 'entityId', 'actorId', 'memberId', 'playerId', 'targetId',
  'custodyTargetId', 'maneuverTargetId', 'directiveTargetId',
  'focusTargetId', 'ownerId', 'leaderId', 'anchorLeaderId', 'coverId', 'sourceId', 'obstacleId']);

function referencesInvalidTarget(decision, invalid) {
  const directive = decision.directive || decision;
  return [decision.action?.targetId, decision.combatDoctrine?.targetId, decision.enemyMind?.targetId,
    directive.focusTargetId, directive.objective?.targetId,
    directive.formation?.coverId, directive.formation?.anchorLeaderId].some((id) => invalid.has(id));
}

// Prune in the SAVED identity space. A rejected saved id may already be a valid different
// actor's new id, so it must never be compared to rebased identities or forgotten afterward.
function pruneSourceIdentities(runtime, invalid, bindings) {
  const stale = new Set();
  // Pack pilots borrow a sensor frame and never enter squad memory. Validate their persistent
  // phase against the same physical receipts, before a reused id can acquire another hull's run.
  for (const [id, record] of runtime.components.combatDoctrine.byEntity) {
    if (record.entityId !== id || invalid.has(id) || !bindings.has(id)
      || (record.targetId != null && !bindings.has(record.targetId))
      || (record.custodyTargetId != null && !bindings.has(record.custodyTargetId))) stale.add(id);
  }
  for (const [id, row] of runtime.memory) {
    if (invalid.has(id) || row.self?.occupantGeneration != null
      && row.self.occupantGeneration !== bindings.get(id)?.savedGeneration
      || [...row.contacts.values()].some((contact) =>
      [contact.id, contact.targetId, contact.ownerId].some((target) => invalid.has(target)))) stale.add(id);
  }
  for (const decision of [...runtime.held.lastDecisionByEntity.values(), ...runtime.held.lastResult.decisions]) {
    if (invalid.has(decision.entityId) || referencesInvalidTarget(decision, invalid)
      || [decision.action?.targetId, decision.combatDoctrine?.targetId, decision.directive?.objective?.targetId]
        .some(id => id != null && !bindings.has(id))) stale.add(decision.entityId);
  }
  runtime.memory = runtime.memory.filter(([id]) => !stale.has(id));
  runtime.perceptionTicks = runtime.perceptionTicks.filter(([id]) => !stale.has(id));
  runtime.held.lastResult.decisions = runtime.held.lastResult.decisions.filter((row) => !stale.has(row.entityId));
  for (const key of ['lastDecisionByEntity', 'entitySquad']) for (const id of stale) runtime.held[key].delete(id);
  for (const key of ['executor', 'maneuver', 'combatDoctrine']) for (const id of stale) runtime.components[key].byEntity.delete(id);
  // Earlier v1/v2 saves carried a derived signature per valid squad. Its
  // absence marked an invalidated order. Never compare its embedded old ids
  // to the new physical bindings. Current saves keep only commander rows.
  const legacy = runtime.held.squadSignatures;
  delete runtime.held.squadSignatures;
  for (const [id, row] of runtime.components.commander.squads) {
    if ((legacy instanceof Map && !legacy.has(id)) || !row.members.length
        || row.members.some(member => stale.has(member.id) || invalid.has(member.id))) {
      runtime.components.commander.squads.delete(id);
      continue;
    }
    if (invalid.has(row.focusTargetId)) { row.focusTargetId = null; row.focusSinceTick = -Infinity; }
    for (const field of ['roles', 'lastAssignedTargets', 'laneRelief', 'breakUntil', 'breakReason', 'lastDirectives']) {
      for (const [actor, value] of row[field] || []) {
        if (invalid.has(actor) || field === 'lastAssignedTargets' && invalid.has(value)
          || field === 'lastDirectives' && referencesInvalidTarget(value, invalid)) row[field].delete(actor);
      }
    }
  }
  for (const leaders of runtime.components.commander.acceptedLeaderGeneration.values()) for (const id of invalid) leaders.delete(id);
  for (const key of ['frames', 'cohorts']) {
    const component = runtime[key];
    if (!component) continue;
    for (const id of stale) component.byEntity.delete(id);
    const frames = component.frames || component.cohorts;
    for (const [id, frame] of frames) {
      if (invalid.has(frame.lastTarget?.id)) { frames.delete(id); continue; }
      if (frame.members instanceof Map) for (const actor of invalid) frame.members.delete(actor);
    }
  }
  runtime.cadence.lastManeuverRequests = runtime.cadence.lastManeuverRequests.filter((row) => !stale.has(row.entityId));
  for (const id of invalid) runtime.cadence.bodyLaunches.delete(id);
  if (stale.size) runtime.cadence.lastDecisionTick = -Infinity;
}

function rebindData(value, bindings) {
  if (value instanceof Map) return new Map([...value].map(([key, item]) =>
    [bindings.get(key)?.id ?? key, rebindData(item, bindings)]));
  if (value instanceof Set) return new Set([...value].map((item) => bindings.get(item)?.id ?? item));
  if (Array.isArray(value)) return value.map((item) => rebindData(item, bindings));
  if (!value || typeof value !== 'object') return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    output[key] = key === 'lastAssignedTargets' && item instanceof Map
      ? new Map([...item].map(([id, target]) => [bindings.get(id)?.id ?? id, bindings.get(target)?.id ?? target]))
      : ID_FIELDS.has(key) ? bindings.get(item)?.id ?? item : rebindData(item, bindings);
  }
  // A tether action can address an attachment instead of the contact's body.
  if (value.actionTargetId != null && value.actionTargetId === value.targetId) output.actionTargetId = output.targetId;
  for (const [field, id] of [
    ['occupantGeneration', value.id ?? value.entityId], ['targetGeneration', value.targetId],
    ['ownerGeneration', value.ownerId], ['sourceGeneration', value.sourceId],
    ['leaderOccupantGeneration', value.members?.[0]?.id],
  ]) {
    if (Object.hasOwn(value, field) && bindings.has(id)) output[field] = bindings.get(id).generation;
  }
  return output;
}

// A bounded tree of data records, with explicit representations for Maps/Sets and sentinel
// clocks. Repeated values are copied; there are no graph references or executable constructors.
// Collect the identities rebindData can translate as we copy. Unseen scenery,
// projectiles and other unrelated lives need no binding or restore receipt.
function encode(value, budget, depth = 0, field = '') {
  if (++budget.nodes > MAX_NODES || depth > 32) throw new RangeError('Tactical runtime exceeds data bound');
  // Upper bound the JSON length in the same pass. 32 covers the longest
  // double or clock token and delimiters (including map pairs). A string
  // code unit can require six characters when escaped.
  budget.units += 32;
  if (value === undefined) return { $clock: 'undefined' };
  if (typeof value === 'number' && !Number.isFinite(value)) return { $clock: String(value) };
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    if (value.length > 2048) throw new RangeError('Tactical runtime string exceeds bound');
    budget.units += 6 * value.length;
    return value;
  }
  const { ids } = budget;
  if (value instanceof Map) {
    if (value.size > MAX_ITEMS) throw new RangeError('Tactical map exceeds bound');
    const rows = [];
    for (const [key, item] of value) {
      ids.add(key);
      if (field === 'lastAssignedTargets') ids.add(item);
      rows.push([encode(key, budget, depth + 1), encode(item, budget, depth + 1)]);
    }
    return { $map: rows };
  }
  if (value instanceof Set) {
    if (value.size > MAX_ITEMS) throw new RangeError('Tactical set exceeds bound');
    const rows = [];
    for (const item of value) {
      ids.add(item);
      rows.push(encode(item, budget, depth + 1));
    }
    return { $set: rows };
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_ITEMS) throw new RangeError('Tactical list exceeds bound');
    const rows = new Array(value.length);
    for (let i = 0; i < value.length; i++) {
      if (i in value) rows[i] = encode(value[i], budget, depth + 1);
      else budget.units += 5; // JSON emits null for a hole.
    }
    return rows;
  }
  if (typeof value !== 'object') throw new TypeError('Tactical runtime must contain data only');
  const output = {};
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new TypeError('Unsafe tactical key');
    // Commander work buffers are rebuilt per decision; they are not retained planning memory.
    if (key.endsWith('Scratch') || key === 'scratchMembers') continue;
    budget.units += 6 * key.length;
    const item = value[key];
    if (item != null && ID_FIELDS.has(key)) ids.add(item);
    output[key] = encode(item, budget, depth + 1, key);
  }
  return output;
}

function decode(value, budget = { nodes: 0 }, depth = 0) {
  if (++budget.nodes > MAX_NODES || depth > 32) throw new RangeError('Tactical runtime exceeds data bound');
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    if (value.length > 2048) throw new RangeError('Tactical runtime string exceeds bound');
    return value;
  }
  const next = (item) => decode(item, budget, depth + 1);
  if (Array.isArray(value)) {
    if (value.length > MAX_ITEMS) throw new RangeError('Tactical list exceeds bound');
    return value.map(next);
  }
  if (typeof value !== 'object') throw new TypeError('Invalid tactical record');
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === '$clock') {
    if (value.$clock === '-Infinity') return -Infinity;
    if (value.$clock === 'Infinity') return Infinity;
    if (value.$clock === 'NaN') return NaN;
    if (value.$clock === 'undefined') return undefined;
    throw new TypeError('Invalid tactical clock');
  }
  if (keys.length === 1 && keys[0] === '$map') {
    const entries = next(value.$map);
    if (!Array.isArray(entries) || entries.some((row) => !Array.isArray(row) || row.length !== 2)) throw new TypeError('Invalid tactical map');
    return new Map(entries);
  }
  if (keys.length === 1 && keys[0] === '$set') return new Set(next(value.$set));
  const output = {};
  for (const key of keys) {
    if (key.startsWith('$') || key === '__proto__' || key === 'constructor' || key === 'prototype') throw new TypeError('Unsafe tactical key');
    output[key] = next(value[key]);
  }
  return output;
}

function pick(source, fields) {
  const row = {};
  for (const key of fields) row[key] = source[key];
  return row;
}

function apply(target, source, fields) {
  for (const key of fields) {
    if (!Object.hasOwn(source, key)) throw new TypeError(`Missing tactical field ${key}`);
    if (target[key] instanceof Map && !(source[key] instanceof Map)) throw new TypeError(`Invalid tactical map ${key}`);
    target[key] = source[key];
  }
}

function validClock(value, tick) {
  return value === -Infinity || Number.isInteger(value) && value >= 0 && value <= tick;
}

// A load never answers the call that was still waiting (saveSystem empties that queue), so the
// saved director must not have paid for it. The game being flown keeps its spent budget.
export function directorForSave(director, encounter) {
  const { pendingReinforcements: pending = [], spawned = [] } = encounter?.owner || {};
  // A ship's own call has a callerId, and its latch is cleared on load instead.
  const waiting = pending.some((row) => row.callerId == null
    && !spawned.some((landed) => landed.commandSeq === row.commandSeq));
  return waiting ? {
    ...director.state,
    reinforcementBudget: Math.min(director.config.maxReinforcementBudget, director.state.reinforcementBudget + 1),
    reinforcementCooldown: 0,
  } : director.state;
}

export function captureTacticalRuntime(brain, state, cadence, pending = null) {
  if (!brain?.lastResult) return null;
  if (brain.memory.byEntity.size > MAX_ACTORS) return null;
  const ids = new Set(), memory = [], perceptionTicks = [];
  let maxContacts = 0;
  try {
    // The first columns of these two tuple lists are also rebased on load.
    for (const [id, row] of brain.memory.byEntity) {
      maxContacts = Math.max(maxContacts, row.contacts.size);
      if (maxContacts > MAX_CONTACTS || row.events.length > MAX_CONTACTS) return null;
      ids.add(id);
      memory.push([id, pick(row, MEMORY_FIELDS)]);
    }
    for (const [id, row] of brain.perceptionCache) {
      ids.add(id);
      perceptionTicks.push([id, row.tick]);
    }
    const fighters = captureFighterRows(brain, state, pending);
    if (fighters.length > MAX_ACTORS) return null;
    const runtime = {
      fighters,
      cadence: pick(cadence, CADENCE_FIELDS),
      // Keep the v1/v2 wire key. Held decisions are now on the same brain as fighter rows.
      stack: pick(brain, HELD_FIELDS),
      director: directorForSave(brain.director, state.aiEncounter),
      memory,
      perceptionTicks,
      components: Object.fromEntries(Object.entries(COMPONENTS).map(([key, fields]) => [key, pick(brain[key], fields)])),
      frames: brain.maneuver.squadFrames ? pick(brain.maneuver.squadFrames, FRAME_FIELDS) : null,
      cohorts: brain.fodderCohorts ? pick(brain.fodderCohorts, COHORT_FIELDS) : null,
    };
    const budget = { nodes: 0, units: 0, ids };
    const data = encode(runtime, budget);
    const bindings = [];
    for (const id of ids) {
      const entity = state.entities.get(id);
      if (!entity || entity.alive === false) continue;
      if (bindings.length >= MAX_ITEMS) return null;
      bindings.push({ id, generation: occupantGenerationOf(entity), type: entity.type });
    }
    const payload = {
      version: VERSION, tick: state.tick, seed: brain.seed,
      bindings, actors: memory.length, maxContacts, data: null,
    };
    // Leave serialization of the full tree to the save owner unless this
    // record is close enough to the cap to need an exact measurement.
    const fits = budget.units < MAX_BYTES && JSON.stringify(payload).length + budget.units <= MAX_BYTES;
    payload.data = data;
    return fits || JSON.stringify(payload).length <= MAX_BYTES ? payload : null;
  } catch { return null; }
}

export function restoreTacticalRuntime(brain, state, payload, restoreBindings = []) {
  if (!payload || (payload.version !== VERSION && payload.version !== 1) || payload.tick !== state.tick || payload.seed !== brain.seed
    || !Array.isArray(payload.bindings) || payload.bindings.length > MAX_ITEMS
    || !Number.isInteger(payload.actors) || payload.actors < 0 || payload.actors > MAX_ACTORS
    || !Number.isInteger(payload.maxContacts) || payload.maxContacts < 0 || payload.maxContacts > MAX_CONTACTS) return null;
  try {
    if (JSON.stringify(payload).length > MAX_BYTES) return null;
    const { stack: held, ...data } = decode(payload.data);
    let runtime = { ...data, held };
    if (!Array.isArray(runtime.memory) || runtime.memory.length !== payload.actors
      || !Array.isArray(runtime.perceptionTicks)) return null;
    const invalid = new Set();
    const bindings = new Map();
    if (!Array.isArray(restoreBindings) || restoreBindings.length > MAX_ITEMS) return null;
    const receipts = new Map();
    for (const receipt of restoreBindings) {
      if (!receipt || !['number', 'string'].includes(typeof receipt.saveId) || receipts.has(receipt.saveId)) return null;
      receipts.set(receipt.saveId, receipt);
    }
    const seenBindings = new Set();
    for (const binding of payload.bindings) {
      if (!binding || !['number', 'string'].includes(typeof binding.id) || seenBindings.has(binding.id)) return null;
      seenBindings.add(binding.id);
      // Only the canonical restore owner may bridge a saved life to its freshly spawned body.
      // An ordinary same-ID replacement has no matching restore receipt and is rejected below.
      const candidate = receipts.get(binding.id);
      const receipt = candidate?.savedGeneration === binding.generation ? candidate : null;
      if (!receipt) { invalid.add(binding.id); continue; }
      const id = receipt.entityId;
      const generation = receipt.generation;
      const entity = state.entities.get(id);
      if (!entity || entity.alive === false || entity.type !== binding.type
        || occupantGenerationOf(entity) !== generation) invalid.add(binding.id);
      else bindings.set(binding.id, { id, generation, savedGeneration: binding.generation });
    }
    for (const [id] of runtime.memory) if (!bindings.has(id)) invalid.add(id);
    for (const decision of [...runtime.held.lastDecisionByEntity.values(), ...runtime.held.lastResult.decisions]) {
      if (!bindings.has(decision.entityId)) invalid.add(decision.entityId);
    }
    if (payload.version === 1) runtime.fighters = null;
    else {
      if (!Array.isArray(runtime.fighters) || runtime.fighters.length > MAX_ACTORS) return null;
      runtime.fighters = boundFighterRows(runtime.fighters, bindings, invalid);
    }
    pruneSourceIdentities(runtime, invalid, bindings);
    const accepted = runtime.components.commander.acceptedLeaderGeneration;
    runtime = rebindData(runtime, bindings);
    runtime.memory = runtime.memory.map(([id, row]) => [bindings.get(id)?.id ?? id, row]);
    runtime.perceptionTicks = runtime.perceptionTicks.map(([id, tick]) => [bindings.get(id)?.id ?? id, tick]);
    runtime.components.commander.acceptedLeaderGeneration = new Map([...accepted].map(([squad, leaders]) =>
      [squad, new Map([...leaders].map(([id, generation]) =>
        [bindings.get(id)?.id ?? id, bindings.get(id)?.generation ?? generation]))]));
    apply(brain, runtime.held, HELD_FIELDS);
    if (!Number.isInteger(brain.lastTick) || brain.lastTick < 0 || brain.lastTick > state.tick
      || !Number.isInteger(brain.memberCursor) || brain.memberCursor < 0
      || !Array.isArray(brain.lastResult?.decisions) || brain.lastResult.decisions.length > MAX_ACTORS) return null;
    if (!runtime.director || typeof runtime.director !== 'object') return null;
    for (const [key, initial] of Object.entries(brain.director.state)) {
      const value = runtime.director[key];
      if (typeof initial === 'number' ? !Number.isFinite(value)
        : initial == null ? value != null && !Number.isFinite(value) : typeof value !== typeof initial) return null;
    }
    brain.director.state = runtime.director;
    for (const [key, fields] of Object.entries(COMPONENTS)) apply(brain[key], runtime.components[key], fields);
    const squads = brain.commander.squads;
    brain.commander.squads = new Map();
    for (const [id, row] of squads) {
      brain.commander.registerSquad(row, false);
      Object.assign(brain.commander.squads.get(id), row);
    }
    brain.memory.byEntity.clear();
    for (const [id, row] of runtime.memory) {
      if (!(row.contacts instanceof Map) || row.contacts.size > MAX_CONTACTS || !Array.isArray(row.events)
        || row.events.length > MAX_CONTACTS || !Number.isInteger(row.tick) || row.tick < 0 || row.tick > state.tick
        || row.self?.id !== id || !Number.isInteger(row.revision) || row.revision < 0) return null;
      brain.memory.byEntity.set(id, { ...row, snapshotContacts: [],
        snapshot: { tick: row.tick, self: row.self, contacts: [], events: [], revision: row.revision } });
      const memory = brain.memory.byEntity.get(id);
      memory.contacts = new Map([...row.contacts.values()].map((contact) => [`${contact.kind}|${stableId(contact.id)}`, contact]));
    }
    brain.perceptionCache.clear();
    for (const [id, tick] of runtime.perceptionTicks) {
      if (!brain.memory.byEntity.has(id) || !Number.isInteger(tick) || tick > state.tick) return null;
      brain.perceptionCache.set(id, brain.memory.snapshot(id, tick));
    }
    if (runtime.frames && brain.maneuver.squadFrames) apply(brain.maneuver.squadFrames, runtime.frames, FRAME_FIELDS);
    if (runtime.cohorts && brain.fodderCohorts) apply(brain.fodderCohorts, runtime.cohorts, COHORT_FIELDS);
    if (!runtime.cadence || !Array.isArray(runtime.cadence.lastManeuverRequests)
      || !(runtime.cadence.bodyLaunches instanceof Map)
      || !validClock(runtime.cadence.lastDecisionTick, state.tick)
      || !validClock(runtime.cadence.lastOwnershipRefreshTick, state.tick)) return null;
    restoreHeldOrders(brain, state);
    runtime.cadence.fighters = restoredFighterRows(runtime.fighters, state, brain.combatDoctrine.byEntity);
    return runtime.cadence;
  } catch { return null; }
}
