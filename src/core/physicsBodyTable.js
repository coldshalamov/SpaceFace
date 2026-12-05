// SG-02 body table (ENGINE Track A, step A1): one row per owner record, column storage.
//
// The SG-02 dynamic body owner used to keep each body's bookkeeping as loose fields on its
// record object (the f32 pose Rapier last returned, the proxy selector answer, the coincident
// reach), touched through megamorphic property reads every tick. The table moves that state into
// columns indexed by a stable per-record row, so the owner's per-tick sync pass reads columns.
//
// ROW RULE: a row is allocated when the record is built and released when the record is
// removed. Freed rows are reused lowest-first, so the row a record gets depends only on the
// owner's own allocation history (deterministic). Code outside the owner may swap or discard
// records without telling the table (Orchard recovery, Ceres layout staging); the owner calls
// `reclaim` whenever the table holds more rows than its records map, which frees every row whose
// record is no longer the map's record for its id. A member record without a row of its own
// gets one lazily, with its pose unknown, so a row is never trusted for a record it does not hold.
//
// POSE COLUMNS: poseX / poseZ are Float32Array because Rapier stores f32: every value the
// owner mirrors is already an f32 (a Rapier read or a Math.fround of a written value), so the
// column stores it exactly. POSE_KNOWN says whether the mirror is valid; a row without it (or a
// record without a row) reads the body live, which returns the same f32 the mirror would hold.
//
// PROXY SELECTOR CACHE: the proxy id a bound dynamic body resolved to, keyed by the same field
// set the collision-proxy resolver itself compares for that body's fast-dynamic kind
// (proxyFingerprintMatchesFastDynamic). The owner only reaches this cache after its binding
// check has proven the entity, body object, body revision and type unchanged, so those are not
// keyed again. Kind 0 bodies (outside the resolver's fast-dynamic classes) are never cached.

export const ROW_FLAG_POSE_KNOWN = 1;       // poseX/poseZ mirror the body's f32 translation
export const ROW_FLAG_PROXY_CACHED = 2;     // proxyId + proxy key hold a selector answer
export const ROW_FLAG_WORKFLEET = 4;        // last Ceres workfleet role evaluation found a role
export const ROW_FLAG_WORKFLEET_CACHED = 8; // workfleet inputs hold the last evaluation's inputs

// Proxy key: one flat slot block per row, in the resolver's compare order.
const PK_SPEC = 0;
const PK_DATA = 1;
const PK_COLLIDES = 2;
const PK_MANIFEST = 3;
const PK_MATERIAL = 4;
const PK_MEASURED_SKIN = 5;
const PK_SHAPE = 6;
const PK_DYNAMIC = 7;
const PK_DATA_PROXY = 8;
const PK_DATA_DEF_ID = 9;
const PK_DATA_PLACE_ID = 10;            // kind 2 and 3
const PK_ID = 11;                       // kind 3 (and kind 3 without a data shell)
const PK_DATA_ARCHETYPE_GLB = 12;       // kind 3 ...
const PK_DATA_TYPE_ID = 13;
const PK_DATA_LOOT_TABLE_ID = 14;
const PK_DATA_TRAFFIC_ROLE = 15;
const PK_DATA_IS_GATE = 16;
const PK_DATA_IS_WORMHOLE = 17;
export const PROXY_KEY_SLOTS = 18;

// Ceres workfleet role inputs (ceresWorkfleetSlideRole reads the role, the world record id and
// the body's manifest), captured together with the verdict every time the owner evaluates it.
const WF_ENTITY = 0;
const WF_DATA = 1;
const WF_ROLE = 2;
const WF_RECORD_ID = 3;
const WF_MANIFEST = 4;
export const WORKFLEET_INPUT_SLOTS = 5;

const INITIAL_CAPACITY = 64;

// Grow a plain array by pushing, so V8 keeps it in packed (fast) element storage; setting
// `.length` past the end turns a large array into dictionary storage.
function pushFill(array, count, value) {
  for (let i = 0; i < count; i++) array.push(value);
}

