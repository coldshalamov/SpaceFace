import { TraceLayer, distance2, normalizeSensorFrame, saturate, stableId } from './contracts.js';

export const POOLED_SENSOR_CONTACT = Symbol('pooled sensor contact');

/** Copy a fixed-shape sensor contact, with observer fields supplied separately for a cached base. */
export function copySensorContactFields(out, source,
  confidence = source.confidence, threat = source.threat, hostile = source.hostile) {
  out.id = source.id;
  out.kind = source.kind;
  out.team = source.team;
  out.classification = source.classification;
  out.pos = source.pos;
  out.vel = source.vel;
  out.radius = source.radius;
  out.planarRadius = source.planarRadius;
  out.alive = source.alive;
  out.valid = source.valid;
  out.visible = source.visible;
  out.targetId = source.targetId;
  out.ownerId = source.ownerId;
  out.disabled = source.disabled;
  out.tumbling = source.tumbling;
  out.tethered = source.tethered;
  out.exposed = source.exposed;
  out.ownedBySelf = source.ownedBySelf;
  out.objectiveValue = source.objectiveValue;
  out.fortifyTarget = source.fortifyTarget === true;
  out.massClass = source.massClass;
  out.operationalMassBand = source.operationalMassBand;
  out.mobilityBand = source.mobilityBand;
  out.cargoBand = source.cargoBand;
  out.tetherabilityBand = source.tetherabilityBand;
  out.tags = source.tags;
  out.confidence = confidence;
  out.threat = threat;
  out.hostile = hostile;
}

export class PerceptionMemory {
  constructor({ memoryTicks = 300, confidenceFloor = 0.08, trace = null, freezeResults = true } = {}) {
    if (!Number.isInteger(memoryTicks) || memoryTicks < 1) throw new RangeError('memoryTicks must be positive');
    this.memoryTicks = memoryTicks;
    this.confidenceFloor = confidenceFloor;
    this.trace = trace;
    this.freeze = freezeResults === false ? identity : Object.freeze;
    this.freezeResults = this.freeze === Object.freeze;
    this.byEntity = new Map();
    this.seenScratch = new Set();
  }

  observe(entityId, frame, tick) {
    const normalized = normalizeSensorFrame(frame, entityId, tick);
    let memory = this.byEntity.get(entityId);
    if (!memory) {
      memory = {
        self: normalized.self,
        contacts: new Map(),
        events: [],
        tick: normalized.tick,
        observedThroughTick: -Infinity,
        // Maneuver planning may retain indexes over the live (non-frozen) snapshot. The
        // revision is owned by this memory and advances after every accepted sensor batch,
        // including in-place contact updates and removals.
        revision: 0,
        snapshotContacts: [],
        snapshot: { tick: normalized.tick, self: normalized.self, contacts: [], events: [], revision: 0 },
      };
      this.byEntity.set(entityId, memory);
    }
    memory.self = normalized.self;
    memory.events = this.freezeResults ? normalized.events.slice() : normalized.events;

    // A new high-water tick uniquely marks rows seen in this batch. Repeated
    // or rewound ticks still need explicit membership, as do restored rows
    // until we have read their last-seen stamps once.
    if (!this.freezeResults && memory.observedThroughTick === undefined) {
      memory.observedThroughTick = memory.tick;
      for (const contact of memory.contacts.values()) {
        memory.observedThroughTick = Math.max(memory.observedThroughTick, contact.lastSeenTick);
      }
    }
    const useTick = !this.freezeResults && normalized.tick > memory.observedThroughTick;
    const seen = this.seenScratch;
    if (!useTick) seen.clear();
    let seenCount = 0;
    for (const contact of normalized.contacts) {
      const key = contactKey(contact);
      if (!useTick) seen.add(key);
      let record = memory.contacts.get(key);
      if (!record) {
        if (useTick) seenCount++;
        record = { ...contact, firstSeenTick: normalized.tick };
        memory.contacts.set(key, record);
      } else {
        if (useTick && record.lastSeenTick !== normalized.tick) seenCount++;
        // Scratch rows are immediately reused by the next sensor frame. Preserve the owned
        // memory record and use fixed fields only for rows produced by that canonical pool.
        if (contact[POOLED_SENSOR_CONTACT]) {
          copySensorContactFields(record, contact);
        } else {
          Object.assign(record, contact);
        }
      }
      record.lastSeenTick = normalized.tick;
      record.observedConfidence = contact.confidence;
    }

    // The current rows have all been inserted/updated above. If the map has no additional keys
    // beyond this frame's unique keys, every remembered contact was seen and there is nothing to
    // age out; avoid a second full contact walk on the common stable-frame path.
    if (memory.contacts.size > (useTick ? seenCount : seen.size)) {
      for (const [key, contact] of memory.contacts) {
        if (useTick ? contact.lastSeenTick === normalized.tick : seen.has(key)) continue;
        // Cold dressing is a current physical obstacle, not a last-known target.
        // Absence also includes leaving the current query; the next live frame
        // will add it again if it returns within range.
        if (contact.tags?.includes('cold_dressing')) { memory.contacts.delete(key); continue; }
        const age = normalized.tick - contact.lastSeenTick;
        const confidence = contact.observedConfidence * Math.max(0, 1 - age / this.memoryTicks);
        if (age > this.memoryTicks || confidence < this.confidenceFloor) memory.contacts.delete(key);
      }
    }

    memory.tick = normalized.tick;
    if (useTick) memory.observedThroughTick = normalized.tick;
    memory.revision++;
    const snapshot = this.snapshot(entityId, normalized.tick);
    if (this.trace) {
      this.trace.emit({
        tick: normalized.tick,
        layer: TraceLayer.PERCEPTION,
        entityId,
        decision: 'sensor_frame_accepted',
        selected: { contacts: normalized.contacts.length, remembered: snapshot.contacts.length },
        context: { eventCount: normalized.events.length, memoryTicks: this.memoryTicks },
      });
    }
    return snapshot;
  }

