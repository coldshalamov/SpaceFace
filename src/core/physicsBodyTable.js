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
//
// POST-SOLVE COLUMNS (step A2): `post` holds each row's last Rapier readback in the planar layout
// rapierBodyIO.js reads and writes (PLANAR_STRIDE f32 per row: translation xyz, rotation xyzw,
// linvel xyz, angvel xyz). `postFlags` says which parts are still the body's values: POST_HAS is
// set by the first readback of the row's record, and a dirty bit is set when the owner writes that
// part of the body after the readback (Rapier rounds and normalizes, so a written value is re-read,
// never mirrored). `staged` is the matching f64 block the owner fills before a batched write.
//
// KINEMATICS COLUMNS: the planar motion the owner last published for the row (local x/z, velocity,
// yaw, yaw rate), f64 because the published values are the owner's math, not Rapier's f32.
// ROW_FLAG_KIN_KNOWN says the row holds them. `RowKinematics` is the record's read/write view of
// them for code outside the owner; a record whose row is reclaimed keeps its last kinematics in
// its view and hands them to the row it is adopted into.

import { PLANAR_QY, PLANAR_TX, PLANAR_TZ, PLANAR_VX, PLANAR_VZ, PLANAR_WY } from './rapierBodyIO.js';
import { createCsrGrid, CSR_COORD_LIMIT } from './csrGrid.js';
import { articulatedColliderRadius } from './articulatedColliderBounds.js';
import { watchSleepingCommands, unwatchSleepingCommands } from './physicsAuthority.js';

export const ROW_FLAG_POSE_KNOWN = 1;       // poseX/poseZ mirror the body's f32 translation
export const ROW_FLAG_PROXY_CACHED = 2;     // proxyId + proxy key hold a selector answer
export const ROW_FLAG_WORKFLEET = 4;        // last Ceres workfleet role evaluation found a role
export const ROW_FLAG_WORKFLEET_CACHED = 8; // workfleet inputs hold the last evaluation's inputs
export const ROW_FLAG_KIN_KNOWN = 16;       // kin* columns hold the record's published kinematics
const ROW_FLAG_RESTING = 32;               // last native sleep has been published
export const ROSTER_CCD = 1;
export const ROSTER_FLOOR = 2;
export const ROSTER_WORKFLEET = 4;

