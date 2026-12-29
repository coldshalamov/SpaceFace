// Universal transform table + ColumnVec3 (TARGET.md section 1).
//
// Fixed-capacity Float64Array columns for every SimVector3 field makeEntity creates:
// pos, prevPos, vel (x/y/z each). Columns may live in external memory (the battle core's WASM
// memory) via { buffer, byteOffset }; they never grow, so views never detach.
//
// ORDER LIST RULE: an intrusive doubly linked list over slots (Int32Array next/prev, head, tail).
// allocSlot appends at the tail; freeSlot unlinks in O(1) without disturbing anyone else's
// relative order. A Map iterates in insertion order, delete removes the key, and re-set of a
// deleted key appends at the end: exactly append-on-alloc / unlink-on-free. (Re-allocating the
// same entityId after freeing is therefore at the tail, like Map delete-then-set.) No tombstones,
// no compaction, so iteration order never depends on when a compaction ran.
//
// SLOT RULE: freed slots are reused lowest-first (min-heap of freed slots; fresh slots come
// from a rising high-water mark, always above every freed slot).
//
// VIEW RULE: there is one ColumnVec3 per (field, slot). Freeing the slot retires it, whether or not
// the entity still holds it, so a vector replaced or kept by someone else never reaches the next
// tenant.
//
// POSE CHANGE LIST: slot s is listed while poseStamp[s] === poseEpoch. Writes through a pos or
// prevPos view list it; code that writes the columns directly calls notePose. The consumer opens a
// new window with beginPoseBoundary once pos and prevPos agree, so an unlisted slot has not moved.
//
// WORLD POSE LOG: the SG-02 owner needs the world's `pos` writes across steps (systems after
// physics write a pose that the next native sync must see). `notePose` appends each slot once per
// drain to `poseLog`; `drainPoseChanges` hands the slots to a visitor and opens the next drain.
// The solver's own writeback calls `notePoseWriteback`: it lists the slot for the pose-dirty pass
// but does not add it to the world log, and a writeback that lands over a logged world write marks
// that entry as writeback so the owner does not wake itself from its own solver pose.
import { SimVector3 } from './entity.js';

export const FIELD_NAMES = ['pos', 'prevPos', 'vel'];
const COLUMN_COUNT = FIELD_NAMES.length * 3 + 1; // + entityId column

export class TransformTable {
  /** Bytes the f64 columns need, so a caller can carve them out of WASM memory. */
  static byteLength(capacity) { return COLUMN_COUNT * capacity * 8; }

  constructor({ capacity = 4096, buffer = null, byteOffset = 0 } = {}) {
    this.capacity = capacity;
    this._carve(buffer || new ArrayBuffer(TransformTable.byteLength(capacity)), byteOffset);
    this._views = new Array(capacity * FIELD_NAMES.length);
    this.poseStamp = new Uint32Array(capacity);
    this.poseEpoch = 1;
    // World pose writes since the last drain. Capacity-1 entries: when every slot (or more)
    // moved, resolving the list costs as much as reseeding every binding once.
    this.poseLog = new Int32Array(Math.max(1, capacity - 1));
    // Generation of the slot at each packed append: retire bumps _slotGen, so a stale entry
    // left by a predecessor is skipped at drain even after the slot is re-marked (see drain).
    this._poseLogGen = new Uint32Array(this.poseLog.length);
    this._poseLogStamp = new Uint32Array(capacity);
    this.poseLogEpoch = 1;
    this.poseLogCount = 0;
    this.poseLogOverflow = false;
    this.poseWriteback = new Uint8Array(capacity);
    this._slotGen = new Uint32Array(capacity);
    this._bound = new WeakMap(); // entity -> last bound slot, checked against _owners
    this._owners = new Array(capacity);
    this._next = new Int32Array(capacity).fill(-1);
    this._prev = new Int32Array(capacity).fill(-1);
    this._live = new Uint8Array(capacity);
    this._heap = new Int32Array(capacity);
    this._heapSize = 0;
    this._fresh = 0;
    this.head = -1;
    this.tail = -1;
    this.count = 0;
  }

