// A src/core/transformTable.js TransformTable whose columns are the crowd core's linear memory and
// whose slot allocator / spawn-order list is the core's (so there is exactly one owner of both).
// ColumnVec3 views made by `vec(field, slot)` therefore read/write the very memory the core steps.
//
// ONE HOLDER. A core's transform storage belongs to one table at a time (`core.transformHolder`).
// A new table on the same core evicts the holder first: the holder copies its live slots, spawn
// order and free-slot set into JS arrays of its own and rebinds every view it handed out, then
// carries on as a plain TransformTable with the same contents. So a second GameState in one lane
// (a throwaway, a replay harness, a test) can never alias the first one's entities, and a run
// reset's old corpses keep their final values instead of reading the next run's tenants.
import { ColumnVec3, FIELD_NAMES, TransformTable, registerLaneTransforms } from '../transformTable.js';
import { laneCore, preloadLaneCore } from './loader.js';

const XF_TABLE = 6;
const FIELD_INDEX = { pos: 0, prevPos: 1, vel: 2 };

export class CoreTransformTable extends TransformTable {
  constructor(core) {
    const { capacity, byteOffset, buffer } = core.transformColumns();
    super({ capacity, buffer, byteOffset });
    const holder = core.transformHolder;
    if (holder && holder !== this) holder.evict();
    core.reset();
    this.core = core;
    this._xf = core.xf;
    // The views this table handed out, by field and slot, so an eviction can rebind them.
    this._views = new Array(capacity * FIELD_NAMES.length);
    core.transformHolder = this;
  }
  // head/tail/count are plain fields in the base class; the core owns them while this table holds
  // it, so writes are swallowed and reads go to the core. After an eviction they are own values.
  get head() { return this.core ? this.core.head(XF_TABLE) : this._head; }
  set head(v) { if (!this.core) this._head = v; }
  get tail() { return this.core ? this.core.tail(XF_TABLE) : this._tail; }
  set tail(v) { if (!this.core) this._tail = v; }
  get count() { return this.core ? this.core.count(XF_TABLE) : this._count; }
  set count(v) { if (!this.core) this._count = v; }

  /** True while this table's columns are the core's memory. */
  get coreBacked() { return !!this.core; }

  allocSlot(entityId) {
    if (!this.core) return super.allocSlot(entityId);
    // The core traps on overflow; keep TransformTable's catchable error instead.
    if (this.core.count(XF_TABLE) >= this.capacity) throw new RangeError('TransformTable full (capacity ' + this.capacity + ')');
    return this.core.xfAlloc(entityId);
  }
  freeSlot(s) {
    if (!this.core) return super.freeSlot(s);
    if (!(s >= 0 && s < this.capacity) || this._xf.live[s] !== 1) return false;
    if (this.core.xfFree(s) !== 1) return false;
    const cap = this.capacity, views = this._views;
    for (let f = 0; f < FIELD_NAMES.length; f++) views[f * cap + s] = undefined;
    return true;
  }
  isLive(s) {
    if (!this.core) return super.isLive(s);
    return s >= 0 && s < this.capacity && this._xf.live[s] === 1;
  }
  nextOf(s) { return this.core ? this._xf.next[s] : super.nextOf(s); }
  *[Symbol.iterator]() {
    if (!this.core) { yield* super[Symbol.iterator](); return; }
    const next = this._xf.next;
    for (let s = this.head; s >= 0;) { const n = next[s]; yield s; s = n; }
  }
  vec(field, slot) {
    const v = super.vec(field, slot);
    if (this.core) this._views[FIELD_INDEX[field] * this.capacity + slot] = v;
    return v;
  }

  /**
   * Hand the core back: copy the live columns, spawn order and free-slot set into JS storage of
   * this table's own and rebind every view still on a live slot. Afterwards the table is a plain
   * TransformTable with identical contents and identical future slot choices.
   */
  evict() {
    const core = this.core;
    if (!core) return;
    const cap = this.capacity, xf = this._xf;
    const high = core.high(XF_TABLE);
    const head = core.head(XF_TABLE), tail = core.tail(XF_TABLE), count = core.count(XF_TABLE);
    const from = { pos: this.pos, prevPos: this.prevPos, vel: this.vel, entityIds: this.entityIds };
    this._carve(new ArrayBuffer(TransformTable.byteLength(cap)), 0);
    for (const f of FIELD_NAMES) {
      for (const a of ['x', 'y', 'z']) this[f][a].set(from[f][a].subarray(0, high));
    }
    this.entityIds.set(from.entityIds.subarray(0, high));
    this._next.set(xf.next); this._prev.set(xf.prev); this._live.set(xf.live);
    // Fresh slots come from the high-water mark; every free slot below it is in the heap. Pushing
    // them in ascending order is a valid min-heap, and lowest-first reuse only depends on the set.
    this._heapSize = 0;
    for (let s = 0; s < high; s++) if (xf.live[s] !== 1) this._heapPush(s);
    this._fresh = high;
    const views = this._views;
    this.core = null; this._xf = null; this._views = null;
    this.head = head; this.tail = tail; this.count = count;
    for (let fi = 0; fi < FIELD_NAMES.length; fi++) {
      const columns = this[FIELD_NAMES[fi]];
      for (let s = head; s >= 0; s = this._next[s]) {
        const v = views[fi * cap + s];
        if (v !== undefined && ColumnVec3.tableOf(v) === this && ColumnVec3.slotOf(v) === s) ColumnVec3.rebind(v, this, columns);
      }
    }
    if (core.transformHolder === this) core.transformHolder = null;
  }
}

// createEntityTransforms() / resetEntityTransforms() reach the lane core through this hook.
registerLaneTransforms((claim) => {
  const core = laneCore();
  if (core === null) return null;
  if (!claim && core.transformHolder) return null; // another state holds it: this one runs on JS
  return new CoreTransformTable(core);
});

/**
 * Load the lane core (once) so the next resetEntityTransforms adopts it. Resolves to the core or
 * null (the JS table keeps running, bit-equal). Never rejects.
 */
export function preloadLaneTransforms() { return preloadLaneCore(); }
