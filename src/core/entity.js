// Canonical simulation entity factory + type/mask constants (ARCHITECTURE §3.4.1).
//
// This module is deliberately renderer-free. Simulation vectors are small data objects with the
// handful of vector operations gameplay systems need; no Three.js class crosses the sim boundary.
// Renderer attachments are kept in a WeakMap compatibility membrane, outside the authoritative
// entity graph. Legacy render code may still address entity.mesh/entity.view while it migrates to
// its own id -> view registry, but those references are never enumerable, cloneable, or serializable.

export const EntityTypes = ['ship', 'asteroid', 'station', 'projectile', 'pickup', 'drone', 'payload', 'wreck', 'fx'];

export const Masks = {
  SHIP: 1, ASTEROID: 2, STATION: 4, PROJECTILE: 8, PICKUP: 16, DRONE: 32, WRECK: 64, PAYLOAD: 128,
};

// Default collision mask per type (what each type is broad-phased against).
export const DEFAULT_MASK = {
  ship: Masks.SHIP | Masks.ASTEROID | Masks.STATION | Masks.PROJECTILE | Masks.PICKUP,
  asteroid: Masks.SHIP | Masks.PROJECTILE | Masks.DRONE,
  station: Masks.SHIP,
  projectile: Masks.SHIP | Masks.ASTEROID | Masks.STATION,
  pickup: Masks.SHIP | Masks.DRONE,
  drone: Masks.ASTEROID | Masks.PROJECTILE,
  payload: Masks.SHIP | Masks.ASTEROID | Masks.STATION,
  // LIVE-SOLIDITY NOTE (Rapier SG-02): wreck: 0 stays 0 — DO NOT change. The custom-backend
  // mask path is compatibility-only and NOT live; a wreck is solid because its spawn site
  // stamps physicsBody:{shape:'capsule'} and the live body resolves to material debris,
  // dynamic, non-sensor (see physicsAuthority defaultDynamic/defaultMaterial +
  // MODEL_SUBSTANCE_TABLE in src/data/modelTruth.js). Raising this mask would touch the
  // custom-backend broad-phase and its goldens for zero live effect, so it stays 0 for the
  // lane-owner's judgment even if a focused test proves it golden-safe.
  wreck: 0,
  fx: 0,
};

/**
 * Renderer-neutral vector used by authoritative simulation state.
 *
 * It intentionally mirrors only the stable, data-oriented subset gameplay uses. `isVector3` is a
 * non-enumerable compatibility marker for existing save code; it does not imply a Three.js object.
 */
export class SimVector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = Number.isFinite(x) ? x : 0;
    this.y = Number.isFinite(y) ? y : 0;
    this.z = Number.isFinite(z) ? z : 0;
  }

  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setScalar(v) { this.x = v; this.y = v; this.z = v; return this; }
  setX(v) { this.x = v; return this; }
  setY(v) { this.y = v; return this; }
  setZ(v) { this.z = v; return this; }
  copy(v) { this.x = v.x || 0; this.y = v.y || 0; this.z = v.z || 0; return this; }
  clone() { return new SimVector3(this.x, this.y, this.z); }

  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  addScalar(v) { this.x += v; this.y += v; this.z += v; return this; }
  addVectors(a, b) { this.x = a.x + b.x; this.y = a.y + b.y; this.z = a.z + b.z; return this; }
  addScaledVector(v, scale) { this.x += v.x * scale; this.y += v.y * scale; this.z += v.z * scale; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
  multiplyScalar(v) { this.x *= v; this.y *= v; this.z *= v; return this; }
  divideScalar(v) { return this.multiplyScalar(v !== 0 ? 1 / v : 0); }
  negate() { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; }

  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() { return this.divideScalar(this.length() || 1); }
  setLength(length) { return this.normalize().multiplyScalar(length); }
  clampLength(min, max) {
    const length = this.length();
    return this.divideScalar(length || 1).multiplyScalar(Math.max(min, Math.min(max, length)));
  }

  distanceToSquared(v) {
    const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }
  distanceTo(v) { return Math.sqrt(this.distanceToSquared(v)); }
  lerp(v, alpha) {
    this.x += (v.x - this.x) * alpha;
    this.y += (v.y - this.y) * alpha;
    this.z += (v.z - this.z) * alpha;
    return this;
  }
  lerpVectors(a, b, alpha) {
    this.x = a.x + (b.x - a.x) * alpha;
    this.y = a.y + (b.y - a.y) * alpha;
    this.z = a.z + (b.z - a.z) * alpha;
    return this;
  }

  equals(v) { return this.x === v.x && this.y === v.y && this.z === v.z; }
  fromArray(a, offset = 0) { this.x = a[offset]; this.y = a[offset + 1]; this.z = a[offset + 2]; return this; }
  toArray(a = [], offset = 0) { a[offset] = this.x; a[offset + 1] = this.y; a[offset + 2] = this.z; return a; }
}
Object.defineProperty(SimVector3.prototype, 'isVector3', { value: true, enumerable: false });