  snapshot(entityId, tick = null) {
    const memory = this.byEntity.get(entityId);
    const freeze = this.freeze;
    if (!memory) return freeze({ tick: tick || 0, self: null, contacts: freeze([]), events: freeze([]), revision: 0 });
    const now = tick == null ? memory.tick : tick;
    if (!this.freezeResults) return liveSnapshot(memory, now, this.memoryTicks, this.confidenceFloor);
    const contacts = [];
    for (const contact of memory.contacts.values()) {
      const ageTicks = Math.max(0, now - contact.lastSeenTick);
      const confidence = saturate(contact.observedConfidence * Math.max(0, 1 - ageTicks / this.memoryTicks));
      if (confidence < this.confidenceFloor) continue;
      contacts.push(freeze({
        id: contact.id,
        kind: contact.kind,
        team: contact.team,
        classification: contact.classification,
        pos: contact.pos,
        vel: contact.vel,
        radius: contact.radius,
        alive: contact.alive,
        valid: contact.valid,
        confidence,
        threat: contact.threat,
        hostile: contact.hostile,
        targetId: contact.targetId,
        ownerId: contact.ownerId,
        attachmentId: contact.attachmentId,
        sourceSocketId: contact.sourceSocketId,
        targetSocketId: contact.targetSocketId,
        ownedBySelf: contact.ownedBySelf,
        exposed: contact.exposed,
        tethered: contact.tethered,
        disabled: contact.disabled,
        objectiveValue: contact.objectiveValue,
        massClass: contact.massClass,
        operationalMassBand: contact.operationalMassBand,
        mobilityBand: contact.mobilityBand,
        cargoBand: contact.cargoBand,
        tetherabilityBand: contact.tetherabilityBand,
        tags: contact.tags,
        firstSeenTick: contact.firstSeenTick,
        lastSeenTick: contact.lastSeenTick,
        ageTicks,
        visible: contact.visible !== false && ageTicks === 0,
      }));
    }
    if (freeze === Object.freeze) {
      // contactKey returns exactly `${kind}|${stableId(id)}` for every input shape (see its
      // dense branch), minted once during observe() and cached module-wide. Reusing it here
      // keeps the sort order identical without rebuilding both key strings per comparison.
      contacts.sort((a, b) => {
        const ak = contactKey(a);
        const bk = contactKey(b);
        return ak < bk ? -1 : (ak > bk ? 1 : 0);
      });
    }
    return freeze({
      tick: now,
      self: memory.self,
      contacts: freeze(contacts),
      events: freeze === Object.freeze ? freeze(memory.events.slice()) : memory.events,
      revision: memory.revision,
    });
  }

  forgetEntity(entityId) {
    this.byEntity.delete(entityId);
  }

  inspect(entityId = null) {
    if (entityId != null) return this.snapshot(entityId);
    const out = {};
    for (const id of [...this.byEntity.keys()].sort(idSort)) out[String(id)] = this.snapshot(id);
    return Object.freeze(out);
  }
}