export class PhysicsBodyTable {
  constructor(capacity = INITIAL_CAPACITY) {
    this.capacity = 0;
    this.records = [];
    this.entities = [];
    this.ids = [];
    this.proxyId = [];
    this.proxyKey = [];
    this.workfleetInputs = [];
    // Coincident-spawn partner reach, cached against the spine array it was computed from.
    this.reachSpines = [];
    this.reach = new Float64Array(0);
    this.poseX = new Float32Array(0);
    this.poseZ = new Float32Array(0);
    this.flags = new Uint8Array(0);
    this.proxyKind = new Uint8Array(0);
    this.stamp = new Int32Array(0);
    this._live = new Uint8Array(0);
    this._heap = new Int32Array(0);
    this._heapSize = 0;
    this._fresh = 0;
    this.count = 0;
    this._grow(Math.max(1, capacity | 0));
  }

  _grow(min) {
    let next = this.capacity || INITIAL_CAPACITY;
    while (next < min) next *= 2;
    if (next === this.capacity) return;
    const copy = (Ctor, old, fill = 0) => {
      const a = new Ctor(next);
      if (fill !== 0) a.fill(fill);
      a.set(old);
      return a;
    };
    this.poseX = copy(Float32Array, this.poseX);
    this.poseZ = copy(Float32Array, this.poseZ);
    this.reach = copy(Float64Array, this.reach);
    this.flags = copy(Uint8Array, this.flags);
    this.proxyKind = copy(Uint8Array, this.proxyKind);
    this.stamp = copy(Int32Array, this.stamp, -1);
    this._live = copy(Uint8Array, this._live);
    this._heap = copy(Int32Array, this._heap);
    const added = next - this.capacity;
    pushFill(this.records, added, null);
    pushFill(this.entities, added, null);
    pushFill(this.ids, added, null);
    pushFill(this.proxyId, added, null);
    pushFill(this.reachSpines, added, null);
    pushFill(this.proxyKey, added * PROXY_KEY_SLOTS, undefined);
    pushFill(this.workfleetInputs, added * WORKFLEET_INPUT_SLOTS, undefined);
    this.capacity = next;
  }

  _take(rec, entity) {
    let row;
    if (this._heapSize > 0) row = this._heapPop();
    else {
      if (this._fresh >= this.capacity) this._grow(this._fresh + 1);
      row = this._fresh++;
    }
    this._live[row] = 1;
    this.count++;
    this.records[row] = rec;
    this.entities[row] = entity;
    this.ids[row] = entity ? entity.id : null;
    this.proxyId[row] = null;
    this.reachSpines[row] = null;
    this.reach[row] = 0;
    this.proxyKind[row] = 0;
    this.stamp[row] = -1;
    const p = row * PROXY_KEY_SLOTS;
    for (let i = 0; i < PROXY_KEY_SLOTS; i++) this.proxyKey[p + i] = undefined;
    const w = row * WORKFLEET_INPUT_SLOTS;
    for (let i = 0; i < WORKFLEET_INPUT_SLOTS; i++) this.workfleetInputs[w + i] = undefined;
    return row;
  }

  /** A row for a freshly built record. The pose mirror starts known at (x, z). */
  alloc(rec, entity, x, z) {
    const row = this._take(rec, entity);
    this.poseX[row] = x;
    this.poseZ[row] = z;
    this.flags[row] = ROW_FLAG_POSE_KNOWN;
    return row;
  }

  /** A row for a member record that arrived without one (pose unknown: the next read is live). */
  adopt(rec, entity) {
    const row = this._take(rec, entity);
    this.poseX[row] = 0;
    this.poseZ[row] = 0;
    this.flags[row] = 0;
    return row;
  }

  /** Release a record's row. Only the record that owns the row may free it. */
  free(row, rec) {
    if (!(row >= 0 && row < this.capacity) || !this._live[row] || this.records[row] !== rec) return false;
    this._release(row);
    return true;
  }