const RENDER_ATTACHMENTS = new WeakMap();

function attachmentFor(entity) {
  let attachment = RENDER_ATTACHMENTS.get(entity);
  if (!attachment) {
    attachment = { mesh: null, view: null };
    RENDER_ATTACHMENTS.set(entity, attachment);
  }
  return attachment;
}

const ENTITY_PROTO = Object.create(Object.prototype, {
  mesh: {
    enumerable: false,
    configurable: false,
    get() { const a = RENDER_ATTACHMENTS.get(this); return a ? a.mesh : null; },
    set(value) { attachmentFor(this).mesh = value || null; },
  },
  view: {
    enumerable: false,
    configurable: false,
    get() { const a = RENDER_ATTACHMENTS.get(this); return a ? a.view : null; },
    set(value) { attachmentFor(this).view = value || null; },
  },
});

/** Remove all render-runtime references associated with an entity. */
export function clearEntityRuntime(entity) {
  if (!entity || typeof entity !== 'object') return;
  // Delete the WeakMap record first: proto entities read mesh/view through it, so after the
  // delete their getters already return null. Ledger rows (dressing/far/field) are plain
  // objects whose mesh/view are own enumerable fields — the guards below clear those.
  // Stale module scratches and deferred closures retain torn-down rows across save/load;
  // without this, one retained row pins its entire disposed boundary tree.
  RENDER_ATTACHMENTS.delete(entity);
  if (entity.mesh) entity.mesh = null;
  if (entity.view) entity.view = null;
}

// Far actor, dressing and field rows keep their id while they exist; the allocator must never
// hand a ledger-held id to a live entity (see coreSystem._removeEntityAtIndex for the recycle side).
function ledgerTableHoldsId(table, id) {
  return !!(table && table.byId instanceof Map && table.byId.has(id));
}

export function worldLedgerHoldsId(world, id) {
  return !!world && (ledgerTableHoldsId(world.farActors, id)
    || ledgerTableHoldsId(world.dressing, id)
    || ledgerTableHoldsId(world.asteroidField, id));
}

