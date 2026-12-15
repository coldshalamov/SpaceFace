// A src/core/transformTable.js TransformTable whose columns are the crowd core's linear memory and
// whose slot allocator / spawn-order list is the core's (so there is exactly one owner of both).
// ColumnVec3 views made by `vec(field, slot)` therefore read/write the very memory the core steps.
//
// One table for the lifetime of this instance. A save or boot may clear its rows,
// but no other state can take the columns from under live vectors.
import { ColumnVec3, FIELD_NAMES, TransformTable } from '../transformTable.js';

const XF_TABLE = 6;
const FIELD_INDEX = { pos: 0, prevPos: 1, vel: 2 };

export class CoreTransformTable extends TransformTable {
  constructor(core) {
    const { capacity, byteOffset, buffer } = core.claimTransformColumns();
    super({ capacity, buffer, byteOffset, slots: core.xf });
    this.core = core;
    this._views = new Array(capacity * FIELD_NAMES.length);
  }

  get head() { return this.core.head(XF_TABLE); }
  get tail() { return this.core.tail(XF_TABLE); }
  get count() { return this.core.count(XF_TABLE); }

  allocSlot(entityId) {
    // The core traps on overflow; keep TransformTable's catchable error instead.
    if (this.core.count(XF_TABLE) >= this.capacity) throw new RangeError('TransformTable full (capacity ' + this.capacity + ')');
    return this.core.xfAlloc(entityId);
  }
  freeSlot(s) {
    if (!(s >= 0 && s < this.capacity) || this._live[s] !== 1) return false;
    if (this.core.xfFree(s) !== 1) return false;
    const cap = this.capacity, views = this._views;
    for (let f = 0; f < FIELD_NAMES.length; f++) views[f * cap + s] = undefined;
    return true;
  }
  vec(field, slot) {
    const i = FIELD_INDEX[field] * this.capacity + slot;
    return this._views[i] ??= super.vec(field, slot);
  }

  clear() {
    // A queued event may still reference a dead entity's vector. Retire it
    // before the same slot can be used again, just as on individual removal.
    for (const slot of this) {
      for (let f = 0; f < FIELD_NAMES.length; f++) {
        const i = f * this.capacity + slot;
        const view = this._views[i];
        if (ColumnVec3.tableOf(view) === this) ColumnVec3.retire(view);
        this._views[i] = undefined;
      }
    }
    this.core.reset();
  }
}