  /** Point the 10 columns at `buf` from `byteOffset` (pos xyz | prevPos xyz | vel xyz | entityId). */
  _carve(buf, byteOffset) {
    const capacity = this.capacity;
    this.buffer = buf;
    this.byteOffset = byteOffset;
    let o = byteOffset;
    const col = () => { const a = new Float64Array(buf, o, capacity); o += capacity * 8; return a; };
    this.pos = { x: col(), y: col(), z: col() };
    this.prevPos = { x: col(), y: col(), z: col() };
    this.vel = { x: col(), y: col(), z: col() };
    this.entityIds = col();
  }

  allocSlot(entityId) {
    let s;
    if (this._heapSize > 0) s = this._heapPop();
    else if (this._fresh < this.capacity) s = this._fresh++;
    else throw new RangeError('TransformTable full (capacity ' + this.capacity + ')');
    const { pos, prevPos, vel } = this; // spelled out: a lookup by field name costs more than the nine stores
    pos.x[s] = 0; pos.y[s] = 0; pos.z[s] = 0;
    prevPos.x[s] = 0; prevPos.y[s] = 0; prevPos.z[s] = 0;
    vel.x[s] = 0; vel.y[s] = 0; vel.z[s] = 0;
    this.entityIds[s] = entityId;
    this._live[s] = 1;
    this._prev[s] = this.tail;
    this._next[s] = -1;
    if (this.tail >= 0) this._next[this.tail] = s; else this.head = s;
    this.tail = s;
    this.count++;
    return s;
  }

  freeSlot(s) {
    if (!(s >= 0 && s < this.capacity) || !this._live[s]) return false;
    this._retireSlot(s);
    const p = this._prev[s], n = this._next[s];
    if (p >= 0) this._next[p] = n; else this.head = n;
    if (n >= 0) this._prev[n] = p; else this.tail = p;
    this._next[s] = -1; this._prev[s] = -1;
    this._live[s] = 0;
    this.count--;
    this._heapPush(s);
    return true;
  }

  // After a load the columns are reused from empty: rows, order links and every number.
  clear() {
    for (const s of this) {
      this._retireSlot(s);
      this._live[s] = 0;
    }
    for (let c = 0; c < COLUMN_COUNT; c++) {
      new Float64Array(this.buffer, this.byteOffset + c * this.capacity * 8, this._fresh).fill(0);
    }
    this._next.fill(-1, 0, this._fresh);
    this._prev.fill(-1, 0, this._fresh);
    this.head = this.tail = -1;
    this._heapSize = this._fresh = this.count = 0;
    this._resetPoseJournal();
  }

  isLive(s) { return s >= 0 && s < this.capacity && this._live[s] === 1; }
  /** Next slot in spawn order, or -1. Safe to call after freeing the current slot only if saved first. */
  nextOf(s) { return this._next[s]; }

  /** Slots in spawn order. */
  *[Symbol.iterator]() {
    for (let s = this.head; s >= 0;) { const n = this._next[s]; yield s; s = n; }
  }

  /** The ColumnVec3 over one field ('pos' | 'prevPos' | 'vel') of a slot. */
  vec(field, slot) {
    const i = FIELD_NAMES.indexOf(field) * this.capacity + slot;
    return this._views[i] ??= new ColumnVec3(this, this[field], slot);
  }

  /** Record that `entity` owns slot `s`, whatever vectors it holds later. */
  bind(entity, s, entityId) {
    if (this._owners[s] === entity) return;
    if (this._owners[s]) throw new Error('Transform slot already bound');
    this.entityIds[s] = entityId;
    this._owners[s] = entity;
    this._bound.set(entity, s);
  }
  /** The slot bound to `entity`: undefined if never bound, -1 if that slot has since been freed. */
  slotOfEntity(entity) {
    const s = this._bound.get(entity);
    if (s === undefined) return undefined;
    return this._owners[s] === entity ? s : -1;
  }

