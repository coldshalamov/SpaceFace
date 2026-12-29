import { COMBAT_DOCTRINE_READS, gunnerPressed, SensorReads } from '../combatDoctrine.js';

// Borrow the sensor owner's ephemeral batch. It carries ship, tether,
// objective and hazard contacts together. No contact object may escape this
// turn. Each observer copies only the knowledge that must survive it.
export const SENSOR_PERIOD = 6;
const THINKS_PER_TICK = 12;

// Named pilots consume the ordered contact picture synchronously. Only their
// witness or reaction memory owns a snapshot after the decision returns.
export function namedFrameFor(sensors, id, tick) {
  if (typeof sensors?.liveNamedFrameFor === 'function') return sensors.liveNamedFrameFor(id, tick);
  return sensors?.frameFor?.(id, tick) ?? null;
}

// A route pilot borrows one row, a formation borrows N. Red Kite and Ilex
// use a separate slot so their course corrections cannot overwrite a squad
// observation that the doctrine owner is still reading.
export function sensorRow() {
  const candidates = [];
  return {
    candidates, contacts: [], contactRecords: [],
    frame: { revision: 0, self: null, events: null }, dressingBatch: null,
    request: { reads: SensorReads.ALL, id: null, entity: null, x: 0, z: 0, r: 0, horizon: 0, wing: null, out: candidates },
    requestActive: false, sensorFraction: 1,
  };
}

// One synchronous gather per batch. Sensors expand individual discs before
// merging, steering expands the shared square. Never keep a pilot across ticks.
export class ObserverGroups {
  constructor() {
    this.cells = [];
    this.count = 0;
    this.groups = [];
  }

  add(member, x, z, cellSize, radius = 0) {
    const ix = Math.floor(x / cellSize), iz = Math.floor(z / cellSize);
    // Wings occupy few cells. Compare the two integers directly, without
    // allocating coordinate strings or packing a bounded world into a key.
    let i = 0;
    while (i < this.count && (this.cells[i].ix !== ix || this.cells[i].iz !== iz)) i++;
    const bin = this.cells[i] ??= { members: [] };
    if (i === this.count) {
      this.count++;
      bin.ix = ix; bin.iz = iz;
      bin.minX = x - radius; bin.maxX = x + radius;
      bin.minZ = z - radius; bin.maxZ = z + radius;
    } else {
      bin.minX = Math.min(bin.minX, x - radius); bin.maxX = Math.max(bin.maxX, x + radius);
      bin.minZ = Math.min(bin.minZ, z - radius); bin.maxZ = Math.max(bin.maxZ, z + radius);
    }
    bin.members.push(member);
  }

  merge(padding = 0) {
    const groups = this.groups;
    // Preserve first-observer order and the first cheaper group on ties.
    for (let i = 0; i < this.count; i++) {
      const bin = this.cells[i];
      const cost = observerArea(bin.maxX - bin.minX, bin.maxZ - bin.minZ, padding);
      bin.cost = cost;
      for (const group of groups) {
        const minX = Math.min(group.minX, bin.minX), maxX = Math.max(group.maxX, bin.maxX);
        const minZ = Math.min(group.minZ, bin.minZ), maxZ = Math.max(group.maxZ, bin.maxZ);
        const merged = observerArea(maxX - minX, maxZ - minZ, padding);
        if (merged >= group.cost + cost) continue;
        group.minX = minX; group.maxX = maxX;
        group.minZ = minZ; group.maxZ = maxZ;
        group.cost = merged;
        for (const member of bin.members) group.members.push(member);
        bin.members.length = 0;
        break;
      }
      if (bin.members.length) groups.push(bin);
    }
    return groups;
  }

  release() {
    for (let i = 0; i < this.count; i++) this.cells[i].members.length = 0;
    this.count = this.groups.length = 0;
  }
}

function observerArea(width, depth, padding) {
  return padding ? (Math.max(width, depth) + 2 * padding) ** 2 : width * width + depth * depth;
}

