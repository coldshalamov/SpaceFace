// Integrated-GPU effects & overdraw budget (DEMO-FRAME-1).
//
// Large translucent volumes (raymarched gas boxes, stacked flipbook clouds, unbounded GPU spark
// rings, long 24-segment weapon wakes, and dense 3D mesh particle bursts) saturate fill rate and
// dynamic vertex uploads on integrated GPUs during crowded Swarm waves. This policy activates
// automatically on integrated/software GPUs and low-quality presets. It is a fixed per-preset cap
// chosen by GPU tier / quality preset, never a reaction to measured frame time.

import { Vector4 } from 'three';

export const VFX_BUDGET = Object.freeze({
  // Volumetric gas raymarch: fewer steps (4..11 vs 6..28 = ~60% fewer 3D texture fetches/px)
  // and bounded overlapping box count per frame.
  gasMinSteps: 4,
  gasMaxSteps: 11,
  gasDefaultMinSteps: 6,
  gasDefaultMaxSteps: 28,
  gasMaxDrawn: 10,

  // The kit spark ring (gpuParticlePool.createKitSparks): cap effective active ring + submitted instance count (768 vs 4096) and cap
  // per-frame translucent PUFF/GLOW overdraw scale & burst count.
  sparkMaxInstances: 768,
  sparkMaxPuffScale: 24,
  sparkMaxGlowScale: 30,
  sparkMaxPuffsPerFrame: 18,
  sparkMaxGlowsPerFrame: 20,

  // WeaponRibbonPool: cap simultaneous drawn wakes & visible arc length so CPU triangulation and
  // 5-attribute bufferSubData uploads drop ~50-65% during multi-ship crossfire.
  ribbonMaxDrawn: 28,
  ribbonVisibleArcWu: 24,

  // Instanced translucent sprite/flipbook buckets: per-bucket caps + per-frame overdraw area budget
  // (measured in normalized screen-fraction area units) so clouds never stack 10x deep over ROPs.
  spriteBucketCaps: Object.freeze({
    flipSmoke: 14,
    smoke: 14,
    flipFire: 18,
    combustion: 18,
    flipRing: 24,
    ring: 24,
    ringLo: 28,
    flipSpark: 28,
    glow: 28,
    glowLo: 36,
  }),
  spriteMaxSmokeScale: 26,
  spriteMaxOverdrawArea: 2.2,

  // Projected cover (CoverLedger below), in view areas. The preset's poolCoverBudget is both the
  // whole-view limit and the layer depth allowed in any one grid cell. The floor is the old
  // "first four broad layers always draw" rule, so a lone explosion keeps its picture on every tier.
  coverLocalFloorLayers: 4,
  // Budget multiple each cover lane may reach: distant, residual, material, force, danger.
  coverLaneSlack: Object.freeze([0.85, 1, 1.4, Infinity, Infinity]),

  // A shared cap still applies across every material and weapon.
  fragmentBurstScale: 0.55,
});

// Contact-spark priority (fh2-feel-verbs-godmode-readability). When the retained
// contact pool in combatContactVfx.js is full, seats are won by player consequence
// if the seat is dropped: a collision consequence (stagger/tumble/damage, the
// thrown-body read) first, then subsystem loss, subsystem restore, an ordinary
// contact graze, and last the bolt bank/mirror bounce legs. Low seats at or below
// CONTACT_VFX_MERGE_MAX_PRIORITY merge per screen cell instead of taking a slot.
export const CONTACT_VFX_PRIORITY = Object.freeze({
  'haul:burst': 5,
  'haul:launched': 4,
  consequence: 4,
  'subsystem.disabled': 3,
  'subsystem.restored': 2,
  contact: 1,
  bank: 0,
  mirror: 0,
});
export const CONTACT_VFX_MERGE_MAX_PRIORITY = 1;
export const SPARK_MERGE_CELL_PIXELS = 20;

export function contactVfxPriority(kind) {
  const priority = CONTACT_VFX_PRIORITY[kind];
  return Number.isFinite(priority) ? priority : 1;
}

/** Screen-cell key for a world point: two sparks in one cell fold into one seat. */
export function sparkMergeCellKey(x, z, cellWu) {
  const cell = Number.isFinite(cellWu) && cellWu > 0 ? cellWu : 1;
  const finiteX = Number.isFinite(x) ? x : 0;
  const finiteZ = Number.isFinite(z) ? z : 0;
  return `${Math.floor(finiteX / cell)}:${Math.floor(finiteZ / cell)}`;
}