function liveSnapshot(memory, now, memoryTicks, confidenceFloor) {
  const contacts = memory.snapshotContacts || (memory.snapshotContacts = []);
  contacts.length = 0;
  for (const contact of memory.contacts.values()) {
    const ageTicks = now > contact.lastSeenTick ? now - contact.lastSeenTick : 0;
    const confidence = ageTicks === 0
      ? saturate(contact.observedConfidence)
      : saturate(contact.observedConfidence * Math.max(0, 1 - ageTicks / memoryTicks));
    if (confidence < confidenceFloor) continue;
    contact.confidence = confidence;
    contact.ageTicks = ageTicks;
    contact.visible = contact.visible !== false && ageTicks === 0;
    contacts.push(contact);
  }
  const snapshot = memory.snapshot || (memory.snapshot = { tick: now, self: null, contacts, events: [], revision: 0 });
  snapshot.tick = now;
  snapshot.self = memory.self;
  snapshot.contacts = contacts;
  snapshot.events = memory.events;
  snapshot.revision = memory.revision;
  return snapshot;
}

// SF-054: an "actionable" contact is one that can hurt the opposition now — near a squad member or
// actively prosecuted by that member. The ramp is smooth on purpose: a contact hovering at the far
// edge changes the weight continuously, so jitter across a distance line cannot flicker the signal.
const ACTIONABLE_NEAR_WU = 650;
const ACTIONABLE_FAR_WU = 1700;
const ACTIONABLE_ENGAGED_WEIGHT = 0.9;
const ACTIONABLE_COUNT_WEIGHT = 0.3;
const ACTIONABLE_PROSECUTION_KINDS = new Set(['attack_run', 'reposition']);

function actionableContactWeight(self, contact) {
  // A contact the squad remembers but cannot currently localize fails safe toward NEAR — a
  // hostile with no fix must not read as safely distant. (distance2 alone would measure a
  // missing pos as distance-to-origin, which reads far for any off-origin perceiver.)
  const distance = self && self.pos && contact && contact.pos
    ? distance2(self.pos, contact.pos) : 0;
  const proximity = saturate(
    1 - (distance - ACTIONABLE_NEAR_WU) / (ACTIONABLE_FAR_WU - ACTIONABLE_NEAR_WU),
  );
  const activity = self && self.activity;
  const engaged = !!(activity
    && activity.targetId != null && activity.targetId === contact.id
    && ACTIONABLE_PROSECUTION_KINDS.has(activity.kind));
  return Math.max(proximity, engaged ? ACTIONABLE_ENGAGED_WEIGHT : 0);
}

function* allReports(perceptions, pilots) {
  if (perceptions) yield* perceptions;
  yield* pilots;
}

export function aggregatePerceivedTelemetry(perceptions, freeze = Object.freeze, pilots = [], screen = null) {
  let duelPressure = 0;
  let hostileContacts = 0;
  let hostileThreat = 0;
  let actionableThreat = 0;
  let actionableContacts = 0;
  let friendlyDisabled = 0;
  let friendlyLowHull = 0;
  let tetherThreats = 0;
  let recentDamage = 0;
  let objectiveProgress = 0;
  let reports = 0;

  for (const perception of allReports(perceptions, pilots)) {
    if (!perception || !perception.self) continue;
    reports++;
    if (perception.self.disabled) friendlyDisabled++;
    if (perception.self.hullFraction < 0.35) friendlyLowHull++;
    for (const contact of perception.contacts) {
      if (contact.kind === 'tether' && contact.confidence >= 0.4) tetherThreats++;
      if (contact.kind === 'ship' && contact.hostile === true) {
        hostileContacts++;
        hostileThreat += contact.threat * contact.confidence;
        if (contact.alive !== false) {
          const weight = actionableContactWeight(perception.self, contact);
          // A live duel has a single primary opponent. Only the boss's own
          // sighting can establish pressure on its screen, even in a crowd.
          if (screen && perception.self.id === screen.bossId && contact.id === screen.targetId
            && contact.visible !== false && screen.engaged) {
            duelPressure = contact.confidence * Math.max(weight, screen.committed ? ACTIONABLE_ENGAGED_WEIGHT : 0);
          }
          actionableThreat += contact.threat * contact.confidence * weight;
          if (weight >= ACTIONABLE_COUNT_WEIGHT) actionableContacts++;
        }
      }
      if (contact.kind === 'objective') objectiveProgress = Math.max(objectiveProgress, contact.objectiveValue);
    }
    for (const event of perception.events) {
      if (event.type === 'damage_received') recentDamage += Math.max(0, event.magnitude);
      if (event.type === 'objective_progress') objectiveProgress = Math.max(objectiveProgress, event.magnitude);
    }
  }

  const denom = Math.max(1, reports);
  return freeze({
    reports,
    ...(screen ? { duelPressure } : {}),
    hostileContacts,
    visibleThreat: saturate(hostileThreat / denom),
    actionableThreat: saturate(actionableThreat / denom),
    actionableContacts,
    friendlyDisabledFraction: saturate(friendlyDisabled / denom),
    friendlyLowHullFraction: saturate(friendlyLowHull / denom),
    tetherThreats,
    recentDamage: saturate(recentDamage / denom),
    objectiveProgress: saturate(objectiveProgress),
  });
}

