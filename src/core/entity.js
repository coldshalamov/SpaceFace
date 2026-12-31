// Canonical simulation entity factory + type/mask constants (ARCHITECTURE §3.4.1).
//
// This module is deliberately renderer-free. Simulation vectors are small data objects with the
// handful of vector operations gameplay systems need; no Three.js class crosses the sim boundary.
// Renderer attachments are kept in a WeakMap compatibility membrane, outside the authoritative
// entity graph. Legacy render code may still address entity.mesh/entity.view while it migrates to
// its own id -> view registry, but those references are never enumerable, cloneable, or serializable.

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

// An encounter knows its cast by number for as long as it runs. If a dead member's number went to
// the next body born, the encounter would find that stranger alive and never learn of the death.
// Ships it was given already flying (the Ceres pack) carry no stamp, only a place on its roster.
export function liveEncounterHoldsId(state, entity) {
  const director = state.encounterDirector;
  const runs = (encounterId) => encounterId != null && !!director?.live?.[encounterId];
  return runs(director?.squadMembership?.[entity.id])
    || runs(entity.data?.encounterId ?? entity.data?.ai?.encounterId);
}

function dressingLedgerHoldsId(world, id) {
  return !!world && (ledgerTableHoldsId(world.dressing, id)
    || ledgerTableHoldsId(world.asteroidField, id));
}

