// Persistent projectile flight columns. Slots are stable until a projectile leaves the live list.
import { laneCore } from './crowdCore/loader.js';

// The lane core's fly columns are one shared buffer. One live store owns the
// claim at a time so two interleaved worlds cannot overwrite each other's rows;
// a store that cannot claim them keeps its own JS columns instead.
const laneClaims = new WeakMap();
function laneOwner(lane) {
  const ref = lane && laneClaims.get(lane);
  return ref ? ref.deref() : null;
}
function claimLane(lane, store) {
  const owner = laneOwner(lane);
  if (owner) return owner === store;
  laneClaims.set(lane, new WeakRef(store));
  return true;
}
function releaseLane(lane, store) {
  if (lane && laneOwner(lane) === store) laneClaims.delete(lane);
}

export class ProjectileStore {
  constructor() {
    this.contactKey = Symbol();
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
    this.crossings = [];
    this.entities = []; this.seen = []; this.epoch = 0; this.high = 0; this.lane = null;
    this.freeWords = []; this.freeCount = 0; this.firstFreeWord = 0;
    // Sibling attack budgets belong to the world that owns these rows.
    this.attackGroups = new WeakMap();
    this.boltAttackGroups = new WeakMap();
  }

  // A core can finish loading after flight starts. Move columns only on that transition or growth.
  ensureColumns(required) {
    const core = laneCore();
    const candidate = core?.fly && required <= core.fly.capacity ? core.fly : null;
    if (candidate === this.lane && required <= this.capacity) return;
    if (!required && !this.lane) return;
    const lane = candidate && claimLane(candidate, this) ? candidate : null;
    if (lane !== this.lane) {
      if (this.lane) releaseLane(this.lane, this);
    } else if (required <= this.capacity) {
      return;
    }
    const capacity = lane ? lane.capacity : Math.max(1024, this.capacity * 2, required);
    const x = lane ? lane.x : new Float64Array(capacity);
    const z = lane ? lane.z : new Float64Array(capacity);
    const vx = lane ? lane.vx : new Float64Array(capacity);
    const vz = lane ? lane.vz : new Float64Array(capacity);
    x.set(this.x.subarray(0, this.high)); z.set(this.z.subarray(0, this.high));
    vx.set(this.vx.subarray(0, this.high)); vz.set(this.vz.subarray(0, this.high));
    this.x = x; this.z = z; this.vx = vx; this.vz = vz;
    if (capacity !== this.capacity) {
      // Keep old generations when a large JS burst shrinks back to the wasm lane.
      // A later overflow must not resurrect an old delayed contact above that limit.
      if (this.generation.length < capacity) {
        const next = new Uint32Array(capacity);
        next.set(this.generation); this.generation = next;
      }
      for (const key of ['startX', 'startZ', 'segmentFraction', 'rot', 'life', 'radius', 'spawnTick', 'damage', 'pierceLeft', 'bounceLeft']) {
        const column = new this[key].constructor(capacity);
        column.set(this[key].subarray(0, this.high)); this[key] = column;
      }
    }
    this.capacity = capacity; this.lane = lane;
  }

  // Drop the shared native fly-column claim (teardown) so another world may claim it.
  release() {
    if (this.lane) releaseLane(this.lane, this);
    this.lane = null;
    this.capacity = 0;
  }

  alloc(entity) {
    // Reuse the lowest vacant row as before. A volley can open hundreds of
    // holes in one tick, so avoid sorting and shifting a list on every shot.
    let slot;
    if (this.freeCount) {
      let word = this.firstFreeWord;
      while (!this.freeWords[word]) ++word;
      const mask = this.freeWords[word];
      slot = (word << 5) + 31 - Math.clz32(mask & -mask);
      this.freeWords[word] = mask & (mask - 1);
      this.firstFreeWord = word;
      --this.freeCount;
    } else slot = this.high++;
    this.ensureColumns(this.high);
    this.entities[slot] = entity; entity._slot = slot;
    return slot;
  }

  // Contacts may outlive a row. Only the synchronous continuation owner can
  // turn an issued handle back into the same live projectile.
  resolve(slot, generation, id) {
    if (!(slot >= 0 && slot < this.high) || this.generation[slot] !== generation) return null;
    const bolt = this.entities[slot];
    return bolt?.id === id ? bolt : null;
  }

  // The row is valid only for this particular occupant. Special ordnance
  // can also have a flight slot, but still owns its payload on the body.
  boundSlot(entity) {
    const slot = entity?._slot;
    return Number.isInteger(slot) && slot >= 0 && this.columnBound[slot] && this.entities[slot] === entity ? slot : -1;
  }

  // The world's projectile lane already holds the spawn order. A store slot
  // can be reused before a later projectile leaves that lane, so walking slot
  // numbers directly would scramble ties or include another simulation.
  visitActive(lane, visit, other = null) {
    if (!lane) return;
    for (let i = 0, n = lane.length; i < n; ++i) {
      const e = lane[i];
      if (!e || e.alive === false) continue;
      if (e.type === 'projectile') {
        if (visit(e, this.boundSlot(e)) === false) break;
      } else if (other && other(e, -1) === false) break;
    }
  }

  free(slot) {
    const entity = this.entities[slot];
    if (!entity) return;
    if (entity._slot === slot) delete entity._slot;
    this.entities[slot] = undefined;
    this.crossings[slot] = undefined;
    this.generation[slot]++; this.life[slot] = 0; this.radius[slot] = 0; this.spawnTick[slot] = 0;
    this.damage[slot] = 0; this.pierceLeft[slot] = 0; this.bounceLeft[slot] = 0;
    this.team[slot] = undefined; this.owner[slot] = undefined; this.flags[slot] = undefined;
    this.styleData[slot] = undefined; this.styleKey[slot] = 0; this.styleRevision[slot] = 0;
    this.segmentFraction[slot] = 0;
    if (this.columnBound[slot]) this.boundCount--;
    this.seen[slot] = 0;
    this.flightReady[slot] = false; this.columnBound[slot] = false;
    this.vx[slot] = 0; this.vz[slot] = 0;
    if (slot === this.high - 1) {
      --this.high;
      while (this.high && !this.entities[this.high - 1]) {
        const last = --this.high;
        this.freeWords[last >>> 5] &= ~(1 << (last & 31));
        --this.freeCount;
      }
    } else {
      const word = slot >>> 5;
      this.freeWords[word] |= 1 << (slot & 31);
      if (!this.freeCount || word < this.firstFreeWord) this.firstFreeWord = word;
      ++this.freeCount;
    }
  }
}