// Every observe keys every contact (16 hulls x ~140 contacts per think in a Swarm round). The key
// is a pure function of (kind, id), so it is built once per pair and reused: the same string, so
// the same Map row, without two string builds and a fresh hash per contact per think. Bounded:
// entity ids recycle below a few thousand, and the table is dropped if it ever grows past that.
const CONTACT_KEY_CACHE_LIMIT = 8192;
const CONTACT_KEY_DENSE_LIMIT = 4096;
const contactKeysByKind = new Map();
const contactKeysDenseByKind = new Map();
let contactKeyCount = 0;

function contactKey(contact) {
  const kind = contact.kind;
  const id = contact.id;
  const idType = typeof id;
  if ((idType !== 'number' && idType !== 'string') || typeof kind !== 'string') {
    return `${kind}|${stableId(id)}`;
  }
  if (idType === 'number' && id >= 0 && id < CONTACT_KEY_DENSE_LIMIT && (id | 0) === id) {
    let dense = contactKeysDenseByKind.get(kind);
    if (dense) {
      const key = dense[id];
      if (key !== undefined) return key;
    } else {
      dense = new Array(CONTACT_KEY_DENSE_LIMIT);
      contactKeysDenseByKind.set(kind, dense);
    }
    if (contactKeyCount >= CONTACT_KEY_CACHE_LIMIT) {
      contactKeysByKind.clear();
      contactKeysDenseByKind.clear();
      contactKeyCount = 0;
      dense = new Array(CONTACT_KEY_DENSE_LIMIT);
      contactKeysDenseByKind.set(kind, dense);
    }
    // Stable-id form, not bare `${id}`: every other branch of this function returns
    // `${kind}|${stableId(id)}`, and snapshot()'s sort key is that same string. One key
    // form for all shapes is what lets the sort reuse the cached key with identical order
    // (bare-id keys would sort dense ids before non-dense ids regardless of value).
    const key = `${kind}|n:${id}`;
    dense[id] = key;
    contactKeyCount++;
    return key;
  }
  let byId = contactKeysByKind.get(kind);
  if (!byId) { byId = new Map(); contactKeysByKind.set(kind, byId); }
  let key = byId.get(id);
  if (key === undefined) {
    if (contactKeyCount >= CONTACT_KEY_CACHE_LIMIT) {
      contactKeysByKind.clear();
      contactKeysDenseByKind.clear();
      contactKeyCount = 0;
      byId = new Map();
      contactKeysByKind.set(kind, byId);
    }
    key = `${kind}|${stableId(id)}`;
    byId.set(id, key);
    contactKeyCount++;
  }
  return key;
}

/** Body token a lock or missile must match. A reused entity id with a new token is not the old target. */
export function targetIdentityGeneration(entity) {
  if (!entity) return 0;
  const data = entity.data;
  if (data && data.identityGeneration != null && data.identityGeneration !== '') return data.identityGeneration;
  if (entity.generation != null && entity.generation !== '') return entity.generation;
  // The recycler's own token (core/entity.js stampOccupantGeneration): present on every live body,
  // non-enumerable, and the only generation the runtime actually writes — without it the
  // lock/missile lineage guard above can never fire outside a hand-built fixture.
  if (entity.occupantGeneration != null && entity.occupantGeneration !== '') return entity.occupantGeneration;
  return 0;
}

/**
 * Drop only the lock contact this decoy defeated. Every other perceived threat stays.
 * A contact without a lock lineage is not a lock and is kept.
 */
export function suppressDefeatedLock(contacts, lineage) {
  if (!Array.isArray(contacts)) return [];
  if (!lineage) return contacts.slice();
  const out = [];
  for (const contact of contacts) {
    if (!contact) continue;
    const line = contact.lockLineage;
    const matchesLine = !!(line
      && line.shooterId === lineage.shooterId
      && line.generation === lineage.generation
      && line.targetId === lineage.targetId);
    const matchesLock = !line && contact.kind === 'lock' && contact.id === lineage.shooterId;
    if (matchesLine || matchesLock) continue;
    out.push(contact);
  }
  return out;
}

function idSort(a, b) {
  const ak = stableId(a), bk = stableId(b);
  return ak < bk ? -1 : (ak > bk ? 1 : 0);
}

function identity(value) {
  return value;
}
