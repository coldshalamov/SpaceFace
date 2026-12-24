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
    this.flightReady = new Uint8Array(this.capacity); this.columnBound = new Uint8Array(this.capacity);
    this.crossings = [];
    this.entities = []; this.seen = new Float64Array(this.capacity); this.epoch = 0; this.high = 0; this.lane = null;
    this.freeWords = []; this.freeCount = 0; this.firstFreeWord = 0;
    // Special ordnance rows have no bound columns. Keep their bookkeeping in
    // its own set so stale-row cleanup walks ordnance, never every bullet.
    this.unbound = new Set();
    // Ordered active projectiles: admission order, including body-driven
    // interactive missiles, independent of the recyclable row numbers. Retired
    // entries are tombstoned so a visit callback can retire or replace a slot
    // without shifting the scan; compaction keeps the span dense.
    this.active = []; this.activeLife = []; this.activeBound = [];
    this.activePos = new WeakMap(); this.activeDead = 0; this.activeVisiting = 0;
    // A core-stepped world adopts its span at init/reconcile. Standalone
    // fixture states restore from their own live list before a reader scans.
    this.adopted = false;
    // Sibling attack budgets belong to the world that owns these rows.
    this.attackGroups = [];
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
      for (const key of ['startX', 'startZ', 'segmentFraction', 'rot', 'life', 'radius', 'spawnTick', 'damage', 'pierceLeft', 'bounceLeft', 'flightReady', 'columnBound', 'seen']) {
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

  // A plain bullet: a store-bound projectile row, not special ordnance. This
  // is the store-owned shot lane core and activity specialise their churn on.
  isBoundPlainBullet(entity) {
    return entity?.type === 'projectile' && entity.data?.kind === 'bullet'
      && this.boundSlot(entity) >= 0;
  }

  // Record a projectile in spawn order. A core spawn admits every projectile
  // (bullets and interactive missiles); direct column binding uses the same seam.
  admit(entity) {
    if (!entity || entity.type !== 'projectile' || entity.alive === false) return false;
    if (this.activePos.has(entity)) return false;
    this.adopted = true;
    this._pushActive(entity);
    return true;
  }

  _pushActive(entity) {
    const index = this.active.length;
    this.active.push(entity);
    this.activeLife.push(entity.occupantGeneration);
    this.activeBound.push(this.boundSlot(entity) >= 0);
    this.activePos.set(entity, index);
  }

  // Retire on expiry or removal. Safe to call twice and safe inside a visit:
  // the entry becomes a tombstone and compaction waits for the visit to finish.
  retire(entity) {
    if (!entity) return false;
    const index = this.activePos.get(entity);
    if (index === undefined) return false;
    if (this.active[index] !== entity) { this.activePos.delete(entity); return false; }
    return this._dropActiveAt(index, entity);
  }

  _dropActiveAt(index, entity) {
    if (this.active[index] !== entity) return false;
    this.active[index] = null;
    this.activeLife[index] = null;
    this.activeBound[index] = null;
    if (this.activePos.get(entity) === index) this.activePos.delete(entity);
    this.activeDead++;
    this._compactIfNeeded();
    return true;
  }

  // A single expiry in a full volley should not rewrite every surviving
  // position in the WeakMap. Compact only when there is a useful gap.
  _compactIfNeeded() {
    if (!this.activeVisiting && this.activeDead && (this.activeDead === this.active.length
        || this.activeDead >= 1024 || (this.activeDead >= 64 && this.activeDead * 2 >= this.active.length))) {
      this._compactActive();
    }
  }

  _compactActive() {
    if (!this.activeDead) return;
    const { active, activeLife, activeBound } = this;
    let write = 0;
    for (let read = 0; read < active.length; read++) {
      const entity = active[read];
      if (!entity) continue;
      if (read === write) { write++; continue; }
      active[write] = entity;
      activeLife[write] = activeLife[read];
      activeBound[write] = activeBound[read];
      this.activePos.set(entity, write);
      write++;
    }
    active.length = write;
    activeLife.length = write;
    activeBound.length = write;
    this.activeDead = 0;
  }

  // Rebuild the ordered span from an already ordered live list (core hydrate,
  // index reconcile, or a standalone fixture's own live list).
  restore(list, adopt = false) {
    this.active.length = 0;
    this.activeLife.length = 0;
    this.activeBound.length = 0;
    this.activePos = new WeakMap();
    this.activeDead = 0;
    if (adopt) this.adopted = true;
    if (!list) return 0;
    let count = 0;
    for (const entity of list) {
      if (!entity || entity.type !== 'projectile' || entity.alive === false) continue;
      if (this.activePos.has(entity)) continue;
      this._pushActive(entity);
      count++;
    }
    return count;
  }

  // Visit the ordered active span. Each entry validates its occupant life and
  // bound row before the callback; a callback may retire or replace a slot, and
  // the next entry is still visited once. New admissions wait for the next scan.
  visitOrdered(visit, includeNew = false) {
    const end = includeNew ? Infinity : this.active.length;
    let visited = 0;
    this.activeVisiting++;
    try {
      for (let i = 0; i < end && i < this.active.length; i++) {
        const entity = this.active[i];
        if (!entity) continue;
        if (entity.alive === false || entity.type !== 'projectile'
            || entity.occupantGeneration !== this.activeLife[i]) {
          this._dropActiveAt(i, entity);
          continue;
        }
        let slot = -1;
        if (this.activeBound[i]) {
          const s = entity._slot;
          slot = Number.isInteger(s) && s >= 0 && this.columnBound[s] && this.entities[s] === entity ? s : -1;
          if (slot < 0) { this._dropActiveAt(i, entity); continue; }
        }
        visited++;
        if (visit(entity, slot) === false) break;
      }
    } finally {
      this.activeVisiting--;
      this._compactIfNeeded();
    }
    return visited;
  }

  // Visit the ordered active span including entries admitted by the callback
  // (split and prism children join the same sweep). Tombstones stay in place
  // until the scan finishes, so retirement never shifts an unvisited entry.
  visitOrderedLive(visit) {
    return this.visitOrdered(visit, true);
  }

  // The remaining siblings keep their budget when a row is retired or rebound.
  unbindAttack(slot) {
    const group = this.attackGroups[slot];
    if (!group) return;
    this.attackGroups[slot] = undefined;
    const slots = group.slots;
    const index = slots.indexOf(slot);
    slots[index] = slots[slots.length - 1];
    slots.pop();
    if (!slots.length) group.owner = null;
  }

  free(slot) {
    const entity = this.entities[slot];
    if (!entity) return;
    const wasBound = this.columnBound[slot];
    this.unbindAttack(slot);
    if (entity._slot === slot) entity._slot = undefined;
    this.entities[slot] = undefined;
    this.crossings[slot] = undefined;
    this.generation[slot]++; this.life[slot] = 0; this.radius[slot] = 0; this.spawnTick[slot] = 0;
    this.damage[slot] = 0; this.pierceLeft[slot] = 0; this.bounceLeft[slot] = 0;
    this.team[slot] = undefined; this.owner[slot] = undefined; this.flags[slot] = undefined;
    this.styleData[slot] = undefined; this.styleKey[slot] = 0; this.styleRevision[slot] = 0;
    this.segmentFraction[slot] = 0;
    if (wasBound) this.boundCount--;
    else this.unbound.delete(entity);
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