export function isLowOrIntegratedVfxTarget(state) {
  if (!state) return false;
  const gpuTier = state.render && state.render.gpu && state.render.gpu.tier;
  if (gpuTier === 'integrated' || gpuTier === 'software') return true;
  const video = state.settings && state.settings.video;
  if (!video) return false;
  return video.qualityPreset === 'low'
    || video.qualityPreset === 'integrated'
    || video.qualityPreset === 'igpu60'
    || video.particleQuality === 'low';
}

export function isVfxBudgetActive(state) {
  return isLowOrIntegratedVfxTarget(state);
}

// ---------------------------------------------------------------------------------------------
// Projected cover. One ledger per displayed view (keyed by scene) counts the translucent layers
// the GPU particle pool, the sprite buckets and the force sheets draw, in fractions of the view.
// Each emitter projects a footprint, asks admits(), then charges it once.
// ---------------------------------------------------------------------------------------------

export const COVER_COLUMNS = 8;
export const COVER_ROWS = 4;
export const COVER_CELLS = COVER_COLUMNS * COVER_ROWS;
export const COVER_EXPIRY_BUCKETS = 64;
export const COVER_EXPIRY_BUCKET_S = 0.1;
const RECT = 5; // x0 y0 x1 y1 density
const EPSILON = 1e-9;
const VIEW_SCALE_DRIFT = 0.06;
const VIEW_AXIS_DOT = Math.cos(1 / COVER_COLUMNS); // roughly half a cell at the edge

/** Cover that is redrawn every frame. Restarting it is one epoch step, never a sweep. */
class FrameCover {
  constructor() {
    this.cells = new Float64Array(COVER_CELLS);
    this.stamps = new Int32Array(COVER_CELLS);
    this.epoch = 1;
    this.total = 0;
  }

  begin() { this.epoch++; this.total = 0; }

  at(cell) { return this.stamps[cell] === this.epoch ? this.cells[cell] : 0; }

  add(cell, amount) {
    if (this.stamps[cell] !== this.epoch) { this.stamps[cell] = this.epoch; this.cells[cell] = 0; }
    this.cells[cell] += amount;
  }
}

export class CoverLedger {
  constructor() {
    this.budget = 0;
    this.scale = 0; // view areas per world-unit^2 at the player, for births before the first draw
    this.placed = false; // a drawn camera is known, so footprints have a screen position
    this.viewSerial = 0; // moves when held reservations need projecting again
    this.camera = null;
    this.raster = new Vector4();
    this.m = new Float64Array(16); // world to clip, column-major
    this.n0 = this.n1 = this.n3 = 0; // clip row lengths: x, y, w
    this.focus = new Float64Array(5); // x y z, then x and y scale when reservations were placed
    this.axes = new Float64Array(6); // camera right and up at the last placement
    this.rasterHeight = 0;
    this.held = new Float64Array(COVER_CELLS);
    this.heldTotal = 0;
    this.heldCount = 0;
    this.sprites = new FrameCover();
    this.sheets = new FrameCover();
    // The footprint written by the last project().
    this.rect = new Float64Array(RECT);
    this.amount = 0;
  }

  get active() { return this.budget > 0 && this.scale > 0; }

  get enforcing() { return this.active && this.placed; }

  setBudget(budget) { this.budget = Number.isFinite(budget) && budget > 0 ? budget : 0; }

  /** Draw hook: remember which camera and raster the picture really used. */
  observe(renderer, camera) {
    if (!camera?.projectionMatrix || !camera.matrixWorldInverse || !camera.matrixWorld) return;
    this.camera = camera;
    renderer?.getCurrentViewport?.(this.raster);
  }

  /** The drawing owner is gone (teardown, context rebuild): wait for the next real draw. */
  forgetView() {
    this.camera = null;
    this.placed = false;
    this.scale = 0;
    this.raster.set(0, 0, 0, 0);
  }

  /** Once per displayed frame: take the view that the next births are measured against. */
  beginFrame(pixelsPerWorldUnit, scenePixels) {
    const ppwu = Number(pixelsPerWorldUnit), pixels = Number(scenePixels);
    const scale = ppwu > 0 && pixels > 0 ? (ppwu * ppwu) / pixels : 0;
    const wasPlaced = this.placed;
    const scaleMoved = Math.abs(scale - this.scale) > this.scale * VIEW_SCALE_DRIFT;
    this.placed = scale > 0 && this._readCamera();
    if (this.placed) {
      if (!wasPlaced || this._viewMoved()) { this._seatView(ppwu, pixels); this.viewSerial++; }
    } else if (wasPlaced || scaleMoved) this.viewSerial++;
    if (this.placed || wasPlaced || scaleMoved) this.scale = scale;
  }