  /** List a slot whose pos/prevPos columns were written (the pose-dirty pass). A pos write also
   * belongs to the world pose log the SG-02 owner drains before its native sync. */
  notePose(s) { this.noteWorldPose(s); }
  noteWorldPose(s) {
    this.poseStamp[s] = this.poseEpoch;
    this.poseWriteback[s] = 0;
    if (this._poseLogStamp[s] === this.poseLogEpoch) return;
    this._poseLogStamp[s] = this.poseLogEpoch;
    if (this.poseLogCount < this.poseLog.length) {
      const i = this.poseLogCount++;
      this.poseLog[i] = s;
      this._poseLogGen[i] = this._slotGen[s];
    } else this.poseLogOverflow = true;
  }
  /** The solver wrote this pose back through the owner: list it for dirty publication, but keep
   * it out of the world pose log so the owner does not resync/wake itself. */
  notePoseWriteback(s) {
    this.poseStamp[s] = this.poseEpoch;
    this.poseWriteback[s] = 1;
  }
  /** Mark a non-world column write (prevPos) for the pose-dirty pass only. */
  notePoseStamp(s) { this.poseStamp[s] = this.poseEpoch; }
  /** Visit each world-written slot not superseded by a writeback, then open the next drain.
   * Request a reseed on overflow or if a still-listed entity lost its slot.
   * A removed entity needs no work. A replacement has its own generation and mark. */
  drainPoseChanges(visit, entities = null) {
    const log = this.poseLog, gens = this._poseLogGen, writeback = this.poseWriteback, count = this.poseLogCount;
    let reseed = false;
    try {
      for (let i = 0; i < count; i++) {
        const slot = log[i];
        if (gens[i] !== this._slotGen[slot]) {
          if (!this._live[slot] && entities?.has?.(this.entityIds[slot])) reseed = true;
          continue;
        }
        if (writeback[slot] !== 0) continue;
        visit(slot);
      }
    } finally {
      reseed ||= this.poseLogOverflow;
      this._resetPoseJournal();
    }
    return reseed;
  }
  _resetPoseJournal() {
    // Stale marks, including overflows, expire without a capacity sweep.
    this.poseLogCount = 0;
    this.poseLogOverflow = false;
    let next = (this.poseLogEpoch + 1) >>> 0;
    if (next === 0) { this._poseLogStamp.fill(0); next = 1; }
    this.poseLogEpoch = next;
  }
  beginPoseBoundary() {
    this.poseEpoch = (this.poseEpoch + 1) >>> 0;
    if (this.poseEpoch === 0) { this.poseStamp.fill(0); this.poseEpoch = 1; }
  }

  _retireSlot(s) {
    this._owners[s] = undefined;
    const views = this._views;
    for (let i = s; i < views.length; i += this.capacity) {
      const view = views[i];
      if (view === undefined) continue;
      ColumnVec3.retire(view);
      views[i] = undefined;
    }
    this.poseStamp[s] = 0;
    this.poseWriteback[s] = 0;
    this._poseLogStamp[s] = 0; // a rebound slot must append its own first mark, not inherit this entry
    this._slotGen[s]++;
  }

  _heapPush(v) {
    const h = this._heap; let i = this._heapSize++;
    while (i > 0) { const p = (i - 1) >> 1; if (h[p] <= v) break; h[i] = h[p]; i = p; }
    h[i] = v;
  }
  _heapPop() {
    const h = this._heap, top = h[0], last = h[--this._heapSize];
    const n = this._heapSize;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && h[c + 1] < h[c]) c++;
        if (h[c] >= last) break;
        h[i] = h[c]; i = c;
      }
      h[i] = last;
    }
    return top;
  }
}

/**
 * SimVector3 API over table columns. Arithmetic and operation order are copied verbatim from
 * SimVector3. Columns are Float64Array, so non-number inputs to set()/fromArray() are coerced
 * (undefined -> NaN) where SimVector3 would store them raw; simulation only writes numbers.
 * The constructor's finite check is intentionally not applied to columns (slot starts at 0).
 */
export class ColumnVec3 {
  #X; #Y; #Z; #s; #T; #P; #Pos; // #P: the table whose pose change list this view writes, or null

