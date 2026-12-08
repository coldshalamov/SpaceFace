// SparkPoolAdapter — the powers kit's spark field riding the one GPU particle pool (F4-VFX).
//
// sparkField.js is deleted: its write-once record now lives in the pool's spark family, same
// vertex terms (exponential drag, polar drain/swirl), same five shape profiles, same premultiplied
// additive/matter blend. This adapter keeps the lane-facing interface — emit/update/setPlayer/
// reproject/liveEstimate/clear — so powerFx and its siblings move over unchanged in shape.
//
// Ownership rules of the shared pool apply: the vfx owner advances the effects clock and uploads
// written slots once per frame, so update() here only carries the lane's own budget and flash
// state into the family material. reproject() is a no-op by design — the pool rebases centrally
// on the same world-shift event, and shifting twice would double-apply.
import { getSharedGpuParticlePool, SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from '../gpuParticlePool.js';
import { VFX_BUDGET } from '../vfxBudget.js';

export { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER };

export const SPARK_CAPACITY = 4096;

/** A reusable emit record. Fill it and pass it to `emit`; nothing is allocated per particle. */
export function sparkSpec() {
  return {
    x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, birth: 0, life: 0.5,
    size0: 1, size1: 1, drag: 0, stretch: 0,
    r0: 1, g0: 1, b0: 1, r1: 1, g1: 1, b1: 1, shape: 0, blend: 0,
    cx: 0, cz: 0, accel: 0, swirl: 0,
  };
}

export class SparkField {
  constructor(scene, { capacity = SPARK_CAPACITY, name = 'SF_Kit_SparkField' } = {}) {
    this.capacity = capacity;
    this.name = name;
    this.scene = scene || null;
    this.time = 0;
    this.emitted = 0;
    this.budgetDropped = 0;
    this._budgetActive = false;
    this._framePuffs = 0;
    this._frameGlows = 0;
    this._pool = null;
    this._material = null;
  }

  _resolve() {
    if (this._pool && this._pool.hasSparkFamily && this._pool.hasSparkFamily()) return this._pool;
    const pool = getSharedGpuParticlePool();
    if (pool && pool.hasSparkFamily && pool.hasSparkFamily()) {
      this._pool = pool;
      this._material = pool.families.spark.material;
      return pool;
    }
    return null;
  }

  // Interface passthroughs the lanes and their tests read (sparkField exposed them as fields).
  /**
   * The legacy record layout as a read-only projection of the pool's interleaved buffer, for
   * lanes and tests that inspect emissions. sparkField arrays: 0 origin+birth, 1 velocity+life,
   * 2 size/drag/stretch, 3 colour0+shape, 4 colour1+blend, 5 field terms. The pool keeps the same
   * vec4 roles at its own lanes (field terms in vec2, sizes in vec3) — the projection reorders.
   */
  get arrays() {
    const pool = this._resolve();
    if (!pool || !pool.families.spark) return undefined;
    const family = pool.families.spark;
    const src = family.data;
    const out = [];
    // projection target index -> pool vec4 index
    const vecOf = [0, 1, 3, 4, 5, 2];
    for (let k = 0; k < 6; k++) {
      const arr = new Float32Array(family.capacity * 4);
      const srcVec = vecOf[k];
      for (let i = 0; i < family.capacity; i++) {
        const base = i * 28 + srcVec * 4;
        arr[i * 4] = src[base];
        arr[i * 4 + 1] = src[base + 1];
        arr[i * 4 + 2] = src[base + 2];
        arr[i * 4 + 3] = src[base + 3];
      }
      out.push(arr);
    }
    return out;
  }

  get highWater() {
    const pool = this._resolve();
    return pool && pool.families.spark ? pool.families.spark.highWater : 0;
  }

  get endTimes() {
    const pool = this._resolve();
    return pool && pool.families.spark ? pool.families.spark.death : undefined;
  }

  get material() {
    this._resolve();
    return this._material || undefined;
  }

  get mesh() {
    const pool = this._resolve();
    return pool && pool.families.spark ? pool.families.spark.mesh : undefined;
  }

  get geometry() {
    const pool = this._resolve();
    return pool && pool.families.spark ? pool.families.spark.geometry : undefined;
  }

  /** Integrated-GPU / low-preset particle/overdraw budget (fixed per preset). */
  setBudgetActive(active) {
    this._budgetActive = !!active;
  }

  /** Write one particle. Returns the slot index, or -1 if dropped by the frame overdraw budget. */
  emit(p) {
    const pool = this._resolve();
    if (!pool) return -1;
    let size0 = p.size0;
    let size1 = p.size1;
    if (this._budgetActive) {
      if (p.shape === SPARK_SHAPE.PUFF) {
        if (this._framePuffs >= VFX_BUDGET.sparkMaxPuffsPerFrame) {
          this.budgetDropped++;
          return -1;
        }
        this._framePuffs++;
        if (size0 > VFX_BUDGET.sparkMaxPuffScale) size0 = VFX_BUDGET.sparkMaxPuffScale;
        if (size1 > VFX_BUDGET.sparkMaxPuffScale) size1 = VFX_BUDGET.sparkMaxPuffScale;
      } else if (p.shape === SPARK_SHAPE.GLOW) {
        if (this._frameGlows >= VFX_BUDGET.sparkMaxGlowsPerFrame) {
          this.budgetDropped++;
          return -1;
        }
        this._frameGlows++;
        if (size0 > VFX_BUDGET.sparkMaxGlowScale) size0 = VFX_BUDGET.sparkMaxGlowScale;
        if (size1 > VFX_BUDGET.sparkMaxGlowScale) size1 = VFX_BUDGET.sparkMaxGlowScale;
      }
    }
    // Births arrive in the lane's own clock; the delay relative to this frame is what the pool
    // needs — its clock and the lane's advance by the same frame dt.
    const birthDelay = Math.max(0, (p.birth || 0) - this.time);
    const slot = pool.spawnSpark(p.x, p.y, p.z, p.vx, p.vy, p.vz, birthDelay, p.life,
      size0, size1, p.drag, p.stretch, p.r0, p.g0, p.b0, p.shape, p.r1, p.g1, p.b1, p.blend,
      p.cx, p.cz, p.accel, p.swirl);
    if (slot >= 0) this.emitted++;
    return slot;
  }

  /** Carry the lane's per-frame state into the family; the pool clock and uploads are the owner's. */
  update(time, { reducedFlash = false, budgetActive = null } = {}) {
    const dt = Math.max(0, time - this.time);
    this.time = time;
    const poolEarly = this._resolve();
    if (poolEarly && dt > 0 && poolEarly.clock === this._lastPoolClock) {
      // In the game the vfx owner advances the shared pool before the lanes update, so this never
      // fires there; in a harness without the owner the lane carries the clock itself.
      poolEarly.advance(dt);
    }
    if (poolEarly) this._lastPoolClock = poolEarly.clock;
    this._framePuffs = 0;
    this._frameGlows = 0;
    if (typeof budgetActive === 'boolean') this._budgetActive = budgetActive;
    const pool = this._resolve();
    if (!pool) return false;
    if (this._material) this._material.uniforms.uFlash.value = reducedFlash ? 0.55 : 1;
    return pool.liveCount('spark') > 0;
  }

  /** Track the player hull in scene-local XZ so close blasts keep the ship silhouette clear. */
  setPlayer(x, z, radius) {
    if (!this._resolve() || !this._material) return;
    const u = this._material.uniforms.uPlayer.value;
    if (Number.isFinite(x) && Number.isFinite(z) && radius > 0) u.set(x, 0, z, radius);
    else u.set(0, 0, 0, 0);
  }

  /** The shared pool rebases centrally on the same world shift — forwarding would double-apply. */
  reproject() {}

  liveEstimate() {
    const pool = this._resolve();
    return pool ? pool.liveCount('spark') : 0;
  }

  clear() {
    const pool = this._resolve();
    if (pool) {
      pool.clearFamily('spark');
      // Legacy clear hid the mesh in the same call; the commit publishes the trimmed count now.
      pool.commitFamily('spark');
    }
    this._framePuffs = 0;
    this._frameGlows = 0;
  }

  dispose() {
    // The family belongs to the shared pool; the adapter drops only its own reference.
    this._pool = null;
    this._material = null;
  }
}
