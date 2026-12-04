// A src/core/transformTable.js TransformTable whose columns are the crowd core's linear memory and
// whose slot allocator / spawn-order list is the core's (so there is exactly one owner of both).
// ColumnVec3 views made by `vec(field, slot)` therefore read/write the very memory the core steps.
import { TransformTable } from '../transformTable.js';

export class CoreTransformTable extends TransformTable {
  constructor(core) {
    const { capacity, byteOffset, buffer } = core.transformColumns();
    super({ capacity, buffer, byteOffset });
    this.core = core;
    this._xf = core.xf;
  }
  // head/tail/count are plain fields in the base class; the core owns them, so the base
  // constructor's assignments are swallowed and reads go to the core.
  get head() { return this.core ? this.core.head(6) : -1; }
  set head(_) {}
  get tail() { return this.core ? this.core.tail(6) : -1; }
  set tail(_) {}
  get count() { return this.core ? this.core.count(6) : 0; }
  set count(_) {}

  allocSlot(entityId) { return this.core.xfAlloc(entityId); }
  freeSlot(s) {
    if (!(s >= 0 && s < this.capacity)) return false;
    return this.core.xfFree(s) === 1;
  }
  isLive(s) { return s >= 0 && s < this.capacity && this._xf.live[s] === 1; }
  nextOf(s) { return this._xf.next[s]; }
  *[Symbol.iterator]() {
    const next = this._xf.next;
    for (let s = this.head; s >= 0;) { const n = next[s]; yield s; s = n; }
  }
}