  _release(row) {
    this._live[row] = 0;
    this.count--;
    this.records[row] = null;
    this.entities[row] = null;
    this.ids[row] = null;
    this.proxyId[row] = null;
    this.reachSpines[row] = null;
    this.flags[row] = 0;
    this.proxyKind[row] = 0;
    this.stamp[row] = -1;
    const p = row * PROXY_KEY_SLOTS;
    for (let i = 0; i < PROXY_KEY_SLOTS; i++) this.proxyKey[p + i] = undefined;
    const w = row * WORKFLEET_INPUT_SLOTS;
    for (let i = 0; i < WORKFLEET_INPUT_SLOTS; i++) this.workfleetInputs[w + i] = undefined;
    this._heapPush(row);
  }

  /**
   * Free every live row whose record is not `records.get(id)` for the id it was allocated under
   * (a record swapped or discarded outside the owner). Rows are visited in row order.
   */
  reclaim(records) {
    let freed = 0;
    for (let row = 0; row < this._fresh; row++) {
      if (this._live[row] !== 1) continue;
      if (records.get(this.ids[row]) === this.records[row]) continue;
      this._release(row);
      freed++;
    }
    return freed;
  }

  isLive(row) { return row >= 0 && row < this.capacity && this._live[row] === 1; }

  /** True when `row` belongs to `rec` in this table. */
  owns(row, rec) { return row >= 0 && row < this.capacity && this._live[row] === 1 && this.records[row] === rec; }

  // ---- pose mirror ----

  setPose(row, x, z) {
    this.poseX[row] = x;
    this.poseZ[row] = z;
    this.flags[row] |= ROW_FLAG_POSE_KNOWN;
  }

  forgetPose(row) { this.flags[row] &= ~ROW_FLAG_POSE_KNOWN; }

  poseKnown(row) { return (this.flags[row] & ROW_FLAG_POSE_KNOWN) !== 0; }

  // ---- proxy selector cache ----

  /**
   * The cached proxy id when the resolver's fast-dynamic key for this row is unchanged, else
   * `undefined`. The caller has already proven the entity, body, body revision and type.
   */
  cachedProxyId(row, entity, body, spec) {
    const kind = this.proxyKind[row];
    if (kind === 0) return undefined;
    const k = this.proxyKey;
    const p = row * PROXY_KEY_SLOTS;
    const data = entity.data;
    if (k[p + PK_SPEC] !== spec || k[p + PK_DATA] !== data || k[p + PK_COLLIDES] !== entity.collides
      || k[p + PK_MANIFEST] !== body.collisionProxyManifest
      || k[p + PK_MATERIAL] !== body.material
      || k[p + PK_MEASURED_SKIN] !== body.useMeasuredSkin
      || k[p + PK_SHAPE] !== body.shape
      || k[p + PK_DYNAMIC] !== body.dynamic) return undefined;
    if (!data || typeof data !== 'object') {
      // The resolver keeps a data-less body only in kind 3, keyed by its id.
      return kind === 3 && k[p + PK_ID] === entity.id ? this.proxyId[row] : undefined;
    }
    if (k[p + PK_DATA_PROXY] !== data.collisionProxy || k[p + PK_DATA_DEF_ID] !== data.defId) return undefined;
    if (kind === 1) return this.proxyId[row];
    if (k[p + PK_DATA_PLACE_ID] !== data.placeId) return undefined;
    if (kind === 2) return this.proxyId[row];
    if (k[p + PK_ID] !== entity.id
      || k[p + PK_DATA_ARCHETYPE_GLB] !== data.archetypeGlb
      || k[p + PK_DATA_TYPE_ID] !== data.typeId
      || k[p + PK_DATA_LOOT_TABLE_ID] !== data.lootTableId
      || k[p + PK_DATA_TRAFFIC_ROLE] !== data.trafficRole
      || k[p + PK_DATA_IS_GATE] !== data.isGate
      || k[p + PK_DATA_IS_WORMHOLE] !== data.isWormhole) return undefined;
    return this.proxyId[row];
  }

