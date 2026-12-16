// Uniform-grid spatial hash for broad-phase collision and radius queries (ARCHITECTURE §0.16).
// Static colliders live in a cached layer; dynamic bodies use incremental membership so only
// entities that cross cells / change radius / spawn / die are removed and reinserted.

const QUERY_KEY_CELL_RANGE = 4096;
const QUERY_KEY_CELL_OFFSET = QUERY_KEY_CELL_RANGE / 2;

function queryFootprintKey(x0, x1, z0, z1, scanActive) {
  const a = x0 + QUERY_KEY_CELL_OFFSET;
  const b = x1 + QUERY_KEY_CELL_OFFSET;
  const c = z0 + QUERY_KEY_CELL_OFFSET;
  const d = z1 + QUERY_KEY_CELL_OFFSET;
  const mode = scanActive ? 1 : 0;
  if (a >= 0 && a < QUERY_KEY_CELL_RANGE && b >= 0 && b < QUERY_KEY_CELL_RANGE
      && c >= 0 && c < QUERY_KEY_CELL_RANGE && d >= 0 && d < QUERY_KEY_CELL_RANGE) {
    // Four 12-bit cells and one mode bit fit exactly in a JavaScript number.
    return (((a * QUERY_KEY_CELL_RANGE + b) * QUERY_KEY_CELL_RANGE + c) * QUERY_KEY_CELL_RANGE + d) * 2 + mode;
  }
  return `${x0}|${x1}|${z0}|${z1}|${mode}`;
}

// A body spanning several cells is emitted on its first visit. Both traversal
// orders must share the same id stamp before merging the other layer.
function collectBucket(bucket, seen, seenArr, stamp, out) {
  for (let k = 0; k < bucket.length; k++) {
    const e = bucket[k], id = e.id;
    if (id >= 0 && id < 4096 && (id | 0) === id) {
      if (seenArr[id] === stamp) continue;
      seenArr[id] = stamp;
    } else {
      if (seen.get(id) === stamp) continue;
      seen.set(id, stamp);
    }
    out.push(e);
  }
  return bucket.length;
}

// The shared broad phase of one step's readers, in queryRadiusView's order: the
// dynamic layer, then the statics it did not name. Each occupied dynamic bucket
// is filtered once a step, each cached static list once until its cells or the
// cover roster change, and each exact cell rectangle is assembled once. The owner resets it before a
// step. Readers still judge live pose and life. `keep` must not read either.
class StepView {
  constructor(hash, keep) {
    this.hash = hash;
    this.keep = keep;
    this.active = []; // { cx, cz, rows } in active-bucket order
    this.ordered = []; // the same cells by cx, then cz
    this.rects = new Map();
    this.statics = new WeakMap(); // cached static list -> its kept rows
    this.staticVersion = null;
    this.built = false;
  }

  reset() {
    this.active.length = this.ordered.length = 0;
    this.rects.clear();
    this.built = false;
  }

  /** Read-only rows of the cells overlapping the circle (x,z,r). */
  query(x, z, r) {
    const hash = this.hash, c = hash.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    const activeCount = hash._activeBuckets.length + hash._staticActiveBuckets.length;
    const scanActive = activeCount > 0 && (x1 - x0 + 1) * (z1 - z0 + 1) > activeCount * 3;
    const key = queryFootprintKey(x0, x1, z0, z1, scanActive);
    let out = this.rects.get(key);
    if (out) return out;
    if (!this.built) this._build();
    // A static miss takes its own query stamp, so resolve it before ours.
    const cached = hash._cachedStaticQuery(x0, x1, z0, z1, scanActive, key).entities;
    let statics = this.statics.get(cached);
    if (!statics) this.statics.set(cached, statics = cached.filter(this.keep));
    const stamp = hash._nextQueryStamp();
    const seen = hash._seenIds, seenArr = hash._seenIdArray;
    const cells = scanActive ? this.active : this.ordered;
    let i = 0;
    if (!scanActive) {
      let end = cells.length;
      while (i < end) {
        const mid = (i + end) >> 1;
        if (cells[mid].cx < x0) i = mid + 1;
        else end = mid;
      }
    }
    for (; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.cx > x1 && !scanActive) break;
      if (cell.cx < x0 || cell.cx > x1 || cell.cz < z0 || cell.cz > z1) continue;
      collectBucket(cell.rows, seen, seenArr, stamp, out ||= []);
    }
    // No moving solid here: every reader of these statics shares their list.
    if (!out) out = statics;
    else {
      for (let k = 0; k < statics.length; k++) {
        const entity = statics[k], id = entity.id;
        if ((id >= 0 && id < 4096 && (id | 0) === id ? seenArr[id] : seen.get(id)) !== stamp) out.push(entity);
      }
    }
    this.rects.set(key, out);
    return out;
  }

  _build() {
    const { _activeBuckets: buckets, _activeCellX: cellX, _activeCellZ: cellZ } = this.hash;
    const keep = this.keep;
    // A reclassified cover body keeps its cells, so its cached list survives.
    if (this.staticVersion !== this.hash._staticVersion) {
      this.staticVersion = this.hash._staticVersion;
      this.statics = new WeakMap();
    }
    for (let i = 0; i < buckets.length; i++) {
      const bucket = buckets[i];
      let rows = null;
      for (let k = 0; k < bucket.length; k++) {
        if (keep(bucket[k])) (rows ||= []).push(bucket[k]);
      }
      if (rows) this.active.push({ cx: cellX[i], cz: cellZ[i], rows });
    }
    for (let i = 0; i < this.active.length; i++) this.ordered.push(this.active[i]);
    this.ordered.sort((a, b) => a.cx - b.cx || a.cz - b.cz);
    this.built = true;
  }
}