// Keep admitted candidates dense even when most of a station field is out
// of reach. The original index lets a synchronous cloak listener resume its
// ordered scan against live bodies after invalidating the whole wing.
class SensorWing {
  constructor() {
    this.pool = [];
    this.sightings = [];
    this.targets = [];
    this.shipsOnly = false;
    this.center = null;
    this.obstacles = [];
    this.reach = 0;
  }

  admit(index, id, kind, x, z, cloaked, radius, team) {
    const entry = this.pool[this.sightings.length] ??= { base: null };
    entry.index = index;
    entry.id = id;
    entry.kind = kind;
    entry.x = x;
    entry.z = z;
    entry.cloaked = cloaked;
    entry.radius = radius;
    entry.neutralTeam = team;
    entry.vx = entry.threat = undefined;
    this.sightings.push(entry);
  }

  clear() {
    for (const entry of this.sightings) entry.base = null;
    this.sightings.length = this.targets.length = this.obstacles.length = 0;
    this.center = null;
    this.reach = 0;
  }
}

export class SensorRows {
  constructor() {
    this.frames = new Map();
    this.requests = [];
    this.entries = [];
    this.count = 0;
    this.wingPool = [];
    this.observers = new ObserverGroups();
    this.dressing = { rows: [], radii: [], ready: false, tetherViews: [],
      sensorWings: [], activeCloaks: [], localFades: false, dirty: false,
      pilotFix: {}, pilotFixReady: false };
  }

  nextWing() {
    const index = this.dressing.sensorWings.length;
    const wing = this.wingPool[index] ??= new SensorWing();
    this.dressing.sensorWings.push(wing);
    return wing;
  }

  begin(count) {
    this.frames.clear();
    while (this.entries.length < count) this.entries.push(sensorRow());
    // A pooled row reissued to a new observer must not publish the previous
    // observer's self/events. Live fills overwrite both fields every read;
    // named fills set only contacts, so clear them where the slot is issued.
    for (let i = 0; i < count; i++) {
      const row = this.entries[i];
      row.frame.self = null;
      row.frame.events = null;
    }
    for (let i = count; i < this.count; i++) {
      const row = this.entries[i];
      row.contacts.length = 0;
      row.frame.self = null;
      row.frame.events = null;
    }
    this.count = count;
    this.dressing.dirty = false;
  }

  release() {
    // No live body references survive the synchronous observation, even when
    // a scripted contact handler throws. Query outputs can be shared by rows.
    for (let i = 0; i < this.count; i++) {
      const entry = this.entries[i];
      entry.dressingBatch = null;
      if (!entry.requestActive) continue;
      const shared = entry.request.out;
      if (shared.length && !Object.isFrozen(shared)) shared.length = 0;
      entry.request.out = entry.candidates;
      entry.request.wing = null;
      entry.request.entity = null;
      entry.candidates.length = 0;
      entry.requestActive = false;
    }
    this.requests.length = 0;
    const batch = this.dressing;
    batch.ready = false;
    batch.pilotFixReady = false;
    batch.tetherViews.length = 0;
    batch.rows.length = batch.radii.length = batch.activeCloaks.length = 0;
    for (const wing of batch.sensorWings) wing.clear();
    batch.sensorWings.length = 0;
    this.observers.release();
  }
}

