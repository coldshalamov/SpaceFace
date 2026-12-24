import { ContactKind, TraceLayer, distance2, normalizeSensorFrame, saturate, stableId } from './contracts.js';

// Reports, squad orders and doctrines all ask for ships, tethers and objectives.
// Publish that ordered view alongside a live snapshot. Copies, restored or
// hand-built frames fall back to their own list and the same reader predicates.
const commands = new WeakMap();

export function commandContacts(perception) {
  const contacts = perception?.contacts;
  return commands.get(contacts) ?? contacts;
}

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
    if (memory.observedThroughTick === undefined) {
      memory.observedThroughTick = memory.tick;
      for (const contact of memory.contacts.values()) {
        memory.observedThroughTick = Math.max(memory.observedThroughTick, contact.lastSeenTick);
      }
    }
    const seen = normalized.tick > memory.observedThroughTick ? null : this.seenScratch;
    for (const contact of normalized.contacts) {
      const key = contactKey(contact);
      let record = memory.contacts.get(key);
      if (!record) {
        record = { ...contact, firstSeenTick: normalized.tick };
        memory.contacts.set(key, record);
      } else {
        // Scratch rows are immediately reused by the next sensor frame. Preserve the owned
        // memory record and use fixed fields only for rows produced by that canonical pool.
        if (contact[POOLED_SENSOR_CONTACT]) {
          copySensorContactFields(record, contact);
        } else {
          Object.assign(record, contact);
        }
      }
      seen?.add(record);
      record.lastSeenTick = normalized.tick;
      record.observedConfidence = contact.confidence;
    }

    memory.tick = normalized.tick;
    if (!seen) memory.observedThroughTick = normalized.tick;
    memory.revision++;
    const snapshot = this._read(memory, normalized.tick, true, seen);
    seen?.clear();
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
    return this._read(memory, tick ?? memory.tick, false, null);
  }

  // Expire and publish in one insertion-order pass. Only observe can retire a
  // contact. Inspection at another tick must not remove the pilot's memories.
  _read(memory, now, observing, seen) {
    const live = !this.freezeResults;
    const contacts = live ? memory.snapshotContacts : [];
    let orders;
    if (live) {
      contacts.length = 0;
      orders = commands.get(contacts);
      if (!orders) commands.set(contacts, orders = []);
      orders.length = 0;
    }
    for (const contact of memory.contacts.values()) {
      const age = now - contact.lastSeenTick;
      const raw = age === 0 ? contact.observedConfidence
        : contact.observedConfidence * Math.max(0, 1 - age / this.memoryTicks);
      // A rewound snapshot clamps age at zero, but the retention test uses
      // the actual observation stamp, including a future sighting on restore.
      if (observing && (seen ? !seen.has(contact) : age !== 0)
          && (age > this.memoryTicks || raw < this.confidenceFloor || contact.tags?.includes('cold_dressing'))) {
        memory.contacts.delete(contactKey(contact));
        continue;
      }
      const ageTicks = Math.max(0, age);
      const confidence = saturate(age < 0 ? contact.observedConfidence : raw);
      if (confidence < this.confidenceFloor) continue;
      const visible = contact.visible !== false && ageTicks === 0;
      if (live) {
        contact.confidence = confidence;
        contact.ageTicks = ageTicks;
        contact.visible = visible;
        contacts.push(contact);
        const kind = contact.kind;
        if (kind === ContactKind.SHIP || kind === ContactKind.OBJECTIVE || kind === ContactKind.TETHER) orders.push(contact);
        continue;
      }
      contacts.push(Object.freeze({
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
        visible,
      }));
    }
    if (live) {
      const snapshot = memory.snapshot;
      snapshot.tick = now;
      snapshot.self = memory.self;
      snapshot.contacts = contacts;
      snapshot.events = memory.events;
      snapshot.revision = memory.revision;
      return snapshot;
    }
    contacts.sort(compareContacts);
    return Object.freeze({
      tick: now, self: memory.self, contacts: Object.freeze(contacts),
      events: Object.freeze(memory.events.slice()), revision: memory.revision,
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

function compareContacts(a, b) {
  const ak = contactKey(a), bk = contactKey(b);
  return ak < bk ? -1 : ak > bk ? 1 : 0;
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
    for (const contact of commandContacts(perception)) {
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
  if ((typeof id !== 'number' && typeof id !== 'string') || typeof kind !== 'string') {
    return `${kind}|${stableId(id)}`;
  }
  const dense = typeof id === 'number' && id >= 0 && id < CONTACT_KEY_DENSE_LIMIT && (id | 0) === id;
  const cache = dense ? contactKeysDenseByKind : contactKeysByKind;
  let rows = cache.get(kind);
  if (rows) {
    const hit = dense ? rows[id] : rows.get(id);
    if (hit !== undefined) return hit;
  }
  if (contactKeyCount >= CONTACT_KEY_CACHE_LIMIT) {
    contactKeysByKind.clear();
    contactKeysDenseByKind.clear();
    contactKeyCount = 0;
    rows = null;
  }
  if (!rows) {
    rows = dense ? new Array(CONTACT_KEY_DENSE_LIMIT) : new Map();
    cache.set(kind, rows);
  }
  const key = `${kind}|${stableId(id)}`;
  if (dense) rows[id] = key;
  else rows.set(id, key);
  contactKeyCount++;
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