export class SpatialHash {
  constructor(cell = 64) {
    this.cell = cell;
    this._collisionRadiusBound = 0;
    // Exact inverse for power-of-2 cell sizes (e.g. 64 => 1/64 = 0.015625 is bit-identical to / 64).
    this._invCell = (cell > 0 && (cell | 0) === cell && (cell & (cell - 1)) === 0) ? (1 / cell) : 0;
    this.buckets = new Map(); // dynamic/full layer: cx -> Map<cz, Entity[]>
    this._activeBuckets = [];
    this._activeCellX = [];
    this._activeCellZ = [];
    this._staticBuckets = new Map();
    this._staticActiveBuckets = [];
    this._staticActiveCellX = [];
    this._staticActiveCellZ = [];
    // Static radius-query results are stable until staticVersion changes. Cache the deduped
    // candidate lists by exact cell rectangle + traversal mode so repeated AI sensor frames do
    // not rescan hundreds of asteroid buckets for every formation member and every AI cadence.
    this._staticQueryCache = new Map();
    this._staticQueryCacheLimit = 128;
    this._staticVersion = null;
    this._dynamicQueryCache = new Map();
    this._dynamicQueryCacheLimit = 64;
    this._dynamicQueryVersion = 1;
    this._coherentQueries = new Map();
    this._coherentQueryLimit = 256;
    // id -> { entity, x0, x1, z0, z1, r, stamp } — dynamic membership for incremental rehash
    this._dynamicMembers = new Map();
    this._dynamicMembersArr = new Array(4096);
    // Lane-version gate for the stale-member sweep: the dynamics lane's membership version
    // (entityIndex.spatialDynamicsVersion / activity physicsDynamicsVersion) bumps on every
    // enter/exit, so an unchanged version + same lane array + length proves every member is
    // revisited this pass and the drop-unvisited sweep is a no-op. null = caller has no lane
    // version → always sweep.
    this._dynamicsVersion = null;
    this._dynamicsCount = -1;
    this._dynamicsSource = null;
    this._dynamicSyncStamp = 1;
    this._memberRemoveScratch = [];
    // id|entity -> member record — static membership for the incremental diff sync. Statics
    // are stable index refs, so unidentified members key safely on the object itself.
    this._staticMembers = new Map();
    this._staticSyncStamp = 1;
    this._staticMemberRemoveScratch = [];
    this._staticDirtyRects = [];
    this._seenIds = new Map();
    this._seenIdArray = new Int32Array(4096);
    this._spanScratch = { r: 0, x0: 0, x1: 0, z0: 0, z1: 0 };
    this._batchSeenIds = [];
    this._batchFootprints = [];
    this._batchMetas = [];
    this._staticQueryResult = { entities: null, candidates: 0 };
    this._queryStamp = 1;
    this._pending = {
      rebuilds: 0,
      dynamicRebuilds: 0,
      dynamicFullRebuilds: 0,
      dynamicReinserts: 0,
      dynamicUnchanged: 0,
      staticReinserts: 0,
      staticUnchanged: 0,
      gateSkips: 0,
      queries: 0,
      candidates: 0,
    };
    this.diagnostics = {
      rebuilds: 0,
      dynamicRebuilds: 0,
      dynamicFullRebuilds: 0,
      dynamicReinserts: 0,
      dynamicUnchanged: 0,
      staticReinserts: 0,
      staticUnchanged: 0,
      gateSkips: 0,
      queries: 0,
      candidates: 0,
      activeBuckets: 0,
      staticBuckets: 0,
      dynamicBuckets: 0,
      staticQueryCacheHits: 0,
      staticQueryCacheMisses: 0,
      staticQueryCacheEntries: 0,
      dynamicQueryCacheHits: 0,
      dynamicQueryCacheMisses: 0,
      dynamicQueryCacheEntries: 0,
      coherentQueryHits: 0,
      coherentQueryMisses: 0,
    };
  }

  clear() {
    this._clearDynamicLayer();
    this._clearStaticLayer();
    this._collisionRadiusBound = 0;
    this._seenIds.clear();
    this._seenIdArray.fill(0);
    this._queryStamp = 1;
    this._staticVersion = null;
    this._dynamicsVersion = null;
    this._dynamicsCount = -1;
    this._dynamicsSource = null;
    this._dynamicQueryVersion = 1;
    this._clearDynamicQueryCache();
    this._coherentQueries.clear();
    this._updateActiveDiagnostics();
  }

  deactivate() {
    this.clear();
    this.diagnostics.activeBuckets = 0;
  }

  insert(e) {
    this._insertInto(this.buckets, this._activeBuckets, this._activeCellX, this._activeCellZ, e);
    if (this._coherentQueries.size === 0 && this._dynamicQueryCache.size === 0) return;
    this._advanceDynamicQueryVersion();
    this._clearDynamicQueryCache();
  }

  _insertStatic(e) {
    this._insertInto(this._staticBuckets, this._staticActiveBuckets, this._staticActiveCellX, this._staticActiveCellZ, e);
  }

  // Collision-disc queries can conservatively pad their existing cell walk. This private
  // high-water bound is maintained by index writes, never by a global scan at query time.
  collisionRadiusBound() { return this._collisionRadiusBound; }

  _noteCollisionRadius(e) {
    const physical = e.physicsBody && e.physicsBody.radius;
    const radius = Math.max(Number.isFinite(e.radius) ? e.radius : 0,
      Number.isFinite(physical) ? physical : 0);
    if (radius > this._collisionRadiusBound) this._collisionRadiusBound = radius;
  }

  _insertInto(buckets, activeBuckets, activeCellX, activeCellZ, e) {
    this._noteCollisionRadius(e);
    const c = this.cell;
    const r = e.radius || 0;
    const x0 = Math.floor((e.pos.x - r) / c), x1 = Math.floor((e.pos.x + r) / c);
    const z0 = Math.floor((e.pos.z - r) / c), z1 = Math.floor((e.pos.z + r) / c);
    for (let cx = x0; cx <= x1; cx++) {
      let row = buckets.get(cx);
      if (!row) { row = new Map(); buckets.set(cx, row); }
      for (let cz = z0; cz <= z1; cz++) {
        let b = row.get(cz);
        if (!b) { b = []; row.set(cz, b); row.occupiedZ = null; }
        if (b.length === 0) {
          activeBuckets.push(b);
          activeCellX.push(cx);
          activeCellZ.push(cz);
        }
        b.push(e);
      }
    }
  }