/** Consume one id from the authoritative simulation allocator. */
export function allocateEntityId(state) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('allocateEntityId requires simulation state');
  }
  const entities = state.entities instanceof Map ? state.entities : null;
  while (Array.isArray(state.freeIds) && state.freeIds.length > 0) {
    const recycled = state.freeIds.pop();
    // A recycled id is only free when it is a usable positive integer that no live entity
    // or world-ledger row still addresses; anything else is consumed and skipped.
    if (!Number.isSafeInteger(recycled) || recycled < 1) continue;
    if (worldLedgerHoldsId(state.world, recycled)) continue;
    if (entities && entities.has(recycled)) continue;
    return recycled;
  }
  if (!Number.isSafeInteger(state.nextEntityId) || state.nextEntityId < 1) {
    throw new TypeError('allocateEntityId requires a positive integer nextEntityId');
  }
  let id = state.nextEntityId;
  while (worldLedgerHoldsId(state.world, id) || (entities && entities.has(id))) {
    id += 1;
    // An occupied MAX_SAFE_INTEGER must fail closed: past 2^53 an increment stops moving and
    // every publish would alias onto an unsafe integer.
    if (!Number.isSafeInteger(id)) {
      throw new RangeError('allocateEntityId exhausted the safe entity id range');
    }
  }
  state.nextEntityId = id + 1;
  return id;
}

/**
 * Bind a fresh occupant token after the id is assigned. allocateEntityId only
 * returns a number, and that number is reused, so the token has to live on the
 * body. Non-enumerable so a for-in save of the corpse does not keep it.
 */
