// Persistent projectile flight columns. Slots are stable until a projectile leaves the live list.
import { laneCore } from './crowdCore/loader.js';

export class ProjectileStore {
  constructor() {
    this.capacity = 1024;
    this.x = new Float64Array(this.capacity); this.z = new Float64Array(this.capacity);
    this.startX = new Float64Array(this.capacity); this.startZ = new Float64Array(this.capacity);
    this.segmentFraction = new Float64Array(this.capacity);
    this.ox = 0; this.oz = 0; this.boundCount = 0;
    this.vx = new Float64Array(this.capacity); this.vz = new Float64Array(this.capacity);
    this.rot = new Float64Array(this.capacity);
    this.life = new Float64Array(this.capacity); this.radius = new Float64Array(this.capacity);
    this.spawnTick = new Float64Array(this.capacity); this.generation = new Uint32Array(this.capacity);
    this.damage = new Float64Array(this.capacity);
    this.pierceLeft = new Float64Array(this.capacity); this.bounceLeft = new Float64Array(this.capacity);
    this.team = []; this.owner = []; this.flags = [];
    this.styleData = []; this.styleKey = []; this.styleRevision = [];
    this.flightReady = []; this.columnBound = [];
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
    if (capacity !== this.capacity) {
      for (const key of ['startX', 'startZ', 'segmentFraction', 'rot', 'life', 'radius', 'spawnTick', 'generation', 'damage', 'pierceLeft', 'bounceLeft']) {
        const column = new this[key].constructor(capacity);
        column.set(this[key].subarray(0, this.high)); this[key] = column;
      }
    }
    this.capacity = capacity; this.lane = lane;
  }

  alloc(entity) {
    const slot = this.freeSlots.length ? this.freeSlots.shift() : this.high++;
    this.ensureColumns(this.high);
    this.entities[slot] = entity; entity._slot = slot;
    return slot;
  }

  // Contacts may outlive a row. Only the synchronous continuation owner can
  // turn an issued handle back into the same live projectile.
  resolve(slot, generation, id) {
    if (this.generation[slot] !== generation) return null;
    const bolt = this.entities[slot];
    return bolt?.id === id ? bolt : null;
  }

  // The world's projectile lane already holds the spawn order. A store slot
  // can be reused before a later projectile leaves that lane, so walking slot
  // numbers directly would scramble ties or include another simulation.
  visitActive(lane, visit) {
    if (!lane) return;
    for (let i = 0, n = lane.length; i < n; ++i) {
      const e = lane[i];
      if (e?.type !== 'projectile' || e.alive === false) continue;
      const slot = e._slot;
      const bound = this.columnBound[slot] && this.entities[slot] === e;
      if (visit(e, bound ? slot : -1) === false) break;
    }
  }

  free(slot) {
    const entity = this.entities[slot];
    if (!entity) return;
    if (entity._slot === slot) delete entity._slot;
    this.entities[slot] = undefined;
    this.generation[slot]++; this.life[slot] = 0; this.radius[slot] = 0; this.spawnTick[slot] = 0;
    this.damage[slot] = 0; this.pierceLeft[slot] = 0; this.bounceLeft[slot] = 0;
    this.team[slot] = undefined; this.owner[slot] = undefined; this.flags[slot] = undefined;
    this.styleData[slot] = undefined; this.styleKey[slot] = 0; this.styleRevision[slot] = 0;
    this.segmentFraction[slot] = 0;
    if (this.columnBound[slot]) this.boundCount--;
    this.seen[slot] = 0;
    this.flightReady[slot] = false; this.columnBound[slot] = false;
    this.vx[slot] = 0; this.vz[slot] = 0;
    let i = 0; while (i < this.freeSlots.length && this.freeSlots[i] < slot) i++;
    this.freeSlots.splice(i, 0, slot);
    while (this.high && !this.entities[this.high - 1]) {
      const last = --this.high, index = this.freeSlots.indexOf(last);
      if (index !== -1) this.freeSlots.splice(index, 1);
    }
  }
}