/** Consume one id from the authoritative simulation allocator. */
export function allocateEntityId(state) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('allocateEntityId requires simulation state');
  }
  const entities = state.entities instanceof Map ? state.entities : null;
  // Restore-scoped saved entity ids: a sector rebuild runs before the saved bodies are
  // respawned, so it must not hand their numbers to a regenerated body.
  const reserved = state.restoreReservedEntityIds;
  const chunkReserved = (reserved === false && state.restoreChunkReservedIds instanceof Set)
    ? state.restoreChunkReservedIds : null;
  while (Array.isArray(state.freeIds) && state.freeIds.length > 0) {
    const recycled = state.freeIds.pop();
    // A recycled id is only free when it is a usable positive integer that no live entity
    // or world-ledger row still addresses; anything else is consumed and skipped.
    if (!Number.isSafeInteger(recycled) || recycled < 1) continue;
    if (ledgerTableHoldsId(state.world?.farActors, recycled)) continue;
    if (reserved !== false && dressingLedgerHoldsId(state.world, recycled)) continue;
    if (entities && entities.has(recycled)) continue;
    if (reserved instanceof Set && reserved.has(recycled)) continue;
    if (chunkReserved && chunkReserved.has(recycled)) continue;
    return recycled;
  }
  if (!Number.isSafeInteger(state.nextEntityId) || state.nextEntityId < 1) {
    throw new TypeError('allocateEntityId requires a positive integer nextEntityId');
  }
  let id = state.nextEntityId;
  while (ledgerTableHoldsId(state.world?.farActors, id)
    || (reserved !== false && dressingLedgerHoldsId(state.world, id)) || (entities && entities.has(id))
    || (reserved instanceof Set && reserved.has(id)) || (chunkReserved && chunkReserved.has(id))) {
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

// Activity already receives lifecycle events from core. Keep only the IDs
// that could have lost an occupant, including direct map edits by other
// writers. A new ID cannot displace a record. There is one draining reader.
// Private fields stay outside enumeration, serialization and staged snapshots.
export class EntityRoster extends Map {
  #vacated = new Set();
  set(id, body) {
    if (this.has(id)) this.#vacated.add(id);
    return super.set(id, body);
  }
  delete(id) {
    if (!super.delete(id)) return false;
    this.#vacated.add(id);
    return true;
  }
  clear() {
    for (const id of this.keys()) this.#vacated.add(id);
    super.clear();
  }
  get vacatedIds() { return this.#vacated; }
}

// Only things released into flight carry vertical momentum. A placed
// fixture stays on its deck even if the author sampled a raised ship.
const AIRBORNE_FREIGHT = new Set([
  'cut_panel', 'pull_module', 'decode_blackbox', 'vent_reactor',
  'jettisoned_cargo', 'civilian_manifest',
]);
export function looseFlightBody(body) {
  if (body.type === 'pickup') return true;
  if (body.type === 'debris') return body.data?.detachedBossPlate === true;
  if (body.type === 'asteroid') return body.data?.isChunk === true;
  if (body.type === 'payload') return AIRBORNE_FREIGHT.has(body.data?.payloadType);
  if (body.type !== 'wreck') return false;
  const d = body.data;
  return d?.killedAt != null || d?.physicalBreakup === true || d?.parentType === 'ship'
    || d?.swarmBossChunk === true || d?.mawHalf === true || d?.isChunk === true || !!d?.capitalPlate;
}

export function hasLaunchHeight(body) {
  return body.type === 'ship' || body.type === 'drone' || looseFlightBody(body)
    || (body.type === 'wreck' && body.data?.towLift === true)
    || (body.type === 'payload' && body.data?.payloadType === 'charge_cell');
}

// makeEntity always replaces these below its copy loop. Storing the spec's value first would only fork the layout.
const MADE_BELOW = new Set(['hp', 'maxHp', '_collisionProxyResolve', 'activity', 'occupantGeneration', 'secondRinseMotionFrame']);

/** Build a fully-formed simulation entity from a partial spec. Does not assign or insert an id. */
export function makeEntity(spec = {}, transforms = null) {
  // Build the actual live body once. Column-backed bodies never allocate
  // temporary vectors. Plain bodies use the same layout when the table fills.
  const { pos: start, vel: velocity } = spec;
  const slot = transforms && transforms.count < transforms.capacity ? transforms.allocSlot(0) : -1;
  const pos = slot >= 0 ? transforms.vec('pos', slot) : new SimVector3();
  const vel = slot >= 0 ? transforms.vec('vel', slot) : new SimVector3();
  const prevPos = slot >= 0 ? transforms.vec('prevPos', slot) : new SimVector3();
  // Guided rounds and special ordnance use this constructor instead of
  // makeGunBoltView. Retain their explicitly authored 3D launch segment.
  const airborne = spec.type === 'vectormine' || spec.type === 'charge' || spec.type === 'massSeed'
    || (spec.type === 'projectile' && (spec.data?.spawnPos?.y != null || velocity?.y));
  const height = (airborne || hasLaunchHeight(spec)) && Number.isFinite(start?.y) ? start.y : 0;
  // Floor gravity and free-flight sites need the actual velocity on entry.
  // The ordinary lane solver holds the launch height after that first solve.
  const rise = Number.isFinite(velocity?.y) && (airborne || looseFlightBody(spec) || spec.data?.towLift) ? velocity.y : 0;
  pos.set(start?.x || 0, height, start?.z || 0);
  vel.set(velocity?.x || 0, rise, velocity?.z || 0);
  const e = stableEntityFields(spec, pos, vel, prevPos);
  for (const k in spec) {
    if (k === 'pos' || k === 'vel' || k === 'prevPos' || k === 'rot' || MADE_BELOW.has(k)) continue;
    if (k === 'flags' && spec.flags) { Object.assign(e.flags, spec.flags); continue; }
    e[k] = spec[k];
  }
  if (e.collisionMask === 0) e.collisionMask = DEFAULT_MASK[e.type] || 0;
  e.prevPos.copy(e.pos);
  e.prevRot = e.rot;
  e.prevBank = e.bank;
  e.prevPitch = e.pitch;
  // Shared accessors keep the entity's hidden class stable across spawns.
  Object.defineProperty(e, 'hp', HP_ACCESSOR);
  Object.defineProperty(e, 'maxHp', MAX_HP_ACCESSOR);
  // A collision cache must start non-enumerable. Changing that attribute on
  // a live body moves every property into dictionary storage in V8.
  Object.defineProperty(e, '_collisionProxyResolve', HIDDEN_SLOT);
  Object.defineProperty(e, 'activity', HIDDEN_SLOT);
  Object.defineProperty(e, 'occupantGeneration', HIDDEN_SLOT);
  // Sent to the page to move one moored skiff; never part of the body a save walks.
  Object.defineProperty(e, 'secondRinseMotionFrame', UNSET_HIDDEN_SLOT);
  return e;
}

const HP_ACCESSOR = Object.freeze({
  get() { return this.hull; }, set(v) { this.hull = v; }, configurable: true, enumerable: false,
});
const MAX_HP_ACCESSOR = Object.freeze({
  get() { return this.hullMax; }, set(v) { this.hullMax = v; }, configurable: true, enumerable: false,
});
const HIDDEN_SLOT = Object.freeze({
  value: null, writable: true, configurable: true, enumerable: false,
});
const UNSET_HIDDEN_SLOT = Object.freeze({
  value: undefined, writable: true, configurable: true, enumerable: false,
});

function stableEntityFields(spec, pos, vel, prevPos) {
  return {
    __proto__: ENTITY_PROTO,
    id: heapNum(0), type: 'fx', alive: true, factionId: null,
    pos, vel, prevPos,
    rot: heapNum(spec.rot || 0), prevRot: heapNum(spec.rot || 0), angVel: heapNum(0),
    bank: heapNum(0), prevBank: heapNum(0), bankVel: heapNum(0),
    pitch: heapNum(0), prevPitch: heapNum(0),
    radius: heapNum(1), mass: heapNum(defaultEntityMass(spec.type)),
    hull: heapNum(defaultEntityHull(spec.type)), hullMax: heapNum(defaultEntityHull(spec.type)), armorHp: heapNum(0), armorMax: heapNum(0), armorFlat: heapNum(0),
    shield: heapNum(0), shieldMax: heapNum(0), shieldRegenRate: heapNum(0), shieldRegenDelay: heapNum(3), lastDamageT: heapNum(-1e9),
    cap: heapNum(0), capMax: heapNum(0), capRegen: heapNum(0),
    thrust: heapNum(0), turnRate: heapNum(0), maxSpeed: heapNum(0), drag: heapNum(0),
    ttl: Infinity, collides: true, collisionMask: heapNum(0),
    team: heapNum(0), ownerId: null,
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
    _physicsPartition: undefined,
    _coasting: undefined,
    _wasBoosting: undefined,
    _nearWorkAlwaysAwake: undefined,
    _flightFrame: undefined,
    _killerId: undefined,
    physicsTelemetryRequested: undefined,
    _sfNpcFieldData: undefined, _sfNpcFieldAi: undefined,
    _sfNpcFieldRole: undefined, _sfNpcFieldRoleCached: undefined,
    _noMesh: undefined, _invulnUntil: undefined, _breakRoll: undefined,
    name: undefined, heat: undefined,
    // Some bodies get these later. Added late, each order of arrival is another layout, and past four layouts
    // every read of a live body anywhere takes the slow road. Clear them with undefined, never with delete.
    quat: undefined, carry: undefined, _nozzleControl: undefined, _levelTick: undefined, _bowTick: undefined,
    combatSpeed: undefined, tetherable: undefined, immortal: undefined, stableEntityKey: undefined, _flightFrameTravel: undefined,
  };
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

// The first few reads can still hand back a small integer, before V8 has set up the typed-array read. The first
// body built, the player's ship, then lost its fast layout for the whole run. Take those reads here instead.
for (let i = 0; i < 16; i++) heapNum(i + 0.5);

function defaultEntityMass(type) {
  if (type === 'pickup') return 0.1;
  if (type === 'station' || type === 'planet') return 1e6;
  return 1;
}

function defaultEntityHull(type) {
  if (type === 'station' || type === 'planet') return 1e6;
  return 1;
}