  _readCamera() {
    if (!this.camera) return false;
    const p = this.camera.projectionMatrix.elements, v = this.camera.matrixWorldInverse.elements, m = this.m;
    for (let c = 0; c < 4; c++) {
      const a = v[c * 4], b = v[c * 4 + 1], d = v[c * 4 + 2], e = v[c * 4 + 3];
      for (let r = 0; r < 4; r++) m[c * 4 + r] = p[r] * a + p[4 + r] * b + p[8 + r] * d + p[12 + r] * e;
    }
    this.n0 = Math.hypot(m[0], m[4], m[8]);
    this.n1 = Math.hypot(m[1], m[5], m[9]);
    this.n3 = Math.hypot(m[3], m[7], m[11]);
    return this.n0 > 0 && this.n1 > 0
      && Number.isFinite(this.n0 + this.n1 + this.n3 + m[12] + m[13] + m[15]);
  }

  // Seat the focus at player depth. An orbit can keep that point and both scales fixed,
  // so remember the camera axes too. Pixel-width cables also depend on raster height.
  _seatView(ppwu, pixels) {
    const m = this.m, at = this.camera.matrixWorld.elements, f = this.focus;
    const height = Math.sqrt(pixels * this.n0 / this.n1);
    const depth = this.n3 > 0 ? this.n1 * height / (2 * ppwu * this.n3) : 0;
    f[0] = at[12] + m[3] * depth; f[1] = at[13] + m[7] * depth; f[2] = at[14] + m[11] * depth;
    const w = this._w(f[0], f[1], f[2]);
    f[3] = this.n0 / w; f[4] = this.n1 / w;
    const axes = this.axes;
    axes[0] = at[0]; axes[1] = at[1]; axes[2] = at[2];
    axes[3] = at[4]; axes[4] = at[5]; axes[5] = at[6];
    this.rasterHeight = this.raster.w;
  }

  _viewMoved() {
    const m = this.m, f = this.focus, w = this._w(f[0], f[1], f[2]);
    if (!(w > 0)) return true;
    const x = (m[0] * f[0] + m[4] * f[1] + m[8] * f[2] + m[12]) / w;
    const y = (m[1] * f[0] + m[5] * f[1] + m[9] * f[2] + m[13]) / w;
    const a = this.axes, at = this.camera.matrixWorld.elements;
    // Half a cell of drift, or a visible change of scale. Written so NaN counts as moved.
    return !(Math.abs(x) <= 1 / COVER_COLUMNS && Math.abs(y) <= 1 / COVER_ROWS
      && Math.abs(this.n0 / w / f[3] - 1) <= VIEW_SCALE_DRIFT
      && Math.abs(this.n1 / w / f[4] - 1) <= VIEW_SCALE_DRIFT
      && Math.abs(this.raster.w - this.rasterHeight) <= this.rasterHeight * VIEW_SCALE_DRIFT
      && a[0] * at[0] + a[1] * at[1] + a[2] * at[2] >= VIEW_AXIS_DOT
      && a[3] * at[4] + a[4] * at[5] + a[5] * at[6] >= VIEW_AXIS_DOT);
  }

  _w(x, y, z) { const m = this.m; return m[3] * x + m[7] * y + m[11] * z + m[15]; }

  /** Origin rebase: records and camera move together, so the picture and its cells do not. */
  rebase(dx, dz) {
    const m = this.m;
    for (let r = 0; r < 4; r++) m[12 + r] -= m[r] * dx + m[8 + r] * dz;
    this.focus[0] += dx; this.focus[2] += dz;
  }

  /** World size of one raster pixel at a point, for strokes the shader widens to stay visible. */
  pixelSize(x, y, z) {
    if (!this.placed || !(this.raster.w > 0)) return 0;
    return Math.max(0, 2 * this._w(x, y, z) / (this.raster.w * this.n1));
  }

