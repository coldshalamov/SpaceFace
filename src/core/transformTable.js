// Universal transform table + ColumnVec3 (TARGET.md section 1).
//
// Fixed-capacity Float64Array columns for every SimVector3 field makeEntity creates:
// pos, prevPos, vel (x/y/z each). Columns may live in external memory (a crowd-core WASM
// buffer) via { buffer, byteOffset }; they never grow, so views never detach.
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
import { SimVector3 } from './entity.js';

export const FIELD_NAMES = ['pos', 'prevPos', 'vel'];
const COLUMN_COUNT = FIELD_NAMES.length * 3 + 1; // + entityId column

export class TransformTable {
  /** Bytes the f64 columns need, so a caller can carve them out of WASM memory. */
  static byteLength(capacity) { return COLUMN_COUNT * capacity * 8; }

  constructor({ capacity = 4096, buffer = null, byteOffset = 0 } = {}) {
    this.capacity = capacity;
    this._carve(buffer || new ArrayBuffer(TransformTable.byteLength(capacity)), byteOffset);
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
    for (const f of FIELD_NAMES) { const c = this[f]; c.x[s] = 0; c.y[s] = 0; c.z[s] = 0; }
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
    const p = this._prev[s], n = this._next[s];
    if (p >= 0) this._next[p] = n; else this.head = n;
    if (n >= 0) this._prev[n] = p; else this.tail = p;
    this._next[s] = -1; this._prev[s] = -1;
    this._live[s] = 0;
    this.count--;
    this._heapPush(s);
    return true;
  }

  isLive(s) { return s >= 0 && s < this.capacity && this._live[s] === 1; }
  /** Next slot in spawn order, or -1. Safe to call after freeing the current slot only if saved first. */
  nextOf(s) { return this._next[s]; }

  /** Slots in spawn order. */
  *[Symbol.iterator]() {
    for (let s = this.head; s >= 0;) { const n = this._next[s]; yield s; s = n; }
  }

  /** A ColumnVec3 over one field ('pos' | 'prevPos' | 'vel') of a slot. */
  vec(field, slot) { return new ColumnVec3(this, this[field], slot); }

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
  #X; #Y; #Z; #s; #T;