  rebuild(entityList) {
    this.clear();
    this._pending.rebuilds++;
    this.diagnostics.rebuilds++;
    this._pending.dynamicFullRebuilds++;
    this.diagnostics.dynamicFullRebuilds++;
    for (const e of entityList) {
      if (e.alive && e.collides) {
        this.insert(e);
        this._recordDynamicMember(e);
      }
    }
    // Legacy full rebuild path counts as a static/full rebuild only (not a layered dynamic sync).
    this._updateActiveDiagnostics();
  }

  rebuildLayers(staticEntities = [], dynamicEntities = [], staticVersion = 0, dynamicsVersion = null, tier = null) {
    const staticChanged = this._staticVersion !== staticVersion;
    if (tier?.isEnabled()) {
      tier.countEntityVisits(dynamicEntities.length + (staticChanged ? staticEntities.length : 0), 'spatial-rebuild-layers');
    }
    if (staticChanged) {
      // Incremental diff instead of clear+reinsert: only spawned/despawned/span-changed
      // statics are rehashed and only the cells they touched leave the query caches — a
      // version bump that changed no membership keeps every warm entry.
      this._syncStaticLayer(staticEntities);
      this._staticVersion = staticVersion;
    }

    // The member table already holds exact entity identity and cell coverage.
    // Determine changes while applying them, with no second footprint scan.
    const changed = this._syncDynamicLayer(dynamicEntities, dynamicsVersion) || staticChanged;
    if (changed) this._updateActiveDiagnostics();
    else {
      this._pending.gateSkips++;
      this.diagnostics.gateSkips++;
    }
    return changed;
  }

  /**
   * Incremental dynamic-layer sync: only entities that cross cell boundaries, change
   * radius/coverage, spawn, die, or fail membership identity checks are rehashed.
   * Stamp-based queryRadius semantics are unchanged (queries always read live entity.pos).
   */
  _syncDynamicLayer(dynamicEntities, dynamicsVersion = null) {
    // Version + length unchanged proves the lane's membership is identical to last pass —
    // every member gets re-stamped in the walk below, so the drop-unvisited sweep can only
    // be a no-op. Members that die or lose collides while IN the lane are removed inline,
    // not by the sweep. An unversioned caller (null) always sweeps.
    const membershipStable = dynamicsVersion != null
      && dynamicsVersion === this._dynamicsVersion
      && dynamicEntities === this._dynamicsSource
      && dynamicEntities.length === this._dynamicsCount;

    let stamp = this._dynamicSyncStamp + 1;
    if (stamp > 0x7fffffff) stamp = 1;
    this._dynamicSyncStamp = stamp;

    let reinserts = 0;
    let unchanged = 0;
    let removed = 0;
    const list = dynamicEntities || [];
    const dynMap = this._dynamicMembers;
    const dynArr = this._dynamicMembersArr;
    const c = this.cell;
    const invC = this._invCell;

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || !e.collides || !e.pos) {
        if (e && e.id != null) {
          const eid = e.id;
          const fastId = eid >= 0 && eid < 4096 && (eid | 0) === eid;
          const stale = fastId ? dynArr[eid] : dynMap.get(eid);
          if (stale && (stale.entity === e || !stale.entity || !stale.entity.alive)) {
            this._removeDynamicMemberRecord(stale);
            dynMap.delete(eid);
            if (fastId) dynArr[eid] = undefined;
            removed++;
          }
        }
        continue;
      }

      const id = e.id;
      if (id == null) {
        // Unidentified colliders are not production path (spawn always assigns ids). Skip
        // membership tracking rather than re-inserting every sync (would multi-bucket).
        continue;
      }

      const fastId = id >= 0 && id < 4096 && (id | 0) === id;
      const prev = fastId ? dynArr[id] : dynMap.get(id);
      this._noteCollisionRadius(e);
      // A native sleeper can receive a restored center or radius without waking. All
      // unchanged members still skip cell computation after this exact identity/pose check.
      const px = e.pos.x;
      const pz = e.pos.z;
      const pr = e.radius || 0;
      if (prev && prev.entity === e && prev.lastX === px && prev.lastZ === pz && prev.lastR === pr) {
        prev.stamp = stamp;
        unchanged++;
        continue;
      }

      const x0 = invC ? Math.floor((px - pr) * invC) : Math.floor((px - pr) / c);
      const x1 = invC ? Math.floor((px + pr) * invC) : Math.floor((px + pr) / c);
      const z0 = invC ? Math.floor((pz - pr) * invC) : Math.floor((pz - pr) / c);
      const z1 = invC ? Math.floor((pz + pr) * invC) : Math.floor((pz + pr) / c);

      if (!prev || prev.entity !== e) {
        // New entity, id reuse with a different object, or first insert after clear.
        if (prev) {
          this._removeDynamicMemberRecord(prev);
        }
        this._insertInto(this.buckets, this._activeBuckets, this._activeCellX, this._activeCellZ, e);
        const rec = {
          entity: e,
          x0, x1, z0, z1, r: pr,
          lastX: px, lastZ: pz, lastR: pr,
          stamp,
        };
        dynMap.set(id, rec);
        if (fastId) dynArr[id] = rec;
        reinserts++;
        continue;
      }