export function stampOccupantGeneration(state, entity) {
  if (!state || typeof state !== 'object' || !entity || typeof entity !== 'object') return null;
  let next = state.nextOccupantGeneration;
  if (!Number.isSafeInteger(next) || next < 1) next = 1;
  const existing = Object.getOwnPropertyDescriptor(entity, 'occupantGeneration');
  // A predeclared non-enumerable slot is a store. Deleting an own key is what flips the
  // body into dictionary mode, so a restamp of that slot must not delete it.
  if (existing && 'value' in existing && existing.writable && existing.configurable && existing.enumerable === false) {
    entity.occupantGeneration = next;
  } else {
    if (Object.prototype.hasOwnProperty.call(entity, 'occupantGeneration')) delete entity.occupantGeneration;
    Object.defineProperty(entity, 'occupantGeneration', {
      value: next,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  state.nextOccupantGeneration = next + 1;
  return next;
}

/**
 * Read the per-occupant identity token stamped at spawn. Entity ids recycle through freeIds,
 * so a bare id can name a different body one tick later; a recorded generation is the proof a
 * numeric id still names the same occupant. Returns null when the body was never stamped
 * (fixture-authored entities) — callers decide whether an unprovable identity is acceptable.
 */
export function occupantGenerationOf(entity) {
  if (!entity || entity.occupantGeneration == null || entity.occupantGeneration === '') return null;
  return entity.occupantGeneration;
}

/**
 * Strict life token for journal keys: the stamped occupant generation when it is a
 * safe positive integer, else null (fixture bodies carry no provable life and key
 * by body reference alone).
 */
export function occupantLifeOf(entity) {
  const value = entity && entity.occupantGeneration;
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

function v3(src) {
  return new SimVector3(src && src.x || 0, 0, src && src.z || 0);
}

/** Stamp transient ordnance with its original shooter's existing occupant identity.
 * Split/optic children copy data, so an inherited (including unknown) source is never rebound.
 */
export function stampAttackSource(state, entity) {
  if (!entity || (entity.type !== 'projectile' && entity.type !== 'vectormine')) return;
  const data = entity.data || (entity.data = {});
  if (Object.prototype.hasOwnProperty.call(data, 'attackSource')) return;
  const id = entity.ownerId ?? data.ownerId ?? null;
  const source = id != null && state?.entities?.get ? state.entities.get(id) : null;
  data.attackSource = {
    id, life: source?.alive !== false ? occupantGenerationOf(source) : null,
    team: source?.team ?? entity.team ?? null,
  };
}

/**
 * Numeric entity fields a restored spec may not carry wrong-typed. makeEntity copies spec
 * fields verbatim, so a crafted or corrupted save record with hull:"junk" spawns an immortal
 * body (hull <= 0 never true) and rot:"junk" feeds NaN into interpolation/trig.
 */
export const RESTORED_NUMERIC_SPEC_FIELDS = [
  'rot', 'angVel', 'bank', 'pitch', 'radius', 'mass',
  'hull', 'hullMax', 'armorHp', 'armorMax', 'armorFlat',
  'shield', 'shieldMax', 'shieldRegenRate', 'shieldRegenDelay',
  'cap', 'capMax', 'capRegen', 'thrust', 'turnRate', 'maxSpeed', 'drag',
  'ttl', 'collisionMask', 'lastDamageT', 'team',
];

/** Drop any restored-spec numeric field that isn't a finite number so makeEntity defaults it. */
export function scrubRestoredNumericFields(spec) {
  for (const k of RESTORED_NUMERIC_SPEC_FIELDS) {
    if (spec[k] != null && !Number.isFinite(spec[k])) delete spec[k];
  }
  return spec;
}

/** Build a fully-formed simulation entity from a partial spec. Does not assign or insert an id. */
export function makeEntity(spec = {}, transforms = null) {
  // One literal holds every default field. Copying 45 fields onto an empty Object.create() shell
  // (the legacy shape) tips V8 into dictionary mode, so every `entity.x` read in every system was a
  // hash-table probe. Re-parenting the literal itself keeps it a fast object whose default fields
  // live in-object. Same own keys, order, values and prototype either way.
  // The stable literal also carries the fields the fight writes later. Adding those one at a time
  // forks the shared map until V8 deprecates it, and the next read of a station migrates the body
  // to dictionary mode. They have to be born inside the literal, not assigned afterwards.
  const fields = stableEntityFields(spec);
  // Column transforms: pos/prevPos/vel are views onto one slot of state.transforms (TARGET.md section 1).
  // Callers without a state (unit harnesses) or a full table get plain vectors rather than a failed spawn.
  let colPrev = null;
  if (transforms && transforms.count < transforms.capacity) {
    const slot = transforms.allocSlot(0);
    const pos = transforms.vec('pos', slot), vel = transforms.vec('vel', slot);
    pos.copy(fields.pos); vel.copy(fields.vel);
    colPrev = transforms.vec('prevPos', slot);
    fields.pos = pos; fields.vel = vel; fields.prevPos = colPrev;
  }
  const e = Object.setPrototypeOf(fields, ENTITY_PROTO);
  for (const k in spec) {
    if (k === 'pos' || k === 'vel' || k === 'rot') continue;
    if (k === 'flags' && spec.flags) { Object.assign(e.flags, spec.flags); continue; }
    e[k] = spec[k];
  }
  if (e.collisionMask === 0) e.collisionMask = DEFAULT_MASK[e.type] || 0;
  if (colPrev !== null && e.prevPos !== colPrev) { colPrev.copy(e.prevPos); e.prevPos = colPrev; }
  e.prevPos.copy(e.pos);
  e.prevRot = e.rot;
  e.prevBank = e.bank;
  e.prevPitch = e.pitch;
  // Shared accessors keep the entity's hidden class stable across spawns.
  Object.defineProperty(e, 'hp', HP_ACCESSOR);
  Object.defineProperty(e, 'maxHp', MAX_HP_ACCESSOR);
  declareStableHiddenSlots(e);
  return e;
}

const HP_ACCESSOR = Object.freeze({
  get() { return this.hull; }, set(v) { this.hull = v; }, configurable: true, enumerable: false,
});
const MAX_HP_ACCESSOR = Object.freeze({
  get() { return this.hullMax; }, set(v) { this.hullMax = v; }, configurable: true, enumerable: false,
});
const ACTIVITY_SLOT = Object.freeze({
  value: null, writable: true, configurable: true, enumerable: false,
});
const OCCUPANT_SLOT = Object.freeze({
  value: null, writable: true, configurable: true, enumerable: false,
});

// Only the write needs the world. The shared getter is a single field read,
// with no map lookup, slot check or per-entity closure. Keep the
// three vector references as ordinary data fields.
const ALIVE = Symbol('alive');
const DEATHS = Symbol('deaths');
const BOUND_ALIVE = Object.freeze({
  enumerable: true, configurable: true,
  get() { return this[ALIVE]; },
  set(value) {
    const was = this[ALIVE];
    if (was === value) return;
    this[ALIVE] = value;
    const deaths = this[DEATHS];
    if (!deaths) return;
    if (value) deaths.delete(this);
    else deaths.add(this);
  },
});

export function bindEntityLife(entity, deaths, alive) {
  Object.defineProperty(entity, ALIVE, { value: alive, writable: true });
  Object.defineProperty(entity, DEATHS, { value: deaths, writable: true });
  Object.defineProperty(entity, 'alive', BOUND_ALIVE);
  if (!alive) deaths.add(entity);
}

export function retireEntityLife(entity) {
  const deaths = entity && entity[DEATHS];
  if (!deaths) return;
  deaths.delete(entity);
  entity[DEATHS] = null;
}

// Staged publication and native custody snapshot only own data. Unwrap our
// exact accessor pair via its non-configurable backing field, never by
// dispatching a supplied getter. A plain field has a boolean writable flag,
// so replacing the pair with a data property also invalidates the snapshot.
export function entityFieldDescriptor(object, key) {
  const d = Object.getOwnPropertyDescriptor(object, key);
  if (key === 'alive' && d?.get === BOUND_ALIVE.get && d.set === BOUND_ALIVE.set) {
    const backing = Object.getOwnPropertyDescriptor(object, ALIVE);
    if (backing && 'value' in backing) {
      return { value: backing.value, enumerable: d.enumerable, configurable: d.configurable };
    }
  }
  return d;
}

export function hasBoundLife(entity) {
  return !!entity[DEATHS];
}

function stableEntityFields(spec) {
  return {
    id: 0, type: 'fx', alive: true, factionId: null,
    pos: v3(spec.pos), vel: v3(spec.vel), prevPos: new SimVector3(),
    rot: spec.rot || 0, prevRot: spec.rot || 0, angVel: 0,
    bank: 0, prevBank: 0, bankVel: 0,
    pitch: 0, prevPitch: 0,
    radius: 1, mass: defaultEntityMass(spec.type),
    hull: defaultEntityHull(spec.type), hullMax: defaultEntityHull(spec.type), armorHp: 0, armorMax: 0, armorFlat: 0,
    shield: 0, shieldMax: 0, shieldRegenRate: 0, shieldRegenDelay: 3, lastDamageT: -1e9,
    cap: 0, capMax: 0, capRegen: 0,
    thrust: 0, turnRate: 0, maxSpeed: 0, drag: 0,
    ttl: Infinity, collides: true, collisionMask: 0,
    team: 0, ownerId: null,
    flags: { boosting: false, docked: false, invuln: false, noInterp: false },
    data: null,
    physicsBody: undefined,
    presentationAdmission: undefined,
    homeSectorId: undefined,
    physicsSleeping: undefined,
    physicsIslandId: undefined,
    isPlayer: undefined,
    flightClass: undefined,
    flightModel: undefined,
    propulsion: undefined,
    boost: undefined,
    bankFactor: undefined,
    _indexSectorKey: undefined,
    _indexType: undefined,
    _indexActivityObjectSlotId: undefined,
    _indexActivityActorSlotId: undefined,
    _wrIndexStamp: undefined,
    _collisionProxyResolve: undefined,
    _physicsPartition: undefined,
    _wasBoosting: undefined,
    _nearWorkAlwaysAwake: undefined,
    _flightFrame: undefined,
    _killerId: undefined,
    physicsTelemetryRequested: undefined,
  };
}

function declareStableHiddenSlots(e) {
  Object.defineProperty(e, 'activity', ACTIVITY_SLOT);
  Object.defineProperty(e, 'occupantGeneration', OCCUPANT_SLOT);
}

const HEAP_NUM = new Float64Array(1);

// A large object literal locks the first value's representation. A later body that stores a
// float into a field born as a small integer deprecates that map, and the next property read
// migrates every station and rock into dictionary mode. Reading the number back out of a
// Float64Array keeps the field a heap number for every body, so the map stays fast.
function heapNum(value) {
  if (typeof value !== 'number') return value;
  HEAP_NUM[0] = value;
  return HEAP_NUM[0];
}

/**
 * Copy a constructed entity onto one literal so it does not keep makeEntity's map.
 * Nested pos/vel/data/flags/physicsBody keep their identity.
 */
function nullFactionFields(entity) {
  return {
    id: heapNum(entity.id), type: entity.type, factionId: entity.factionId ?? null,
    pos: entity.pos, vel: entity.vel, prevPos: entity.prevPos,
    rot: heapNum(entity.rot || 0), prevRot: heapNum(entity.prevRot || 0), angVel: heapNum(entity.angVel || 0),
    bank: heapNum(entity.bank || 0), prevBank: heapNum(entity.prevBank || 0), bankVel: heapNum(entity.bankVel || 0),
    pitch: heapNum(entity.pitch || 0), prevPitch: heapNum(entity.prevPitch || 0),
    radius: heapNum(entity.radius), mass: heapNum(entity.mass),
    hull: heapNum(entity.hull), hullMax: heapNum(entity.hullMax), armorHp: heapNum(entity.armorHp || 0), armorMax: heapNum(entity.armorMax || 0), armorFlat: heapNum(entity.armorFlat || 0),
    shield: heapNum(entity.shield || 0), shieldMax: heapNum(entity.shieldMax || 0), shieldRegenRate: heapNum(entity.shieldRegenRate || 0), shieldRegenDelay: heapNum(entity.shieldRegenDelay), lastDamageT: heapNum(entity.lastDamageT),
    cap: heapNum(entity.cap || 0), capMax: heapNum(entity.capMax || 0), capRegen: heapNum(entity.capRegen || 0),
    thrust: heapNum(entity.thrust || 0), turnRate: heapNum(entity.turnRate || 0), maxSpeed: heapNum(entity.maxSpeed || 0), drag: heapNum(entity.drag || 0),
    ttl: heapNum(entity.ttl), collides: entity.collides, collisionMask: heapNum(entity.collisionMask || 0),
    team: heapNum(entity.team), ownerId: entity.ownerId ?? null,
    flags: entity.flags, data: entity.data,
    physicsBody: entity.physicsBody,
    presentationAdmission: entity.presentationAdmission,
    homeSectorId: entity.homeSectorId,
    physicsSleeping: entity.physicsSleeping,
    physicsIslandId: entity.physicsIslandId,
    isPlayer: entity.isPlayer,
    flightClass: entity.flightClass,
    flightModel: entity.flightModel,
    propulsion: entity.propulsion,
    boost: entity.boost,
    bankFactor: entity.bankFactor,
    _indexSectorKey: entity._indexSectorKey,
    _indexType: entity._indexType,
    _indexActivityObjectSlotId: entity._indexActivityObjectSlotId,
    _indexActivityActorSlotId: entity._indexActivityActorSlotId,
    _wrIndexStamp: entity._wrIndexStamp,
    _collisionProxyResolve: entity._collisionProxyResolve,
    _physicsPartition: entity._physicsPartition,
    _wasBoosting: entity._wasBoosting,
    _nearWorkAlwaysAwake: entity._nearWorkAlwaysAwake,
    _flightFrame: entity._flightFrame,
    _killerId: entity._killerId,
    physicsTelemetryRequested: entity.physicsTelemetryRequested,
  };
}

// The player picks up flight fields (bank snaps, boost, a run-up counter) that the other
// faction ships never store. Sharing their map uses up its transitions and the next store
// normalizes the player to dictionary mode. This literal is only the player's.
function playerFields(entity) {
  return {
    id: heapNum(entity.id), type: entity.type, factionId: entity.factionId,
    pos: entity.pos, vel: entity.vel, prevPos: entity.prevPos,
    rot: heapNum(entity.rot || 0), prevRot: heapNum(entity.prevRot || 0), angVel: heapNum(entity.angVel || 0),
    bank: heapNum(entity.bank || 0), prevBank: heapNum(entity.prevBank || 0), bankVel: heapNum(entity.bankVel || 0),
    pitch: heapNum(entity.pitch || 0), prevPitch: heapNum(entity.prevPitch || 0),
    radius: heapNum(entity.radius), mass: heapNum(entity.mass),
    hull: heapNum(entity.hull), hullMax: heapNum(entity.hullMax), armorHp: heapNum(entity.armorHp || 0), armorMax: heapNum(entity.armorMax || 0), armorFlat: heapNum(entity.armorFlat || 0),
    shield: heapNum(entity.shield || 0), shieldMax: heapNum(entity.shieldMax || 0), shieldRegenRate: heapNum(entity.shieldRegenRate || 0), shieldRegenDelay: heapNum(entity.shieldRegenDelay), lastDamageT: heapNum(entity.lastDamageT),
    cap: heapNum(entity.cap || 0), capMax: heapNum(entity.capMax || 0), capRegen: heapNum(entity.capRegen || 0),
    thrust: heapNum(entity.thrust || 0), turnRate: heapNum(entity.turnRate || 0), maxSpeed: heapNum(entity.maxSpeed || 0), drag: heapNum(entity.drag || 0),
    ttl: heapNum(entity.ttl), collides: entity.collides, collisionMask: heapNum(entity.collisionMask || 0),
    team: heapNum(entity.team), ownerId: entity.ownerId ?? null,
    flags: entity.flags, data: entity.data,
    physicsBody: entity.physicsBody,
    presentationAdmission: entity.presentationAdmission,
    homeSectorId: entity.homeSectorId,
    physicsSleeping: entity.physicsSleeping,
    physicsIslandId: entity.physicsIslandId,
    isPlayer: entity.isPlayer,
    flightClass: entity.flightClass,
    flightModel: entity.flightModel,
    propulsion: entity.propulsion,
    boost: entity.boost,
    bankFactor: entity.bankFactor,
    _indexSectorKey: entity._indexSectorKey,
    _indexType: entity._indexType,
    _indexActivityObjectSlotId: entity._indexActivityObjectSlotId,
    _indexActivityActorSlotId: entity._indexActivityActorSlotId,
    _wrIndexStamp: entity._wrIndexStamp,
    _collisionProxyResolve: entity._collisionProxyResolve,
    _physicsPartition: entity._physicsPartition,
    _wasBoosting: entity._wasBoosting,
    _nearWorkAlwaysAwake: entity._nearWorkAlwaysAwake,
    _flightFrame: entity._flightFrame,
    _killerId: entity._killerId,
    physicsTelemetryRequested: entity.physicsTelemetryRequested,
    _playerSeal: 1,
  };
}

function stringFactionFields(entity) {
  return {
    id: heapNum(entity.id), type: entity.type, factionId: entity.factionId,
    pos: entity.pos, vel: entity.vel, prevPos: entity.prevPos,
    rot: heapNum(entity.rot || 0), prevRot: heapNum(entity.prevRot || 0), angVel: heapNum(entity.angVel || 0),
    bank: heapNum(entity.bank || 0), prevBank: heapNum(entity.prevBank || 0), bankVel: heapNum(entity.bankVel || 0),
    pitch: heapNum(entity.pitch || 0), prevPitch: heapNum(entity.prevPitch || 0),
    radius: heapNum(entity.radius), mass: heapNum(entity.mass),
    hull: heapNum(entity.hull), hullMax: heapNum(entity.hullMax), armorHp: heapNum(entity.armorHp || 0), armorMax: heapNum(entity.armorMax || 0), armorFlat: heapNum(entity.armorFlat || 0),
    shield: heapNum(entity.shield || 0), shieldMax: heapNum(entity.shieldMax || 0), shieldRegenRate: heapNum(entity.shieldRegenRate || 0), shieldRegenDelay: heapNum(entity.shieldRegenDelay), lastDamageT: heapNum(entity.lastDamageT),
    cap: heapNum(entity.cap || 0), capMax: heapNum(entity.capMax || 0), capRegen: heapNum(entity.capRegen || 0),
    thrust: heapNum(entity.thrust || 0), turnRate: heapNum(entity.turnRate || 0), maxSpeed: heapNum(entity.maxSpeed || 0), drag: heapNum(entity.drag || 0),
    ttl: heapNum(entity.ttl), collides: entity.collides, collisionMask: heapNum(entity.collisionMask || 0),
    team: heapNum(entity.team), ownerId: entity.ownerId ?? null,
    flags: entity.flags, data: entity.data,
    physicsBody: entity.physicsBody,
    presentationAdmission: entity.presentationAdmission,
    homeSectorId: entity.homeSectorId,
    physicsSleeping: entity.physicsSleeping,
    physicsIslandId: entity.physicsIslandId,
    isPlayer: entity.isPlayer,
    flightClass: entity.flightClass,
    flightModel: entity.flightModel,
    propulsion: entity.propulsion,
    boost: entity.boost,
    bankFactor: entity.bankFactor,
    _indexSectorKey: entity._indexSectorKey,
    _indexType: entity._indexType,
    _indexActivityObjectSlotId: entity._indexActivityObjectSlotId,
    _indexActivityActorSlotId: entity._indexActivityActorSlotId,
    _wrIndexStamp: entity._wrIndexStamp,
    _collisionProxyResolve: entity._collisionProxyResolve,
    _physicsPartition: entity._physicsPartition,
    _wasBoosting: entity._wasBoosting,
    _nearWorkAlwaysAwake: entity._nearWorkAlwaysAwake,
    _flightFrame: entity._flightFrame,
    _killerId: entity._killerId,
    physicsTelemetryRequested: entity.physicsTelemetryRequested,
    _factionSeal: 1,
  };
}

export function sealFastEntity(entity, table = null, slot = -1) {
  if (!entity || typeof entity !== 'object') return entity;
  const sealed = (entity.isPlayer === true
    ? playerFields
    : (typeof entity.factionId === 'string' ? stringFactionFields : nullFactionFields))(entity);
  for (const key of Object.keys(entity)) {
    if (key !== 'alive' && !Object.prototype.hasOwnProperty.call(sealed, key)) sealed[key] = entity[key];
  }
  Object.setPrototypeOf(sealed, ENTITY_PROTO);
  Object.defineProperty(sealed, 'hp', HP_ACCESSOR);
  Object.defineProperty(sealed, 'maxHp', MAX_HP_ACCESSOR);
  Object.defineProperty(sealed, 'activity', ACTIVITY_SLOT);
  sealed.activity = entity.activity ?? null;
  Object.defineProperty(sealed, 'occupantGeneration', OCCUPANT_SLOT);
  sealed.occupantGeneration = heapNum(entity.occupantGeneration ?? null);
  // Install alive once. Converting an existing own data property to an
  // accessor here would push every field on the live body into dictionary mode.
  if (table && slot >= 0) table.bind(sealed, slot, entity.id, entity.alive);
  else sealed.alive = entity.alive;
  return sealed;
}

function defaultEntityMass(type) {
  if (type === 'pickup') return 0.1;
  if (type === 'station' || type === 'planet') return 1e6;
  return 1;
}

function defaultEntityHull(type) {
  if (type === 'station' || type === 'planet') return 1e6;
  return 1;
}