  // x/y/z are OWN enumerable accessors (shared getter/setter functions, so every view has one hidden
  // class). That keeps `{ ...e.pos }`, Object.assign({}, v), Object.keys, JSON.stringify and
  // structuredClone producing a plain {x,y,z} of the current values, exactly like SimVector3, while
  // the column arrays and slot stay private.
  static #XYZ = {
    x: { get() { return this.#X[this.#s]; }, set(v) { this.#X[this.#s] = v; }, enumerable: true, configurable: true },
    y: { get() { return this.#Y[this.#s]; }, set(v) { this.#Y[this.#s] = v; }, enumerable: true, configurable: true },
    z: { get() { return this.#Z[this.#s]; }, set(v) { this.#Z[this.#s] = v; }, enumerable: true, configurable: true },
  };

  constructor(table, columnSet, slot) {
    this.#T = table;
    this.#X = columnSet.x; this.#Y = columnSet.y; this.#Z = columnSet.z;
    this.#s = slot;
    Object.defineProperties(this, ColumnVec3.#XYZ);
  }

  /** The table this view belongs to, or null for anything that is not a ColumnVec3. */
  static tableOf(v) { return v instanceof ColumnVec3 ? v.#T : null; }
  static slotOf(v) { return v instanceof ColumnVec3 ? v.#s : -1; }

  /**
   * The slot is being handed back: this view keeps its last values in private storage of its own
   * and stops touching the table. Anything still holding the view (an event payload, a record
   * that aliased entity.pos) reads the final value forever, never the slot's next tenant.
   */
  static retire(v) {
    const x = v.#X[v.#s], y = v.#Y[v.#s], z = v.#Z[v.#s];
    v.#X = new Float64Array(1); v.#Y = new Float64Array(1); v.#Z = new Float64Array(1);
    v.#X[0] = x; v.#Y[0] = y; v.#Z[0] = z;
    v.#s = 0; v.#T = null;
  }

  /**
   * The view's table moved its columns (a lane-core table handing its storage back,
   * coreTransformTable.js evict): keep the slot, read and write `columnSet` from now on.
   */
  static rebind(v, table, columnSet) {
    v.#T = table; v.#X = columnSet.x; v.#Y = columnSet.y; v.#Z = columnSet.z;
  }

  set(x, y, z) { const s = this.#s; this.#X[s] = x; this.#Y[s] = y; this.#Z[s] = z; return this; }
  setScalar(v) { const s = this.#s; this.#X[s] = v; this.#Y[s] = v; this.#Z[s] = v; return this; }
  setX(v) { this.#X[this.#s] = v; return this; }
  setY(v) { this.#Y[this.#s] = v; return this; }
  setZ(v) { this.#Z[this.#s] = v; return this; }
  copy(v) { const s = this.#s; this.#X[s] = v.x || 0; this.#Y[s] = v.y || 0; this.#Z[s] = v.z || 0; return this; }
  clone() { return new SimVector3(this.#X[this.#s], this.#Y[this.#s], this.#Z[this.#s]); }

  add(v) { const s = this.#s; this.#X[s] += v.x; this.#Y[s] += v.y; this.#Z[s] += v.z; return this; }
  addScalar(v) { const s = this.#s; this.#X[s] += v; this.#Y[s] += v; this.#Z[s] += v; return this; }
  addVectors(a, b) { const s = this.#s; this.#X[s] = a.x + b.x; this.#Y[s] = a.y + b.y; this.#Z[s] = a.z + b.z; return this; }
  addScaledVector(v, scale) {
    const s = this.#s;
    this.#X[s] += v.x * scale; this.#Y[s] += v.y * scale; this.#Z[s] += v.z * scale;
    return this;
  }
  sub(v) { const s = this.#s; this.#X[s] -= v.x; this.#Y[s] -= v.y; this.#Z[s] -= v.z; return this; }
  subVectors(a, b) { const s = this.#s; this.#X[s] = a.x - b.x; this.#Y[s] = a.y - b.y; this.#Z[s] = a.z - b.z; return this; }
  multiplyScalar(v) { const s = this.#s; this.#X[s] *= v; this.#Y[s] *= v; this.#Z[s] *= v; return this; }
  divideScalar(v) { return this.multiplyScalar(v !== 0 ? 1 / v : 0); }
  negate() { const s = this.#s; this.#X[s] = -this.#X[s]; this.#Y[s] = -this.#Y[s]; this.#Z[s] = -this.#Z[s]; return this; }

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
    return this;
  }
  lerpVectors(a, b, alpha) {
    const s = this.#s;
    this.#X[s] = a.x + (b.x - a.x) * alpha;
    this.#Y[s] = a.y + (b.y - a.y) * alpha;
    this.#Z[s] = a.z + (b.z - a.z) * alpha;
    return this;
  }

  equals(v) { const s = this.#s; return this.#X[s] === v.x && this.#Y[s] === v.y && this.#Z[s] === v.z; }
  fromArray(a, offset = 0) { const s = this.#s; this.#X[s] = a[offset]; this.#Y[s] = a[offset + 1]; this.#Z[s] = a[offset + 2]; return this; }
  toArray(a = [], offset = 0) { const s = this.#s; a[offset] = this.#X[s]; a[offset + 1] = this.#Y[s]; a[offset + 2] = this.#Z[s]; return a; }
}
Object.defineProperty(ColumnVec3.prototype, 'isVector3', { value: true, enumerable: false });

/** Record which entity owns an entity's transform slot (the table's entityId column). */
export function bindEntityTransform(table, entity, id) {
  const p = entity && entity.pos;
  if (table && ColumnVec3.tableOf(p) === table) table.entityIds[ColumnVec3.slotOf(p)] = id;
}

/**
 * An entity left the world: give its slot back, exactly once. Its views are retired (they keep
 * their last values), so a receipt or queued event that still reads entity.pos after the removal
 * sees what it saw before the table existed, never a reused slot's new tenant.
 * Returns true when a slot was freed.
 */
export function releaseEntityTransform(table, entity) {
  if (!table || !entity) return false;
  let slot = -1;
  for (const f of FIELD_NAMES) {
    const v = entity[f];
    if (ColumnVec3.tableOf(v) === table) { if (slot < 0) slot = ColumnVec3.slotOf(v); ColumnVec3.retire(v); }
  }
  return slot >= 0 && table.freeSlot(slot);
}

/** Slots per GameState: far above the worst fight (60 ships, 300 rocks, 2,000 bullets) with headroom. */
export const ENTITY_TRANSFORM_CAPACITY = 16384;

// The lane's crowd core owns the transform table once it has loaded (TARGET.md section 1): its
// columns are core memory and its slot allocator / spawn order are the core's. The core module
// registers itself here (src/core/crowdCore/coreTransformTable.js) so this file never imports it:
// CoreTransformTable extends TransformTable, and a static import back would be a load-order cycle.
let laneTables = null;
/** `make(claim)` returns a core-backed table, or null when the core is not ready or not free. */
export function registerLaneTransforms(make) { laneTables = typeof make === 'function' ? make : null; }

/**
 * The table a GameState owns: the lane core's when it is loaded and no other table holds it, else
 * a plain JS table. Both follow the same slot and order rules with the same f64 values, so which
 * one a state got never changes a replay. `claim: true` takes the core from whoever holds it (the
 * previous holder keeps working on a JS copy of its slots).
 */
export function createEntityTransforms({ claim = false } = {}) {
  const t = laneTables !== null ? laneTables(claim === true) : null;
  return t || new TransformTable({ capacity: ENTITY_TRANSFORM_CAPACITY });
}

/**
 * Call right after state.entities.clear(): every entity is gone, so the whole table starts over.
 * This is where a state adopts the lane core (a table made before the core loaded included).
 * Old corpses keep their views onto the old table's arrays, which stay alive while referenced:
 * when the old table was the core's, it first moves its slots to JS arrays of its own and rebinds
 * every view, so a corpse never reads the next run's tenant of its slot.
 */
export function resetEntityTransforms(state) {
  if (state) state.transforms = createEntityTransforms({ claim: true });
}