  // x/y/z are OWN enumerable accessors (shared getter/setter functions, so every view has one hidden
  // class). That keeps `{ ...e.pos }`, Object.assign({}, v), Object.keys, JSON.stringify and
  // structuredClone producing a plain {x,y,z} of the current values, exactly like SimVector3, while
  // the column arrays and slot stay private.
  static #XYZ = {
    x: { get() { return this.#X[this.#s]; }, set(v) { this.#X[this.#s] = v; this.#note(); }, enumerable: true, configurable: true },
    y: { get() { return this.#Y[this.#s]; }, set(v) { this.#Y[this.#s] = v; this.#note(); }, enumerable: true, configurable: true },
    z: { get() { return this.#Z[this.#s]; }, set(v) { this.#Z[this.#s] = v; this.#note(); }, enumerable: true, configurable: true },
  };

  constructor(table, columnSet, slot) {
    this.#T = table;
    this.#X = columnSet.x; this.#Y = columnSet.y; this.#Z = columnSet.z;
    this.#s = slot;
    this.#P = table !== null && columnSet !== table.vel ? table : null;
    this.#Pos = table !== null && columnSet === table.pos;
    // Install the three shared descriptors directly, avoiding a key-list walk per view.
    const xyz = ColumnVec3.#XYZ;
    Object.defineProperty(this, 'x', xyz.x);
    Object.defineProperty(this, 'y', xyz.y);
    Object.defineProperty(this, 'z', xyz.z);
  }

  #note() {
    const table = this.#P;
    if (table === null) return;
    if (this.#Pos) table.noteWorldPose(this.#s);
    else table.notePoseStamp(this.#s);
  }

  // A replaced accessor can run arbitrary code during native world publication.
  static ownsAxisSetter(view, key, setter) {
    return #s in view && ColumnVec3.#XYZ[key]?.set === setter;
  }

  /**
   * True when `pos` and `prevPos` are still one slot's own pose views in `table` and nothing listed
   * that slot since the last boundary. False for replaced, plain or retired vectors: compare those.
   */
  static poseUnwritten(table, pos, prevPos) {
    if (!(pos instanceof ColumnVec3) || !(prevPos instanceof ColumnVec3)) return false;
    const s = pos.#s;
    return pos.#P === table && prevPos.#P === table && prevPos.#s === s && table.poseStamp[s] !== table.poseEpoch;
  }

  // Compare through each view's own columns. A replaced or retired vector may
  // have a completely different slot from its neighbours, even on one entity.
  static planarMotion(vel, prev, x, z) {
    if (vel instanceof ColumnVec3 && prev instanceof ColumnVec3) {
      const s = vel.#s, vx = vel.#X[s] || 0, vz = vel.#Z[s] || 0;
      return vx * vx + vz * vz > 1e-8 || prev.#X[prev.#s] !== x || prev.#Z[prev.#s] !== z;
    }
    const vx = vel ? (+vel.x || 0) : 0, vz = vel ? (+vel.z || 0) : 0;
    return vx * vx + vz * vz > 1e-8 || !prev || prev.x !== x || prev.z !== z;
  }

  /** The table this view belongs to, or null for anything that is not a ColumnVec3. */
  static tableOf(v) { return v instanceof ColumnVec3 ? v.#T : null; }
  static slotOf(v) { return v instanceof ColumnVec3 ? (v.#T ? v.#s : 0) : -1; }
  static atSlot(v, table, slot) {
    return v instanceof ColumnVec3 && v.#T === table && v.#s === slot;
  }

  // The solver publishes planar motion without feeding its own pose log.
  // Either view can be independently replaced or retired. Resolve its live
  // slot exactly once and leave the altitude components untouched.
  static publishPlanar(pos, vel, x, z, vx, vz) {
    if (pos instanceof ColumnVec3 && pos.#T) {
      const table = pos.#T, s = pos.#s;
      table.pos.x[s] = x;
      table.pos.z[s] = z;
      table.notePoseWriteback(s);
    } else {
      pos.x = x;
      pos.z = z;
    }
    if (vel instanceof ColumnVec3 && vel.#T) {
      const columns = vel.#T.vel, s = vel.#s;
      columns.x[s] = vx;
      columns.z[s] = vz;
    } else {
      vel.x = vx;
      vel.z = vz;
    }
  }

  /**
   * The slot is being handed back: this view keeps its last values in private storage of its own
   * and stops touching the table. Anything still holding the view (an event payload, a record
   * that aliased entity.pos) reads the final value forever, never the slot's next tenant.
   */
  static #nextRetired = 64;
  static #retiredX; static #retiredY; static #retiredZ;

  static retire(v) {
    const x = v.#X[v.#s], y = v.#Y[v.#s], z = v.#Z[v.#s];
    // A retired vector remains independently writable. Never recycle a page:
    // the last retained receipt releases it, without pinning the whole world.
    if (ColumnVec3.#nextRetired === 64) {
      ColumnVec3.#retiredX = new Float64Array(64);
      ColumnVec3.#retiredY = new Float64Array(64);
      ColumnVec3.#retiredZ = new Float64Array(64);
      ColumnVec3.#nextRetired = 0;
    }
    v.#X = ColumnVec3.#retiredX; v.#Y = ColumnVec3.#retiredY; v.#Z = ColumnVec3.#retiredZ;
    v.#s = ColumnVec3.#nextRetired++; v.#T = null; v.#P = null;
    v.#X[v.#s] = x; v.#Y[v.#s] = y; v.#Z[v.#s] = z;
  }

  set(x, y, z) { const s = this.#s; this.#X[s] = x; this.#Y[s] = y; this.#Z[s] = z; this.#note(); return this; }
  setScalar(v) { const s = this.#s; this.#X[s] = v; this.#Y[s] = v; this.#Z[s] = v; this.#note(); return this; }
  setX(v) { this.#X[this.#s] = v; this.#note(); return this; }
  setY(v) { this.#Y[this.#s] = v; this.#note(); return this; }
  setZ(v) { this.#Z[this.#s] = v; this.#note(); return this; }
  copy(v) { const s = this.#s; this.#X[s] = v.x || 0; this.#Y[s] = v.y || 0; this.#Z[s] = v.z || 0; this.#note(); return this; }
  clone() { return new SimVector3(this.#X[this.#s], this.#Y[this.#s], this.#Z[this.#s]); }

  add(v) { const s = this.#s; this.#X[s] += v.x; this.#Y[s] += v.y; this.#Z[s] += v.z; this.#note(); return this; }
  addScalar(v) { const s = this.#s; this.#X[s] += v; this.#Y[s] += v; this.#Z[s] += v; this.#note(); return this; }
  addVectors(a, b) { const s = this.#s; this.#X[s] = a.x + b.x; this.#Y[s] = a.y + b.y; this.#Z[s] = a.z + b.z; this.#note(); return this; }
  addScaledVector(v, scale) {
    const s = this.#s;
    this.#X[s] += v.x * scale; this.#Y[s] += v.y * scale; this.#Z[s] += v.z * scale;
    this.#note(); return this;
  }
  sub(v) { const s = this.#s; this.#X[s] -= v.x; this.#Y[s] -= v.y; this.#Z[s] -= v.z; this.#note(); return this; }
  subVectors(a, b) { const s = this.#s; this.#X[s] = a.x - b.x; this.#Y[s] = a.y - b.y; this.#Z[s] = a.z - b.z; this.#note(); return this; }
  multiplyScalar(v) { const s = this.#s; this.#X[s] *= v; this.#Y[s] *= v; this.#Z[s] *= v; this.#note(); return this; }
  divideScalar(v) { return this.multiplyScalar(v !== 0 ? 1 / v : 0); }
  negate() { const s = this.#s; this.#X[s] = -this.#X[s]; this.#Y[s] = -this.#Y[s]; this.#Z[s] = -this.#Z[s]; this.#note(); return this; }

  dot(v) { const s = this.#s; return this.#X[s] * v.x + this.#Y[s] * v.y + this.#Z[s] * v.z; }
  lengthSq() { const s = this.#s, x = this.#X[s], y = this.#Y[s], z = this.#Z[s]; return x * x + y * y + z * z; }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() { return this.divideScalar(this.length() || 1); }
  setLength(length) { return this.normalize().multiplyScalar(length); }
  clampLength(min, max) {
    const length = this.length();
    return this.divideScalar(length || 1).multiplyScalar(Math.max(min, Math.min(max, length)));
  }

  distanceToSquared(v) {
    const s = this.#s;
    const dx = this.#X[s] - v.x, dy = this.#Y[s] - v.y, dz = this.#Z[s] - v.z;
    return dx * dx + dy * dy + dz * dz;
  }
  distanceTo(v) { return Math.sqrt(this.distanceToSquared(v)); }
  lerp(v, alpha) {
    const s = this.#s;
    this.#X[s] += (v.x - this.#X[s]) * alpha;
    this.#Y[s] += (v.y - this.#Y[s]) * alpha;
    this.#Z[s] += (v.z - this.#Z[s]) * alpha;
    this.#note(); return this;
  }
  lerpVectors(a, b, alpha) {
    const s = this.#s;
    this.#X[s] = a.x + (b.x - a.x) * alpha;
    this.#Y[s] = a.y + (b.y - a.y) * alpha;
    this.#Z[s] = a.z + (b.z - a.z) * alpha;
    this.#note(); return this;
  }

  equals(v) { const s = this.#s; return this.#X[s] === v.x && this.#Y[s] === v.y && this.#Z[s] === v.z; }
  fromArray(a, offset = 0) { const s = this.#s; this.#X[s] = a[offset]; this.#Y[s] = a[offset + 1]; this.#Z[s] = a[offset + 2]; this.#note(); return this; }
  toArray(a = [], offset = 0) { const s = this.#s; a[offset] = this.#X[s]; a[offset + 1] = this.#Y[s]; a[offset + 2] = this.#Z[s]; return a; }
}
Object.defineProperty(ColumnVec3.prototype, 'isVector3', { value: true, enumerable: false });

/** Record which entity owns an entity's transform slot (the table's entityId column). */
export function bindEntityTransform(table, entity, id) {
  const p = entity && entity.pos;
  if (table && ColumnVec3.tableOf(p) === table) table.bind(entity, ColumnVec3.slotOf(p), id);
}

/**
 * An entity left the world: give its slot back, exactly once. The slot's views are retired (they
 * keep their last values), so a receipt or queued event that still reads entity.pos after the
 * removal sees what it saw before the table existed, never a reused slot's new tenant.
 * A bound entity frees its own slot even after it replaced every vector; an unbound one (no world
 * spawn) is found by the views it still holds. Returns true when a slot was freed.
 */
export function releaseEntityTransform(table, entity) {
  if (!table || !entity) return false;
  let slot = table.slotOfEntity(entity);
  if (slot === undefined) {
    slot = -1;
    for (const f of FIELD_NAMES) {
      // An unbound staged spawn can be aborting precisely because someone
      // replaced this field with an accessor. Never dispatch it on cleanup.
      const v = Object.getOwnPropertyDescriptor(entity, f)?.value;
      if (ColumnVec3.tableOf(v) === table) { slot = ColumnVec3.slotOf(v); break; }
    }
  }
  return slot >= 0 && table.freeSlot(slot);
}

/** Slots per GameState: far above the worst fight (60 ships, 300 rocks, 2,000 bullets) with headroom. */
export const ENTITY_TRANSFORM_CAPACITY = 16384;

// Page mirrors and synchronous tools have ordinary columns. Only the simulation
// worker supplies a native table at state construction.
export function createEntityTransforms() {
  return new TransformTable({ capacity: ENTITY_TRANSFORM_CAPACITY });
}

/** Clear this state's rows without claiming another state's storage. */
export function resetEntityTransforms(state) {
  if (!state) return;
  if (state.transforms?.clear) state.transforms.clear();
  else state.transforms = createEntityTransforms();
}