/** Floats per row in `post` / `staged` (rapierBodyIO.js planar layout). */
export const POST_STRIDE = 13;
export const POST_HAS = 1;       // the row's record has been read back at least once
export const POST_P_DIRTY = 2;   // translation written since the readback
export const POST_V_DIRTY = 4;   // linvel written since the readback
export const POST_W_DIRTY = 8;   // angvel written since the readback
export const POST_Q_DIRTY = 16;  // rotation written since the readback
export const POST_Q_READ = 32;   // the readback included the rotation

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
    this.handle = new Float64Array(0);
    this.slot = new Int32Array(0);
    // Prediction math stays f64 after the native f32 read, just like published kinematics.
    this.pred = new Float64Array(0);
    this.stepFlags = new Uint8Array(0);
    this.giveRows = new Int32Array(0);
    this.outPending = new Int32Array(0);
    this.outMasks = new Uint8Array(0);
    this.rosterRows = new Int32Array(0);
    // Bit positions follow solver order, not reusable row numbers. A wake only
    // changes one bit. The compact projection is shared by both body passes.
    this._ordinal = new Int32Array(0);
    this._stepBits = new Uint32Array(0);
    this._stepRows = new Int32Array(0);
    this._stepDirty = true;
    this._restingHandles = new Map();
    // The resting rows packed at the front, with each row's place in that list.
    this._restRows = new Int32Array(0);
    this._restAt = new Int32Array(0);
    this._restCount = 0;
    this._sweepTick = -1;
    this._sweepCount = 0;
    this._sleepGrid = null;
    this._acceptActive = handle => {
      const row = this._restingHandles.get(handle);
      if (row !== undefined) this.activate(row);
    };
    this.rosterByInput = new Int32Array(0);
    this.rosterFlags = new Uint8Array(0);
    this.rosterBody = [];
    this.rosterSpec = [];
    this.rosterType = [];
    this.rosterLife = [];
    this.rosterProxyId = [];
    this.rosterPos = [];
    this._rosterCount = 0;
    this._rosterDirty = true;
    // Coincident-spawn partner reach, cached against the spine array it was computed from.
    this.reachSpines = [];
    this.reach = new Float64Array(0);
    this.poseX = new Float32Array(0);
    this.poseZ = new Float32Array(0);
    this.flags = new Uint8Array(0);
    this.posePending = new Uint8Array(0);
    this.proxyKind = new Uint8Array(0);
    this.stamp = new Int32Array(0);
    this.post = new Float32Array(0);
    this.staged = new Float64Array(0);
    this.postFlags = new Uint8Array(0);
    this.kinX = new Float64Array(0);
    this.kinZ = new Float64Array(0);
    this.kinVx = new Float64Array(0);
    this.kinVz = new Float64Array(0);
    this.kinYaw = new Float64Array(0);
    this.kinWy = new Float64Array(0);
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
    const copy = (Ctor, old, fill = 0, stride = 1) => {
      const a = new Ctor(next * stride);
      if (fill !== 0) a.fill(fill);
      a.set(old);
      return a;
    };
    this.poseX = copy(Float32Array, this.poseX);
    this.poseZ = copy(Float32Array, this.poseZ);
    this.reach = copy(Float64Array, this.reach);
    this.flags = copy(Uint8Array, this.flags);
    this.posePending = copy(Uint8Array, this.posePending);
    this.proxyKind = copy(Uint8Array, this.proxyKind);
    this.stamp = copy(Int32Array, this.stamp, -1);
    this.handle = copy(Float64Array, this.handle, NaN);
    this.slot = copy(Int32Array, this.slot, -1);
    this.pred = copy(Float64Array, this.pred, 0, POST_STRIDE);
    this.stepFlags = copy(Uint8Array, this.stepFlags);
    this.giveRows = copy(Int32Array, this.giveRows);
    this.outPending = copy(Int32Array, this.outPending);
    this.outMasks = copy(Uint8Array, this.outMasks);
    this.rosterRows = copy(Int32Array, this.rosterRows);
    this._ordinal = copy(Int32Array, this._ordinal);
    this._restRows = copy(Int32Array, this._restRows);
    this._restAt = copy(Int32Array, this._restAt);
    this._stepRows = copy(Int32Array, this._stepRows);
    const bits = new Uint32Array(Math.ceil(next / 32));
    bits.set(this._stepBits);
    this._stepBits = bits;
    this.rosterFlags = copy(Uint8Array, this.rosterFlags);
    this.post = copy(Float32Array, this.post, 0, POST_STRIDE);
    this.staged = copy(Float64Array, this.staged, 0, POST_STRIDE);
    this.postFlags = copy(Uint8Array, this.postFlags);
    this.kinX = copy(Float64Array, this.kinX);
    this.kinZ = copy(Float64Array, this.kinZ);
    this.kinVx = copy(Float64Array, this.kinVx);
    this.kinVz = copy(Float64Array, this.kinVz);
    this.kinYaw = copy(Float64Array, this.kinYaw);
    this.kinWy = copy(Float64Array, this.kinWy);
    this._live = copy(Uint8Array, this._live);
    this._heap = copy(Int32Array, this._heap);
    const added = next - this.capacity;
    pushFill(this.records, added, null);
    pushFill(this.entities, added, null);
    pushFill(this.ids, added, null);
    pushFill(this.proxyId, added, null);
    pushFill(this.rosterBody, added, null);
    pushFill(this.rosterSpec, added, null);
    pushFill(this.rosterType, added, undefined);
    pushFill(this.rosterLife, added, undefined);
    pushFill(this.rosterProxyId, added, null);
    pushFill(this.rosterPos, added, null);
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
    this.handle[row] = rec?.body?.handle ?? NaN;
    this._rosterDirty = true;
    this.proxyId[row] = null;
    this.reachSpines[row] = null;
    this.reach[row] = 0;
    this.posePending[row] = 0;
    this.proxyKind[row] = 0;
    this.stamp[row] = -1;
    this.postFlags[row] = 0;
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

  /**
   * A row for a member record that arrived without one (pose unknown: the next read is live).
   * Kinematics the record kept in its view while it had no row move into the row.
   */
  adopt(rec, entity) {
    const row = this._take(rec, entity);
    this.poseX[row] = 0;
    this.poseZ[row] = 0;
    this.flags[row] = 0;
    const view = rec && rec.kinematics;
    if (view instanceof RowKinematics && view._known) {
      this.setKinematics(row, view._x, view._z, view._vx, view._vz, view._yaw, view._wy);
    }
    return row;
  }

  /** Release a record's row. Only the record that owns the row may free it. */
  free(row, rec) {
    if (!(row >= 0 && row < this.capacity) || !this._live[row] || this.records[row] !== rec) return false;
    this._release(row);
    return true;
  }

  _release(row) {
    const rec = this.records[row];
    this.activate(row);
    const view = rec && rec.kinematics;
    if (view instanceof RowKinematics && view.rec === rec) view._keep(this, row);
    this._live[row] = 0;
    this.count--;
    this.records[row] = null;
    this.entities[row] = null;
    this.ids[row] = null;
    this.handle[row] = NaN;
    this.slot[row] = -1;
    const predOffset = row * POST_STRIDE;
    this.pred.fill(0, predOffset, predOffset + POST_STRIDE);
    this.stepFlags[row] = 0;
    this.rosterFlags[row] = 0;
    this.rosterBody[row] = null;
    this.rosterSpec[row] = null;
    this.rosterType[row] = undefined;
    this.rosterLife[row] = undefined;
    this.rosterProxyId[row] = null;
    this.rosterPos[row] = null;
    this._rosterDirty = true;
    this.proxyId[row] = null;
    this.reachSpines[row] = null;
    this.flags[row] = 0;
    this.posePending[row] = 0;
    this.proxyKind[row] = 0;
    this.stamp[row] = -1;
    this.postFlags[row] = 0;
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

  // The ordered projection is rebuilt on row lifetime edges. A stand-in record without an
  // owned row is picked up by reconciliation and the next projection includes its new row.
  orderDynamicRows(dynamicRecords) {
    if (this._rosterDirty || this._rosterCount !== dynamicRecords.size) {
      let count = 0;
      this._stepBits.fill(0);
      for (const rec of dynamicRecords) {
        const row = rec._row;
        if (!this.owns(row, rec)) continue;
        this._ordinal[row] = count;
        if (!this.resting(row)) this._stepBits[count >>> 5] |= 1 << (count & 31);
        this.rosterRows[count++] = row;
      }
      this._rosterCount = count;
      this._rosterDirty = false;
      this._stepDirty = true;
    }
    return this._rosterCount;
  }

  resting(row) { return (this.flags[row] & ROW_FLAG_RESTING) !== 0; }

  get hasRestingRows() { return this._restingHandles.size !== 0; }
  restingRows() { return this._restingHandles.values(); }

  // False only when no resting body's bounding circle can reach the box, so a native contact or
  // sweep query around it could not name a sleeper. An unknown pose or shape answers true.
  restingNear(x, z, halfX, halfZ, sweepTick) {
    // During prediction sleepers can wake, but no new body can fall asleep.
    // Share a frozen row index among the sweeps in this solve. Occasional
    // queries, support checks outside the solve and small sets stay linear.
    let count = this._restCount;
    let index = null;
    if (count >= 32 && sweepTick !== undefined) {
      if (sweepTick !== this._sweepTick) {
        this._sweepTick = sweepTick;
        this._sweepCount = 0;
      }
      if (++this._sweepCount === 4) this._indexSleepers();
      if (this._sweepCount >= 4) {
        index = this._sleepGrid;
        if (!Number.isFinite(index.reach + halfX + halfZ + x + z)) return true;
        const dx = halfX + index.reach, dz = halfZ + index.reach;
        count = index.grid.queryBounds(x - dx, z - dz, x + dx, z + dz, index.hits);
      }
    }
    for (let i = 0; i < count; i++) {
      const row = index ? index.rows[index.hits[i]] : this._restRows[i];
      if (index && !this.resting(row)) continue;
      if (!this.poseKnown(row)) return true;
      const reach = articulatedColliderRadius(this.records[row]);
      if (!(Math.abs(this.poseX[row] - x) > halfX + reach || Math.abs(this.poseZ[row] - z) > halfZ + reach)) return true;
    }
    return false;
  }

  _indexSleepers() {
    const n = this._restCount;
    let index = this._sleepGrid;
    if (!index || index.rows.length < n) {
      const cap = this.capacity;
      this._sleepGrid = index = {
        grid: createCsrGrid({ cellSize: 64, capacity: cap }), reach: 0,
        rows: new Int32Array(cap), hits: new Int32Array(cap),
        xs: new Float32Array(cap), zs: new Float32Array(cap),
      };
    }
    let reach = 0;
    for (let i = 0; i < n; i++) {
      const row = this._restRows[i];
      const x = this.poseX[row], z = this.poseZ[row];
      if (!this.poseKnown(row) || !(Math.abs(x) <= CSR_COORD_LIMIT && Math.abs(z) <= CSR_COORD_LIMIT)) {
        index.reach = Infinity;
        return;
      }
      index.rows[i] = row;
      index.xs[i] = x;
      index.zs[i] = z;
      reach = Math.max(reach, articulatedColliderRadius(this.records[row]));
    }
    // Pad the broad query only. The same per-row bound still decides admission.
    index.reach = reach + 1e-4;
    index.grid.build(index.xs, index.zs, n);
  }

  bindSleepingCommands(inbox) {
    this._commandWakes = inbox;
    for (const row of this.restingRows()) watchSleepingCommands(this.entities[row], inbox);
  }

  rest(row, inbox) {
    if (this.resting(row)) return;
    this._commandWakes = inbox;
    if (inbox) watchSleepingCommands(this.entities[row], inbox);
    this.flags[row] |= ROW_FLAG_RESTING;
    this._restingHandles.set(this.handle[row], row);
    this._restAt[row] = this._restCount;
    this._restRows[this._restCount++] = row;
    const i = this._ordinal[row];
    this._stepBits[i >>> 5] &= ~(1 << (i & 31));
    this._stepDirty = true;
  }

  activate(row) {
    if (!this.resting(row)) return;
    if (this._commandWakes) unwatchSleepingCommands(this.entities[row], this._commandWakes);
    this.flags[row] &= ~ROW_FLAG_RESTING;
    this._restingHandles.delete(this.handle[row]);
    const last = this._restRows[--this._restCount];
    this._restRows[this._restAt[row]] = last;
    this._restAt[last] = this._restAt[row];
    const i = this._ordinal[row];
    this._stepBits[i >>> 5] |= 1 << (i & 31);
    this._stepDirty = true;
  }

  // The island manager also reports contact wakes below the force-event
  // threshold and when gameplay contact capture is disabled.
  acceptSolverWakes(islands) {
    if (!this._restCount) return;
    // A sparse parked set is cheaper to poll than crossing the wasm callback
    // boundary for every active handle. Walk backwards because activate swaps
    // in the tail. Neither path changes the ordinal used for publication.
    if (this._restCount * 4 < this.stepCount) {
      for (let i = this._restCount - 1; i >= 0; i--) {
        const row = this._restRows[i];
        if (!this.records[row].body.isSleeping()) this.activate(row);
      }
    } else {
      islands.forEachActiveRigidBodyHandle(this._acceptActive);
    }
  }

  get stepCount() { return this._rosterCount - this._restingHandles.size; }

  stepRows() {
    if (!this._restingHandles.size) return this.rosterRows;
    if (this._stepDirty) {
      let count = 0;
      for (let word = 0; word * 32 < this._rosterCount; word++) {
        let bits = this._stepBits[word];
        while (bits) {
          const bit = 31 - Math.clz32(bits & -bits);
          this._stepRows[count++] = this.rosterRows[word * 32 + bit];
          bits &= bits - 1;
        }
      }
      this._stepDirty = false;
    }
    return this._stepRows;
  }

  // ---- pose mirror ----

  setPose(row, x, z) {
    this.poseX[row] = x;
    this.poseZ[row] = z;
    this.flags[row] |= ROW_FLAG_POSE_KNOWN;
  }

  forgetPose(row) { this.flags[row] &= ~ROW_FLAG_POSE_KNOWN; }

  poseKnown(row) { return (this.flags[row] & ROW_FLAG_POSE_KNOWN) !== 0; }

  // ---- published kinematics ----

  setKinematics(row, x, z, vx, vz, yaw, wy) {
    this.kinX[row] = x;
    this.kinZ[row] = z;
    this.kinVx[row] = vx;
    this.kinVz[row] = vz;
    this.kinYaw[row] = yaw;
    this.kinWy[row] = wy;
    this.flags[row] |= ROW_FLAG_KIN_KNOWN;
  }

  kinKnown(row) { return (this.flags[row] & ROW_FLAG_KIN_KNOWN) !== 0; }

  // Ignore solver dust below one hundredth of a world unit per second. A chip may
  // have essentially no centre velocity and still be turning perceptibly.
  fragmentMoving(row, radius) {
    if (!this.kinKnown(row)) return true;
    const vx = this.kinVx[row], vz = this.kinVz[row];
    const rim = this.kinWy[row] * Math.max(1, radius);
    return vx * vx + vz * vz > 0.0001 || rim * rim > 0.0001;
  }

  /** The record's kinematics view (rec.kinematics) for readers outside the owner. */
  kinematicsView(rec) { return new RowKinematics(this, rec); }

  setPrediction(row, x, z, vx, vz, yaw, wy) {
    const o = row * POST_STRIDE;
    const pred = this.pred;
    pred[o + PLANAR_TX] = x;
    pred[o + PLANAR_TZ] = z;
    pred[o + PLANAR_VX] = vx;
    pred[o + PLANAR_VZ] = vz;
    pred[o + PLANAR_QY] = yaw;
    pred[o + PLANAR_WY] = wy;
  }

  predictionView(row) { return new RowPrediction(this, row * POST_STRIDE); }

  // ---- post-solve readback flags ----

  /** Mark `bits` dirty when the row has a readback (a write after it must be re-read). */
  markPostDirty(row, bits) {
    if ((this.postFlags[row] & POST_HAS) !== 0) this.postFlags[row] |= bits;
  }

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

// A record's published kinematics (x, z, vx, vz, yaw, wy) read and written through its body-table
// row, for code outside the owner (the owner reads the columns). Every field reads undefined while
// the record has no known kinematics, which is what `rec.kinematics && rec.kinematics.yaw` read
// when the record carried no kinematics object. While the record has no row of its own the view
// holds the values itself.
// Contact receipts and the sparse give path read the same prediction as the typed candidate test.
class RowPrediction {
  constructor(table, offset) {
    this.table = table;
    this.offset = offset;
  }

  get x() { return this.table.pred[this.offset + PLANAR_TX]; }
  set x(v) { this.table.pred[this.offset + PLANAR_TX] = v; }
  get z() { return this.table.pred[this.offset + PLANAR_TZ]; }
  set z(v) { this.table.pred[this.offset + PLANAR_TZ] = v; }
  get vx() { return this.table.pred[this.offset + PLANAR_VX]; }
  set vx(v) { this.table.pred[this.offset + PLANAR_VX] = v; }
  get vz() { return this.table.pred[this.offset + PLANAR_VZ]; }
  set vz(v) { this.table.pred[this.offset + PLANAR_VZ] = v; }
  get yaw() { return this.table.pred[this.offset + PLANAR_QY]; }
  set yaw(v) { this.table.pred[this.offset + PLANAR_QY] = v; }
  get wy() { return this.table.pred[this.offset + PLANAR_WY]; }
  set wy(v) { this.table.pred[this.offset + PLANAR_WY] = v; }
}

export class RowKinematics {
  constructor(table, rec) {
    this.table = table;
    this.rec = rec;
    this._known = false;
    this._x = 0; this._z = 0; this._vx = 0; this._vz = 0; this._yaw = 0; this._wy = 0;
  }

  _row() {
    const rec = this.rec;
    const row = rec._row;
    return this.table.owns(row, rec) ? row : -1;
  }

  // The row is being released: keep its kinematics here until the record is adopted again.
  _keep(table, row) {
    this._known = table.kinKnown(row);
    if (!this._known) return;
    this._x = table.kinX[row]; this._z = table.kinZ[row];
    this._vx = table.kinVx[row]; this._vz = table.kinVz[row];
    this._yaw = table.kinYaw[row]; this._wy = table.kinWy[row];
  }

  _get(column, own) {
    const row = this._row();
    if (row >= 0) return this.table.kinKnown(row) ? this.table[column][row] : undefined;
    return this._known ? this[own] : undefined;
  }

  _set(column, own, value) {
    const row = this._row();
    if (row >= 0) {
      if (this.table.kinKnown(row)) this.table[column][row] = value;
    } else if (this._known) {
      this[own] = value;
    }
  }

  get x() { return this._get('kinX', '_x'); }
  set x(v) { this._set('kinX', '_x', v); }
  get z() { return this._get('kinZ', '_z'); }
  set z(v) { this._set('kinZ', '_z', v); }
  get vx() { return this._get('kinVx', '_vx'); }
  set vx(v) { this._set('kinVx', '_vx', v); }
  get vz() { return this._get('kinVz', '_vz'); }
  set vz(v) { this._set('kinVz', '_vz', v); }
  get yaw() { return this._get('kinYaw', '_yaw'); }
  set yaw(v) { this._set('kinYaw', '_yaw', v); }
  get wy() { return this._get('kinWy', '_wy'); }
  set wy(v) { this._set('kinWy', '_wy', v); }

  toJSON() { return { x: this.x, z: this.z, vx: this.vx, vz: this.vz, yaw: this.yaw, wy: this.wy }; }
}