  /**
   * Project a capsule (centre, half-axis, radius) that bounds one layer painting `area`
   * world-units^2. Leaves the clipped screen rectangle and its cover in rect / amount.
   */
  project(x, y, z, ax, ay, az, radius, area) {
    const rect = this.rect;
    this.amount = 0;
    rect.fill(0);
    if (!(this.scale > 0) || !(area > 0)) return 0;
    if (!this.placed) return (this.amount = area * this.scale);
    const m = this.m, n0 = this.n0, n1 = this.n1;
    const w = this._w(x, y, z);
    const ew = Math.abs(m[3] * ax + m[7] * ay + m[11] * az) + radius * this.n3;
    if (!(w + ew > 1e-6)) return 0; // wholly behind the lens
    const near = w - ew;
    let layers;
    if (near <= 1e-3) {
      // Wraps the lens: it can paint anywhere in the view.
      rect[2] = rect[3] = 1;
      layers = area * n0 * n1 / (4 * Math.max(w, 1) ** 2);
    } else {
      const cx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
      const cy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
      const ex = (Math.abs(m[0] * ax + m[4] * ay + m[8] * az) + radius * n0 + Math.abs(cx) * ew) / near;
      const ey = (Math.abs(m[1] * ax + m[5] * ay + m[9] * az) + radius * n1 + Math.abs(cy) * ew) / near;
      rect[0] = Math.max(0, (cx - ex + 1) / 2); rect[1] = Math.max(0, (cy - ey + 1) / 2);
      rect[2] = Math.min(1, (cx + ex + 1) / 2); rect[3] = Math.min(1, (cy + ey + 1) / 2);
      if (!(rect[2] > rect[0] && rect[3] > rect[1])) { rect.fill(0); return 0; }
      layers = area * n0 * n1 / (4 * w * w * ex * ey);
    }
    rect[4] = Math.min(1, layers);
    return (this.amount = rect[4] * (rect[2] - rect[0]) * (rect[3] - rect[1]));
  }

  total() { return Math.max(0, this.heldTotal) + this.sprites.total + this.sheets.total; }

  /** Cover in one grid cell, in stacked layers. */
  cellLayers(cell) { return this._cell(cell) * COVER_CELLS; }

  _cell(cell) { return Math.max(0, this.held[cell]) + this.sprites.at(cell) + this.sheets.at(cell); }

  /** Whether the last projected footprint may be drawn. Reserved lanes always may. */
  admits(lane) {
    const slack = VFX_BUDGET.coverLaneSlack[lane];
    if (slack === Infinity || !this.active || !(this.amount > 0)) return true;
    if (this.total() + this.amount > this.budget * slack + EPSILON) return false;
    if (!this.placed) return true;
    const layers = Math.max(this.budget, VFX_BUDGET.coverLocalFloorLayers) * slack;
    return this._cells(this.rect, 0, null, 0, layers / COVER_CELLS + EPSILON);
  }

  /** Charge the last projected footprint to a frame account (sprites or sheets). */
  chargeFrame(account) {
    if (!(this.amount > 0)) return;
    account.total += this.amount;
    this._cells(this.rect, 0, account, 1, 0);
  }

  // Walk the cells under a rectangle. With an account, add to it; with only a sign, adjust the
  // held cover; with neither, report whether every cell stays within the limit.
  _cells(rects, o, account, sign, limit) {
    const x0 = rects[o], y0 = rects[o + 1], x1 = rects[o + 2], y1 = rects[o + 3], density = rects[o + 4];
    if (!(density > 0)) return true;
    const c1 = Math.min(COVER_COLUMNS, Math.ceil(x1 * COVER_COLUMNS));
    const r1 = Math.min(COVER_ROWS, Math.ceil(y1 * COVER_ROWS));
    for (let r = Math.floor(y0 * COVER_ROWS); r < r1; r++) {
      const h = Math.min(y1, (r + 1) / COVER_ROWS) - Math.max(y0, r / COVER_ROWS);
      for (let c = Math.floor(x0 * COVER_COLUMNS); c < c1; c++) {
        const amount = density * h * (Math.min(x1, (c + 1) / COVER_COLUMNS) - Math.max(x0, c / COVER_COLUMNS));
        const cell = r * COVER_COLUMNS + c;
        if (account) account.add(cell, amount);
        else if (sign) this.held[cell] += sign * amount;
        else if (this._cell(cell) + amount > limit) return false;
      }
    }
    return true;
  }
}

/**
 * Cover held for a record's whole life, by slot. Records expire through a 100 ms ring, so a frame
 * visits only what ends in it. Replacing, fading or clearing a slot releases exactly its charge.
 */
