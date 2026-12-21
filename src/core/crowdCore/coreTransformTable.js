// A src/core/transformTable.js TransformTable whose columns are the crowd core's linear memory and
// whose slot allocator / spawn-order list is the core's (so there is exactly one owner of both).
// ColumnVec3 views made by `vec(field, slot)` therefore read/write the very memory the core steps.
//
// One table for the lifetime of this instance. A save or boot may clear its rows,
// but no other state can take the columns from under live vectors.
import { TransformTable } from '../transformTable.js';

const XF_TABLE = 6;

export class CoreTransformTable extends TransformTable {
  constructor(core) {
    const { capacity, byteOffset, buffer } = core.claimTransformColumns();
    super({ capacity, buffer, byteOffset, slots: core.xf });
    this.core = core;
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
    this._retireSlot(s);
    return this.core.xfFree(s) === 1;
  }

  clear() {
    // A queued event may still reference a dead entity's vector. Retire it
    // before the same slot can be used again, just as on individual removal.
    for (const slot of this) this._retireSlot(slot);
    this.core.reset();
    this._resetPoseJournal(); // same journal reset as the JS clear(): no stale log entry survives a reset
  }
}