      if (
        prev.x0 !== x0 || prev.x1 !== x1 ||
        prev.z0 !== z0 || prev.z1 !== z1 ||
        prev.r !== pr
      ) {
        this._removeDynamicMemberRecord(prev);
        this._insertInto(this.buckets, this._activeBuckets, this._activeCellX, this._activeCellZ, e);
        prev.entity = e;
        prev.x0 = x0; prev.x1 = x1; prev.z0 = z0; prev.z1 = z1; prev.r = pr;
        prev.lastX = px; prev.lastZ = pz; prev.lastR = pr;
        prev.stamp = stamp;
        reinserts++;
        continue;
      }

      // Same coverage: membership stays; live pos/radius queries remain correct.
      prev.entity = e;
      prev.lastX = px;
      prev.lastZ = pz;
      prev.lastR = pr;
      prev.stamp = stamp;
      unchanged++;
    }

    // Drop memberships not visited this pass (despawned / left dynamic set / id retired).
    if (!membershipStable) {
      const removeScratch = this._memberRemoveScratch;
      removeScratch.length = 0;
      for (const [id, rec] of dynMap) {
        if (rec.stamp !== stamp) removeScratch.push(id);
      }
      for (let i = 0; i < removeScratch.length; i++) {
        const id = removeScratch[i];
        const rec = dynMap.get(id);
        if (!rec) continue;
        this._removeDynamicMemberRecord(rec);
        dynMap.delete(id);
        if (id >= 0 && id < 4096 && (id | 0) === id) dynArr[id] = undefined;
        removed++;
      }
      removeScratch.length = 0;
    }
    this._dynamicsVersion = dynamicsVersion;
    this._dynamicsCount = dynamicEntities.length;
    this._dynamicsSource = dynamicEntities;

    if (reinserts > 0 || removed > 0) {
      this._compactActiveBuckets(
        this._activeBuckets, this._activeCellX, this._activeCellZ,
      );
    }

    // Reinsert metric = entity cells rewritten; removals counted separately via compact path.
    const membershipUpdates = reinserts + removed;
    this._pending.dynamicReinserts += membershipUpdates;
    this._pending.dynamicUnchanged += unchanged;
    this.diagnostics.dynamicReinserts += membershipUpdates;
    this.diagnostics.dynamicUnchanged += unchanged;
    if (membershipUpdates === 0) return false;
    // Count bucket changes, not the visits that found every member in place.
    this._pending.dynamicRebuilds++;
    this.diagnostics.dynamicRebuilds++;
    this._advanceDynamicQueryVersion();
    this._clearDynamicQueryCache();
    return true;
  }

  _advanceDynamicQueryVersion() {
    this._dynamicQueryVersion = (this._dynamicQueryVersion + 1) | 0;
    if (this._dynamicQueryVersion <= 0) this._dynamicQueryVersion = 1;
  }

  /**
   * Incremental static-layer sync, mirroring _syncDynamicLayer: only statics that spawn, die,
   * or cross cell/radius boundaries are rehashed. Cached static-query and coherent-query
   * entries are invalidated only where their cell rectangle intersects a changed span — a
   * staticVersion bump that changed no real membership leaves every cache warm.
   */
  // Incremental static sync. Ordering caveat (adjudicated, W27): a member removed and
  // reinserted lands at its cells' tail rather than its original slot, so bucket iteration
  // order is history-dependent — not equivalent to a from-scratch rebuild. That is legal
  // because every consumer treats results as sets; the only order-observing reader is the
  // strict first-wins `hit.t < bestHit.t` tie-break (physics.js ~869) on exact ties, which
  // stays deterministic for any given history. If a live full rebuild is ever introduced
  // alongside this incremental path, either preserve order on reinsert or sort on read.
  _syncStaticLayer(staticEntities) {
    this._pending.rebuilds++;
    this.diagnostics.rebuilds++;

    let stamp = this._staticSyncStamp + 1;
    if (stamp > 0x7fffffff) stamp = 1;
    this._staticSyncStamp = stamp;

    const dirty = this._staticDirtyRects;
    dirty.length = 0;
    let reinserts = 0;
    let unchanged = 0;
    let removed = 0;
    const list = staticEntities || [];

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const key = e && e.id != null ? e.id : e;
      if (!e || !e.alive || !e.collides || !e.pos) {
        if (key != null) {
          const stale = this._staticMembers.get(key);
          if (stale && stale.entity === e) {
            this._removeStaticMemberRecord(stale);
            this._staticMembers.delete(key);
            dirty.push({ x0: stale.x0, x1: stale.x1, z0: stale.z0, z1: stale.z1 });
            removed++;
          }
        }
        continue;
      }

      this._noteCollisionRadius(e);
      const span = this._cellSpan(e);
      const prev = this._staticMembers.get(key);
      if (!prev || prev.entity !== e) {
        if (prev) {
          this._removeStaticMemberRecord(prev);
          dirty.push({ x0: prev.x0, x1: prev.x1, z0: prev.z0, z1: prev.z1 });
        }
        this._insertStatic(e);
        this._staticMembers.set(key, {
          entity: e,
          x0: span.x0, x1: span.x1, z0: span.z0, z1: span.z1, r: span.r,
          stamp,
        });
        dirty.push({ x0: span.x0, x1: span.x1, z0: span.z0, z1: span.z1 });
        reinserts++;
        continue;
      }

      if (prev.x0 !== span.x0 || prev.x1 !== span.x1
        || prev.z0 !== span.z0 || prev.z1 !== span.z1
        || prev.r !== span.r) {
        this._removeStaticMemberRecord(prev);
        this._insertStatic(e);
        dirty.push({ x0: prev.x0, x1: prev.x1, z0: prev.z0, z1: prev.z1 });
        dirty.push({ x0: span.x0, x1: span.x1, z0: span.z0, z1: span.z1 });
        prev.entity = e;
        prev.x0 = span.x0; prev.x1 = span.x1; prev.z0 = span.z0; prev.z1 = span.z1; prev.r = span.r;
        prev.stamp = stamp;
        reinserts++;
        continue;
      }

      prev.entity = e;
      prev.stamp = stamp;
      unchanged++;
    }

    // Drop memberships not visited this pass (despawned / left the static set / id retired).
    const removeScratch = this._staticMemberRemoveScratch;
    removeScratch.length = 0;
    for (const [key, rec] of this._staticMembers) {
      if (rec.stamp !== stamp) removeScratch.push(key);
    }
    for (let i = 0; i < removeScratch.length; i++) {
      const rec = this._staticMembers.get(removeScratch[i]);
      if (!rec) continue;
      this._staticMembers.delete(removeScratch[i]);
      this._removeStaticMemberRecord(rec);
      dirty.push({ x0: rec.x0, x1: rec.x1, z0: rec.z0, z1: rec.z1 });
      removed++;
    }
    removeScratch.length = 0;

    if (reinserts > 0 || removed > 0) {
      this._compactActiveBuckets(
        this._staticActiveBuckets, this._staticActiveCellX, this._staticActiveCellZ,
      );
      this._invalidateStaticCells(dirty);
    }

    this._pending.staticReinserts += reinserts + removed;
    this._pending.staticUnchanged += unchanged;
    this.diagnostics.staticReinserts += reinserts + removed;
    this.diagnostics.staticUnchanged += unchanged;
  }

  _removeStaticMemberRecord(rec) {
    if (!rec || !rec.entity) return;
    this._removeEntityFromCells(
      this._staticBuckets, this._staticActiveBuckets, this._staticActiveCellX, this._staticActiveCellZ,
      rec.entity, rec.x0, rec.x1, rec.z0, rec.z1,
    );
  }

  _invalidateStaticCells(dirty) {
    if (!dirty || dirty.length === 0) return;
    const intersects = (x0, x1, z0, z1) => {
      for (let i = 0; i < dirty.length; i++) {
        const d = dirty[i];
        if (x0 <= d.x1 && x1 >= d.x0 && z0 <= d.z1 && z1 >= d.z0) return true;
      }
      return false;
    };
    // A cached static query is stale iff the cells it scanned overlap a changed member span.
    const cache = this._staticQueryCache;
    for (const [key, rec] of cache) {
      if (intersects(rec.x0, rec.x1, rec.z0, rec.z1)) cache.delete(key);
    }
    this.diagnostics.staticQueryCacheEntries = cache.size;
    // Coherent records capture queryRadius unions (dynamic + static), so a static membership
    // change in their rectangle invalidates them by the same intersection rule.
    for (const [key, rec] of this._coherentQueries) {
      if (intersects(rec.x0, rec.x1, rec.z0, rec.z1)) this._coherentQueries.delete(key);
    }
  }

  _cellSpan(e) {
    const c = this.cell;
    const r = e.radius || 0;
    const span = this._spanScratch;
    span.r = r;
    span.x0 = Math.floor((e.pos.x - r) / c);
    span.x1 = Math.floor((e.pos.x + r) / c);
    span.z0 = Math.floor((e.pos.z - r) / c);
    span.z1 = Math.floor((e.pos.z + r) / c);
    return span;
  }

  _recordDynamicMember(e) {
    if (!e || e.id == null || !e.pos) return;
    const span = this._cellSpan(e);
    const rec = {
      entity: e,
      x0: span.x0, x1: span.x1, z0: span.z0, z1: span.z1, r: span.r,
      lastX: e.pos.x, lastZ: e.pos.z, lastR: span.r,
      stamp: this._dynamicSyncStamp,
    };
    this._dynamicMembers.set(e.id, rec);
    const id = e.id;
    if (id >= 0 && id < 4096 && (id | 0) === id) this._dynamicMembersArr[id] = rec;
  }

  _removeDynamicMemberRecord(rec) {
    if (!rec || !rec.entity) return;
    this._removeEntityFromCells(
      this.buckets, this._activeBuckets, this._activeCellX, this._activeCellZ,
      rec.entity, rec.x0, rec.x1, rec.z0, rec.z1,
    );
  }

  _removeEntityFromCells(buckets, activeBuckets, activeCellX, activeCellZ, e, x0, x1, z0, z1) {
    for (let cx = x0; cx <= x1; cx++) {
      const row = buckets.get(cx);
      if (!row) continue;
      for (let cz = z0; cz <= z1; cz++) {
        const b = row.get(cz);
        if (!b || b.length === 0) continue;
        const idx = b.indexOf(e);
        if (idx < 0) continue;
        const last = b.length - 1;
        // Order-preserving removal: a bucket's emission order must equal full-rebuild
        // order so pair resolution never diverges across removal histories.
        for (let i = idx; i < last; i++) b[i] = b[i + 1];
        b.pop();
        // Continuous-world travel must not leave an ever-growing map of empty cell arrays.
        // Active-array references are compacted once per sync after all removals complete.
        if (b.length === 0) { row.delete(cz); row.occupiedZ = null; }
      }
      if (row.size === 0) buckets.delete(cx);
    }
  }

  _compactActiveBuckets(activeBuckets, activeCellX, activeCellZ) {
    let w = 0;
    for (let i = 0; i < activeBuckets.length; i++) {
      if (activeBuckets[i].length > 0) {
        if (w !== i) {
          activeBuckets[w] = activeBuckets[i];
          activeCellX[w] = activeCellX[i];
          activeCellZ[w] = activeCellZ[i];
        }
        w++;
      }
    }
    activeBuckets.length = w;
    activeCellX.length = w;
    activeCellZ.length = w;
  }

  /** Collect entities whose cells overlap the circle (x,z,r). Dedupes by id. */
  queryRadius(x, z, r, out = [], opts = null) {
    const rows = this.queryRadiusView(x, z, r, opts);
    for (let i = 0; i < rows.length; i++) out.push(rows[i]);
    return out;
  }

  /** Read-only broad phase. Consumers that need to sort, append or retain a mutable list use queryRadius. */
  queryRadiusView(x, z, r, opts = null) {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    let candidates = 0;
    const activeCount = this._activeBuckets.length + this._staticActiveBuckets.length;
    const cellSpanX = x1 - x0 + 1;
    const cellSpanZ = z1 - z0 + 1;
    const rectangularVisits = cellSpanX * cellSpanZ;
    const scanActive = activeCount > 0 && rectangularVisits > activeCount * 3;
    const key = queryFootprintKey(x0, x1, z0, z1, scanActive);
    const staticResult = this._cachedStaticQuery(x0, x1, z0, z1, scanActive, key);
    candidates += staticResult.candidates;
    const staticEntities = staticResult.entities;
    // Dynamic membership changes clear the table. A moved or replaced static body
    // gives just the intersecting footprints new arrays. Merge once per pair.
    const cache = this._dynamicQueryCache;
    const cached = cache.get(key);
    let rows;
    if (cached && cached.staticEntities === staticEntities) {
      this.diagnostics.dynamicQueryCacheHits++;
      rows = cached.rows;
    } else {
      this.diagnostics.dynamicQueryCacheMisses++;
      const stamp = this._nextQueryStamp();
      rows = [];
      candidates += this._queryLayer(
        this.buckets, this._activeBuckets, this._activeCellX, this._activeCellZ,
        scanActive, x0, x1, z0, z1, stamp, rows,
      );
      // The static list is already unique. Only dynamic ids take precedence.
      if (!rows.length) rows = staticEntities;
      else {
        const seen = this._seenIds, seenArr = this._seenIdArray;
        for (let i = 0; i < staticEntities.length; i++) {
          const entity = staticEntities[i], id = entity.id;
          if ((id >= 0 && id < 4096 && (id | 0) === id ? seenArr[id] : seen.get(id)) !== stamp) rows.push(entity);
        }
      }
      if (cache.size >= this._dynamicQueryCacheLimit) cache.clear();
      cache.set(key, { staticEntities, rows });
      this.diagnostics.dynamicQueryCacheEntries = cache.size;
    }
    if (!(opts && opts.countDiagnostics === false)) {
      this._pending.queries++;
      this._pending.candidates += candidates;
      this.diagnostics.queries++;
      this.diagnostics.candidates += candidates;
    }
    return rows;
  }

  /** One filtered view for every reader of a step. See StepView. */
  createStepView(keep) {
    return new StepView(this, keep);
  }

  /**
   * Reuse last tick's neighbor list when the query AABB stays inside the same cell rectangle
   * and dynamic membership has not changed (SAP/grid temporal coherence).
   */
  queryRadiusCoherent(key, x, z, r, out = []) {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c);
    const x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c);
    const z1 = Math.floor((z + r) / c);
    const version = this._dynamicQueryVersion;
    let rec = key != null ? this._coherentQueries.get(key) : null;
    if (rec
      && rec.version === version
      && x0 >= rec.x0 && x1 <= rec.x1 && z0 >= rec.z0 && z1 <= rec.z1) {
      this.diagnostics.coherentQueryHits++;
      out.length = 0;
      const src = rec.entities;
      for (let i = 0; i < src.length; i++) out.push(src[i]);
      return out;
    }
    this.diagnostics.coherentQueryMisses++;
    const entities = this.queryRadiusView(x, z, r);
    out.length = 0;
    for (let i = 0; i < entities.length; i++) out.push(entities[i]);
    if (key != null) {
      if (!rec && this._coherentQueries.size >= this._coherentQueryLimit) this._coherentQueries.clear();
      this._coherentQueries.set(key, { x0, x1, z0, z1, version, entities });
    }
    return out;
  }

  /** Batch radius queries. Dense/large queries share one active-bucket traversal per layer. */
  queryRadiusBatch(requests = [], opts = null) {
    if (!Array.isArray(requests) || requests.length === 0) return requests;
    const c = this.cell;
    const requestCount = requests.length;
    const activeCount = this._activeBuckets.length + this._staticActiveBuckets.length;
    const shareResults = !!(opts && opts.shareResults === true);
    const shareSupersetResults = shareResults && !!(opts && opts.shareSupersetResults === true);
    const mutableSharedResults = shareResults && !!(opts && opts.mutableSharedResults === true);
    const footprints = this._batchFootprints;
    let allScanActive = requestCount > 1;
    let unionX0 = Infinity;
    let unionX1 = -Infinity;
    let unionZ0 = Infinity;
    let unionZ1 = -Infinity;

    for (let index = 0; index < requestCount; index++) {
      const request = requests[index];
      let footprint = footprints[index];
      if (!footprint) {
        footprint = { request: null, x0: 0, x1: 0, z0: 0, z1: 0, scanActive: false };
        footprints[index] = footprint;
      }
      const r = Number(request.r) || 0;
      const x0 = Math.floor((request.x - r) / c);
      const x1 = Math.floor((request.x + r) / c);
      const z0 = Math.floor((request.z - r) / c);
      const z1 = Math.floor((request.z + r) / c);
      const scanActive = activeCount > 0
        && ((x1 - x0 + 1) * (z1 - z0 + 1)) > activeCount * 3;
      footprint.request = request;
      footprint.x0 = x0;
      footprint.x1 = x1;
      footprint.z0 = z0;
      footprint.z1 = z1;
      footprint.scanActive = scanActive;
      if (!scanActive) allScanActive = false;
      if (x0 < unionX0) unionX0 = x0;
      if (x1 > unionX1) unionX1 = x1;
      if (z0 < unionZ0) unionZ0 = z0;
      if (z1 > unionZ1) unionZ1 = z1;
    }

    const metas = this._batchMetas;
    let metaCount = 0;
    const canShareSuperset = shareSupersetResults && allScanActive;
    if (canShareSuperset) {
      const firstRequest = footprints[0].request;
      const out = firstRequest.out && !Object.isFrozen(firstRequest.out)
        ? firstRequest.out
        : [];
      out.length = 0;
      for (let index = 0; index < requestCount; index++) footprints[index].request.out = out;
      this._prepareBatchMeta(
        metaCount++, out, unionX0, unionX1, unionZ0, unionZ1, true,
      );
    } else {
      for (let index = 0; index < requestCount; index++) {
        const footprint = footprints[index];
        const request = footprint.request;
        let shared = null;
        if (shareResults) {
          for (let metaIndex = 0; metaIndex < metaCount; metaIndex++) {
            const candidate = metas[metaIndex];
            if (
              candidate.x0 === footprint.x0 && candidate.x1 === footprint.x1
              && candidate.z0 === footprint.z0 && candidate.z1 === footprint.z1
              && candidate.scanActive === footprint.scanActive
            ) {
              shared = candidate;
              break;
            }
          }
        }
        if (shared) {
          // The broadphase result is a function of occupied cells, not the exact center inside
          // those cells. AI applies its exact circular range test afterwards, so sharing this
          // read-only candidate array preserves contacts while eliminating duplicate traversal.
          request.out = shared.out;
          continue;
        }
        const out = request.out && !Object.isFrozen(request.out)
          ? request.out
          : (request.out = []);
        out.length = 0;
        this._prepareBatchMeta(
          metaCount++, out,
          footprint.x0, footprint.x1, footprint.z0, footprint.z1,
          footprint.scanActive,
        );
      }
    }

    // Resolve stable static candidates once per unique query footprint. Dynamic contacts still
    // use the live layer below, while each caller keeps its own output array and ordering.
    for (let index = 0; index < metaCount; index++) {
      const meta = metas[index];
      const staticResult = this._cachedStaticQuery(
        meta.x0, meta.x1, meta.z0, meta.z1, meta.scanActive,
      );
      meta.staticEntities = staticResult.entities;
      meta.candidates += staticResult.candidates;
    }
    this._queryActiveBucketsBatch(
      this._activeBuckets,
      this._activeCellX,
      this._activeCellZ,
      metas,
      metaCount,
    );
    const seen = this._seenIds;
    const seenArr = this._seenIdArray;
    for (let index = 0; index < metaCount; index++) {
      const meta = metas[index];
      // Cell-walk queries share the stamp table. Merge each one's static rows before
      // the next walk overwrites the stamps of any overlapping dynamic lives.
      if (!meta.scanActive) {
        meta.candidates += this._queryLayer(
          this.buckets, this._activeBuckets, this._activeCellX, this._activeCellZ,
          false, meta.x0, meta.x1, meta.z0, meta.z1, meta.stamp, meta.out,
        );
      }
      const staticEntities = meta.staticEntities;
      const metaStamp = meta.stamp;
      for (let staticIndex = 0; staticIndex < staticEntities.length; staticIndex++) {
        const entity = staticEntities[staticIndex];
        const id = entity.id;
        if (meta.scanActive) {
          if (meta.batchSeen.has(id)) continue;
          meta.batchSeen.add(id);
        } else if (id >= 0 && id < 4096 && (id | 0) === id) {
          if (seenArr[id] === metaStamp) continue;
          seenArr[id] = metaStamp;
        } else {
          if (seen.get(id) === metaStamp) continue;
          seen.set(id, metaStamp);
        }
        meta.out.push(entity);
      }
    }
    if (shareResults && !mutableSharedResults) {
      // Opt-in shared batches are immutable by contract: downstream sensor consumers can read
      // the common candidate list but cannot corrupt another formation member's view or the
      // static cache. The production AI's explicitly ephemeral consumer may instead retain
      // mutable high-water scratch because it copies contacts before returning to its caller.
      for (let index = 0; index < metaCount; index++) Object.freeze(metas[index].out);
    }
    if (!(opts && opts.countDiagnostics === false)) {
      let candidates = 0;
      for (let index = 0; index < metaCount; index++) candidates += metas[index].candidates;
      this._pending.queries++;
      this._pending.candidates += candidates;
      this.diagnostics.queries++;
      this.diagnostics.candidates += candidates;
    }
    for (let index = 0; index < requestCount; index++) footprints[index].request = null;
    for (let index = 0; index < metaCount; index++) {
      const meta = metas[index];
      meta.out = null;
      meta.staticEntities = null;
      meta.batchSeen.clear();
    }
    return requests;
  }

  _prepareBatchMeta(index, out, x0, x1, z0, z1, scanActive) {
    let meta = this._batchMetas[index];
    if (!meta) {
      meta = {
        out: null,
        x0: 0,
        x1: 0,
        z0: 0,
        z1: 0,
        stamp: 0,
        batchSeen: null,
        candidates: 0,
        scanActive: false,
        staticEntities: null,
      };
      this._batchMetas[index] = meta;
    }
    const batchSeen = this._batchSeenIds[index]
      || (this._batchSeenIds[index] = new Set());
    batchSeen.clear();
    meta.out = out;
    meta.x0 = x0;
    meta.x1 = x1;
    meta.z0 = z0;
    meta.z1 = z1;
    meta.stamp = this._nextQueryStamp();
    meta.batchSeen = batchSeen;
    meta.candidates = 0;
    meta.scanActive = scanActive;
    meta.staticEntities = null;
    return meta;
  }

  _queryActiveBucketsBatch(activeBuckets, activeCellX, activeCellZ, metas, metaCount) {
    let firstActive = 0;
    while (firstActive < metaCount && !metas[firstActive].scanActive) firstActive++;
    if (firstActive === metaCount) return;
    for (let bucketIndex = 0; bucketIndex < activeBuckets.length; bucketIndex++) {
      const cx = activeCellX[bucketIndex];
      const cz = activeCellZ[bucketIndex];
      const bucket = activeBuckets[bucketIndex];
      for (let metaIndex = firstActive; metaIndex < metaCount; metaIndex++) {
        const meta = metas[metaIndex];
        if (!meta.scanActive
          || cx < meta.x0 || cx > meta.x1 || cz < meta.z0 || cz > meta.z1) continue;
        meta.candidates += bucket.length;
        for (let entityIndex = 0; entityIndex < bucket.length; entityIndex++) {
          const entity = bucket[entityIndex];
          if (meta.batchSeen.has(entity.id)) continue;
          meta.batchSeen.add(entity.id);
          meta.out.push(entity);
        }
      }
    }
  }

  _queryLayer(buckets, activeBuckets, activeCellX, activeCellZ, scanActive, x0, x1, z0, z1, stamp, out) {
    let candidates = 0;
    const seen = this._seenIds;
    const seenArr = this._seenIdArray;
    if (scanActive) {
      for (let i = 0; i < activeBuckets.length; i++) {
        const cx = activeCellX[i];
        if (cx < x0 || cx > x1) continue;
        const cz = activeCellZ[i];
        if (cz < z0 || cz > z1) continue;
        candidates += collectBucket(activeBuckets[i], seen, seenArr, stamp, out);
      }
      return candidates;
    }
    for (let cx = x0; cx <= x1; cx++) {
      const row = buckets.get(cx);
      if (!row) continue;
      // On sparse columns, visit occupied cells in the same z order as
      // the rectangle walk. In-cell motion never invalidates that order.
      if (z1 - z0 > row.size * 2) {
        const zs = row.occupiedZ ??= Array.from(row.keys()).sort((a, b) => a - b);
        for (let i = 0; i < zs.length && zs[i] <= z1; i++) {
          if (zs[i] >= z0) candidates += collectBucket(row.get(zs[i]), seen, seenArr, stamp, out);
        }
      } else {
        for (let cz = z0; cz <= z1; cz++) {
          const b = row.get(cz);
          if (b) candidates += collectBucket(b, seen, seenArr, stamp, out);
        }
      }
    }
    return candidates;
  }

  _nextQueryStamp() {
    let stamp = this._queryStamp + 1;
    if (stamp > 0x7fffffff) {
      stamp = 1;
      this._seenIds.clear();
      this._seenIdArray.fill(0);
    }
    this._queryStamp = stamp;
    return stamp;
  }

  _cachedStaticQuery(x0, x1, z0, z1, scanActive, key = queryFootprintKey(x0, x1, z0, z1, scanActive)) {
    const result = this._staticQueryResult;
    const cache = this._staticQueryCache;
    const cached = cache.get(key);
    if (cached) {
      this.diagnostics.staticQueryCacheHits++;
      result.entities = cached.entities;
      result.candidates = 0;
      return result;
    }

    const entities = [];
    const stamp = this._nextQueryStamp();
    const candidates = this._queryLayer(
      this._staticBuckets,
      this._staticActiveBuckets,
      this._staticActiveCellX,
      this._staticActiveCellZ,
      scanActive,
      x0, x1, z0, z1,
      stamp,
      entities,
    );
    if (cache.size >= this._staticQueryCacheLimit) this._clearStaticQueryCache();
    cache.set(key, { x0, x1, z0, z1, entities });
    this.diagnostics.staticQueryCacheEntries = cache.size;
    this.diagnostics.staticQueryCacheMisses++;
    result.entities = entities;
    result.candidates = candidates;
    return result;
  }

  _clearStaticQueryCache() {
    this._staticQueryCache.clear();
    this.diagnostics.staticQueryCacheEntries = 0;
  }

  _clearDynamicQueryCache() {
    this._dynamicQueryCache.clear();
    this.diagnostics.dynamicQueryCacheEntries = 0;
  }

  _clearDynamicLayer() {
    this.buckets.clear();
    this._activeBuckets.length = 0;
    this._activeCellX.length = 0;
    this._activeCellZ.length = 0;
    this._dynamicMembers.clear();
    this._dynamicMembersArr.fill(undefined);
    this._clearDynamicQueryCache();
  }

  _clearStaticLayer() {
    this._clearStaticQueryCache();
    this._coherentQueries.clear();
    this._staticMembers.clear();
    this._staticBuckets.clear();
    this._staticActiveBuckets.length = 0;
    this._staticActiveCellX.length = 0;
    this._staticActiveCellZ.length = 0;
  }

  _updateActiveDiagnostics() {
    this.diagnostics.dynamicBuckets = this._activeBuckets.length;
    this.diagnostics.staticBuckets = this._staticActiveBuckets.length;
    this.diagnostics.activeBuckets = this.diagnostics.dynamicBuckets + this.diagnostics.staticBuckets;
  }

  flushPerfCounters(perfRuntime) {
    const p = this._pending;
    if (!perfRuntime || typeof perfRuntime.recordSpatialHash !== 'function') {
      p.rebuilds = 0;
      p.dynamicRebuilds = 0;
      p.dynamicFullRebuilds = 0;
      p.dynamicReinserts = 0;
      p.dynamicUnchanged = 0;
      p.staticReinserts = 0;
      p.staticUnchanged = 0;
      p.gateSkips = 0;
      p.queries = 0;
      p.candidates = 0;
      return;
    }
    if (
      !p.rebuilds && !p.dynamicRebuilds && !p.dynamicFullRebuilds &&
      !p.dynamicReinserts && !p.dynamicUnchanged && !p.gateSkips &&
      !p.queries && !p.candidates &&
      !p.staticReinserts && !p.staticUnchanged
    ) return;
    perfRuntime.recordSpatialHash(p);
    p.rebuilds = 0;
    p.dynamicRebuilds = 0;
    p.dynamicFullRebuilds = 0;
    p.dynamicReinserts = 0;
    p.dynamicUnchanged = 0;
    p.staticReinserts = 0;
    p.staticUnchanged = 0;
    p.gateSkips = 0;
    p.queries = 0;
    p.candidates = 0;
  }
}