export class CoverReservations {
  constructor(ledger, capacity) {
    this.ledger = ledger;
    this.rects = new Float64Array(capacity * RECT);
    this.amounts = new Float64Array(capacity);
    this.ends = new Float64Array(capacity);
    this.used = new Uint8Array(capacity);
    this.bucket = new Int16Array(capacity).fill(-1);
    this.next = new Int32Array(capacity).fill(-1);
    this.prev = new Int32Array(capacity).fill(-1);
    this.heads = new Int32Array(COVER_EXPIRY_BUCKETS).fill(-1);
    this.swept = -1; // last absolute bucket whose records have been released
    this.count = 0;
    this.total = 0;
  }

  /** Hold the ledger's last projected footprint for a slot until `end`. */
  reserve(id, end, now) {
    this.release(id);
    this.used[id] = 1;
    this.count++;
    this.ledger.heldCount++;
    this._hold(id);
    this._link(id, end, now);
  }

  /** Replace a live slot's charge with the last projected footprint (the view moved). */
  reseat(id) { this._drop(id); this._hold(id); }

  reschedule(id, end, now) {
    if (!this.used[id]) return;
    this._unlink(id);
    this._link(id, end, now);
  }

  release(id) {
    if (!this.used[id]) return;
    this._unlink(id);
    this._drop(id);
    this.used[id] = 0;
    const ledger = this.ledger;
    if (--this.count === 0) this.total = 0;
    // Subtraction leaves float dust; an empty ledger is exactly empty.
    if (--ledger.heldCount === 0) { ledger.held.fill(0); ledger.heldTotal = 0; }
  }

  expire(now) {
    const current = Math.floor(now / COVER_EXPIRY_BUCKET_S), last = current - 1;
    let bucket = Math.max(this.swept + 1, last - COVER_EXPIRY_BUCKETS + 1);
    this.swept = last; // a rewound clock simply sweeps again from here
    for (; bucket <= last; bucket++) {
      const index = bucketIndex(bucket);
      let id = this.heads[index];
      this.heads[index] = -1;
      while (id >= 0) {
        const next = this.next[id];
        this.bucket[id] = -1;
        if (Math.floor(this.ends[id] / COVER_EXPIRY_BUCKET_S) < current) this.release(id);
        else this._link(id, this.ends[id], now); // outlives the ring
        id = next;
      }
    }
  }

  clear() {
    if (this.count === 0) return;
    for (let b = 0; b < COVER_EXPIRY_BUCKETS; b++) while (this.heads[b] >= 0) this.release(this.heads[b]);
  }

  _hold(id) {
    const ledger = this.ledger;
    this.rects.set(ledger.rect, id * RECT);
    this.amounts[id] = ledger.amount;
    this.total += ledger.amount;
    ledger.heldTotal += ledger.amount;
    ledger._cells(this.rects, id * RECT, null, 1, 0);
  }

  _drop(id) {
    const ledger = this.ledger;
    this.total -= this.amounts[id];
    ledger.heldTotal -= this.amounts[id];
    ledger._cells(this.rects, id * RECT, null, -1, 0);
  }

  _link(id, end, now) {
    const current = Math.floor(now / COVER_EXPIRY_BUCKET_S);
    const index = bucketIndex(Math.max(current,
      Math.min(current + COVER_EXPIRY_BUCKETS - 1, Math.floor(end / COVER_EXPIRY_BUCKET_S))));
    this.ends[id] = end;
    this.bucket[id] = index;
    this.prev[id] = -1;
    this.next[id] = this.heads[index];
    if (this.next[id] >= 0) this.prev[this.next[id]] = id;
    this.heads[index] = id;
  }

  _unlink(id) {
    const index = this.bucket[id];
    if (index < 0) return;
    const prev = this.prev[id], next = this.next[id];
    if (prev >= 0) this.next[prev] = next; else this.heads[index] = next;
    if (next >= 0) this.prev[next] = prev;
    this.bucket[id] = -1;
  }
}

function bucketIndex(bucket) {
  return ((bucket % COVER_EXPIRY_BUCKETS) + COVER_EXPIRY_BUCKETS) % COVER_EXPIRY_BUCKETS;
}

const ledgers = new WeakMap();

/** The one cover ledger for a scene's view. An owner without a scene keeps a private one. */
export function coverLedgerForScene(scene) {
  if (!scene) return new CoverLedger();
  let ledger = ledgers.get(scene);
  if (!ledger) ledgers.set(scene, ledger = new CoverLedger());
  return ledger;
}
