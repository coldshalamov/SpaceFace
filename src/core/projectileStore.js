// Persistent projectile flight columns. Slots are stable until a projectile leaves the live list.
import { laneCore } from './crowdCore/loader.js';

export class ProjectileStore {
  constructor() {
    this.capacity = 1024;
    this.x = new Float64Array(this.capacity); this.z = new Float64Array(this.capacity);
    this.vx = new Float64Array(this.capacity); this.vz = new Float64Array(this.capacity);
    this.rot = new Float64Array(this.capacity);
    this.entities = []; this.seen = []; this.epoch = 0; this.freeSlots = []; this.high = 0; this.lane = null;
  }

  // A core can finish loading after flight starts. Move columns only on that transition or growth.
  ensureColumns(required) {
    const core = laneCore();
    const lane = core && required <= core.fly.capacity ? core.fly : null;
    if (lane === this.lane && required <= this.capacity) return;
    const capacity = lane ? lane.capacity : Math.max(1024, this.capacity * 2, required);
    const x = lane ? lane.x : new Float64Array(capacity);
    const z = lane ? lane.z : new Float64Array(capacity);
    const vx = lane ? lane.vx : new Float64Array(capacity);
    const vz = lane ? lane.vz : new Float64Array(capacity);
    x.set(this.x.subarray(0, this.high)); z.set(this.z.subarray(0, this.high));
    vx.set(this.vx.subarray(0, this.high)); vz.set(this.vz.subarray(0, this.high));
    this.x = x; this.z = z; this.vx = vx; this.vz = vz;
    if (capacity !== this.capacity) { const rot = new Float64Array(capacity); rot.set(this.rot.subarray(0, this.high)); this.rot = rot; }
    this.capacity = capacity; this.lane = lane;
  }

  alloc(entity) {
    const slot = this.freeSlots.length ? this.freeSlots.shift() : this.high++;
    this.ensureColumns(this.high);
    this.entities[slot] = entity; entity._slot = slot;
    return slot;
  }

  free(slot) {
    const entity = this.entities[slot];
    if (!entity) return;
    if (entity._slot === slot) delete entity._slot;
    this.entities[slot] = undefined;
    this.vx[slot] = 0; this.vz[slot] = 0;
    let i = 0; while (i < this.freeSlots.length && this.freeSlots[i] < slot) i++;
    this.freeSlots.splice(i, 0, slot);
    while (this.high && !this.entities[this.high - 1]) {
      const last = --this.high, index = this.freeSlots.indexOf(last);
      if (index !== -1) this.freeSlots.splice(index, 1);
    }
  }
}