  /**
   * Record the selector's answer with the key of the resolver's fast-dynamic `kind` (1-3).
   * Any other kind clears the cache, so the selector runs again next time.
   */
  captureProxy(row, entity, body, spec, kind, proxyId) {
    if (!(kind >= 1 && kind <= 3) || !body || typeof body !== 'object') {
      this.proxyKind[row] = 0;
      this.proxyId[row] = null;
      this.flags[row] &= ~ROW_FLAG_PROXY_CACHED;
      return;
    }
    const k = this.proxyKey;
    const p = row * PROXY_KEY_SLOTS;
    const rawData = entity.data;
    const d = rawData && typeof rawData === 'object' ? rawData : null;
    k[p + PK_SPEC] = spec;
    k[p + PK_DATA] = rawData;
    k[p + PK_COLLIDES] = entity.collides;
    k[p + PK_MANIFEST] = body.collisionProxyManifest;
    k[p + PK_MATERIAL] = body.material;
    k[p + PK_MEASURED_SKIN] = body.useMeasuredSkin;
    k[p + PK_SHAPE] = body.shape;
    k[p + PK_DYNAMIC] = body.dynamic;
    k[p + PK_DATA_PROXY] = d ? d.collisionProxy : undefined;
    k[p + PK_DATA_DEF_ID] = d ? d.defId : undefined;
    k[p + PK_DATA_PLACE_ID] = d ? d.placeId : undefined;
    k[p + PK_ID] = entity.id;
    k[p + PK_DATA_ARCHETYPE_GLB] = d ? d.archetypeGlb : undefined;
    k[p + PK_DATA_TYPE_ID] = d ? d.typeId : undefined;
    k[p + PK_DATA_LOOT_TABLE_ID] = d ? d.lootTableId : undefined;
    k[p + PK_DATA_TRAFFIC_ROLE] = d ? d.trafficRole : undefined;
    k[p + PK_DATA_IS_GATE] = d ? d.isGate : undefined;
    k[p + PK_DATA_IS_WORMHOLE] = d ? d.isWormhole : undefined;
    this.proxyKind[row] = kind;
    this.proxyId[row] = proxyId;
    this.flags[row] |= ROW_FLAG_PROXY_CACHED;
  }

  // ---- Ceres workfleet verdict cache ----

  /**
   * True when the last workfleet role evaluation for this row answered "no role" from inputs
   * identical to the current ones, so the evaluation would answer the same and can be skipped.
   */
  workfleetSkippable(row, entity) {
    const f = this.flags[row];
    if ((f & ROW_FLAG_WORKFLEET_CACHED) === 0 || (f & ROW_FLAG_WORKFLEET) !== 0) return false;
    const k = this.workfleetInputs;
    const w = row * WORKFLEET_INPUT_SLOTS;
    if (k[w + WF_ENTITY] !== entity) return false;
    const body = entity && entity.physicsBody;
    if (k[w + WF_MANIFEST] !== (body ? body.collisionProxyManifest : undefined)) return false;
    const data = entity && entity.data;
    if (k[w + WF_DATA] !== data) return false;
    if (!data) return true;
    return k[w + WF_ROLE] === data.ceresWorkfleetRole && k[w + WF_RECORD_ID] === data.worldRecordId;
  }

  captureWorkfleet(row, entity, hasRole) {
    const k = this.workfleetInputs;
    const w = row * WORKFLEET_INPUT_SLOTS;
    const body = entity && entity.physicsBody;
    const data = entity && entity.data;
    k[w + WF_ENTITY] = entity;
    k[w + WF_MANIFEST] = body ? body.collisionProxyManifest : undefined;
    k[w + WF_DATA] = data;
    k[w + WF_ROLE] = data ? data.ceresWorkfleetRole : undefined;
    k[w + WF_RECORD_ID] = data ? data.worldRecordId : undefined;
    let f = this.flags[row] | ROW_FLAG_WORKFLEET_CACHED;
    f = hasRole ? (f | ROW_FLAG_WORKFLEET) : (f & ~ROW_FLAG_WORKFLEET);
    this.flags[row] = f;
  }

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