// One geometric batch for the whole turn. Named contacts keep their stable
// ordering. Only the doctrine queue is capped, never a cancellation or a
// counterplay observer recording a frame for its reaction delay.
export function samplePilotFrames(brain, sensors, tick, squadIds, namedIds) {
  const { doctrineRows: rows, sensorIds: ids, records } = brain;
  ids.length = 0;
  // One roster walk. Fill carried slots immediately and queue only the
  // first fresh requests that could still fit, in the same stable order.
  const fresh = brain.freshPilotIds ??= [];
  fresh.length = 0;
  const phase = tick % SENSOR_PERIOD;
  for (const r of rows) {
    r.frame = null;
    const e = r.entity;
    const hurt = e.hull < r.lastHull || e.shield < r.lastShield;
    r.lastHull = e.hull;
    r.lastShield = e.shield;
    if (r.pendingThink) {
      if (ids.length < THINKS_PER_TICK) ids.push(r.id);
    } else if (hurt || phase === r.thinkSlot || pressedOnPost(r)) {
      r.pendingThink = true;
      if (ids.length + fresh.length < THINKS_PER_TICK) fresh.push(r.id);
    }
  }
  for (let i = 0; i < fresh.length && ids.length < THINKS_PER_TICK; i++) ids.push(fresh[i]);
  const count = brain.lastStats.sensorRows = ids.length;
  if (namedIds) for (const id of namedIds) ids.push(id);
  if (squadIds) for (const id of squadIds) ids.push(id);
  if (!ids.length || !sensors?.liveFramesFor) return null;
  // At most twelve doctrine turns, each handed only what its doctrine reads; the pack motor
  // observes its own incoming rounds and obstacles. Every named pilot, every nemesis and every
  // squad slot (no entry here) uses the full picture.
  const reads = brain.sensorReads ??= [];
  const actors = brain.sensorActors ??= [];
  reads.length = 0;
  for (let i = 0; i < count; i++) {
    const actor = records.get(ids[i]);
    actors[i] = actor;
    reads[i] = actor.entity.data?.nemesis || namedIds?.has(ids[i]) ? SensorReads.ALL
      : COMBAT_DOCTRINE_READS[actor.arch.doctrineId] ?? SensorReads.ALL;
  }
  const frames = sensors.liveFramesFor(ids, tick, { ephemeral: true, namedIds, reads });
  for (let i = 0; i < count; i++) {
    const r = actors[i];
    r.frame = frames.get(r.id);
    r.pendingThink = !r.frame;
  }
  return frames;
}

export function pressedOnPost(row) {
  if (row.arch.attack !== 'gun_hold' || !row.fire.combatDoctrine?.aimCommit || !row.target?.pos) return false;
  const dx = row.target.pos.x - row.entity.pos.x;
  const dz = row.target.pos.z - row.entity.pos.z;
  return gunnerPressed(dx, dz, !!row.arch.pairs);
}

// The same doctrine runtime and event publisher serve both the squad
// planner and these rows. Only steering moves to the shared flight motor.
export function stepDoctrineRow(rec, ctx, state, tick) {
  const fire = rec.fire;
  const target = ctx.sensors.disabledNonlethalTargetFor?.(rec.id);
  const doctrine = ctx.doctrines.update({
    tick, entityId: rec.id, doctrineId: rec.arch.doctrineId,
    perception: rec.frame, directive: fire.directive, disabledNonlethalTargetId: target && target.id,
  }, fire.combatDoctrine ?? {});
  const ai = rec.entity.data.ai;
  if (doctrine?.fallbackSpent) ai.woundedFallbackSpent = true;
  else if (doctrine?.fallbackRearmed) ai.woundedFallbackSpent = false;
  fire.combatDoctrine = doctrine;
  fire.action.actionId = doctrine?.allowedActionId ?? 'hold';
  const objective = fire.directive.objective;
  objective.targetId = doctrine?.targetId ?? null;
  objective.reason = doctrine ? `combat_doctrine:${doctrine.doctrineId}:${doctrine.phase}` : '';
  ctx.publishDoctrine(fire, rec.entity, state, tick);
  return doctrine;
}

export function cancelDoctrineRow(rec, ctx, state, tick) {
  ctx.doctrines.forget(rec.id);
  if (!rec.fire.combatDoctrine) return;
  rec.fire.combatDoctrine = null;
  rec.fire.directive.objective.targetId = null;
  ctx.publishDoctrine(rec.fire, rec.entity, state, tick);
}
