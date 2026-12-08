// LeanFlowAdapter (F4-VFX): the ForceParticleFlow emit() interface on the GPU particle pool's
// mote family. The transport system's intricate per-particle CPU behavior graph (contact
// snapshots, curl noise, aura) is replaced by the pool's write-once closed form: burst-centred
// polar field terms (radial accel + swirl) with the authored per-kind colour and direction of
// the material flow recipes. Everything is hash-seeded deterministic; nothing integrates on
// the CPU per frame.
//
// Interface surface the lanes use: emit(event), update(dt, options), publish(), clear(),
// reproject(dx, dz), .live, .stats.emitted/.dropped, dispose(). update/publish are no-ops —
// the pool ages on the GPU and uploads on its own owner cadence. clear() cannot mass-retire
// shared pool records per-adapter; motes age out within their authored life (<= ~3s), which a
// lane reset already tolerates for its swept surfaces.

import { MATERIAL_FLOW_RECIPES } from './livingVfxCatalog.js';
import { getSharedGpuParticlePool } from './gpuParticlePool.js';

const RECIPE_BY_ID = new Map(MATERIAL_FLOW_RECIPES.map((r) => [r.id, r]));

// Direction grammar per kind, from the recipe verbs: sinks/intakes/converge draw inward about
// the centre, ejects/jets/pressure push outward, conduits/ballistics ride the cone direction.
const INWARD_KINDS = new Set(['well', 'skim', 'repair', 'transfer', 'pickup', 'seed']);
const OUTWARD_KINDS = new Set(['heat', 'repulsor', 'cone', 'propulsion', 'goo']);

export class LeanFlowAdapter {
  constructor(poolOrGetter) {
    // A pool, or a lazy getter resolving one: the pool is built on first use inside vfx and
    // the lanes are constructed before that, so the wiring passes the accessor, never the value.
    this._poolOrGetter = poolOrGetter || (() => getSharedGpuParticlePool());
    this.stats = { emitted: 0, dropped: 0 };
    this.disposed = false;
    this.batch = { update() {}, geometry: { instanceCount: 0 } };
    this.system = { particleNum: 0, particles: [] };
  }

  get pool() {
    const v = typeof this._poolOrGetter === 'function' ? this._poolOrGetter() : this._poolOrGetter;
    return v || null;
  }

  get live() {
    if (this.disposed) return 0;
    return this.pool && this.pool.hasMoteFamily && this.pool.hasMoteFamily()
      ? this.pool.liveCount('mote') : 0;
  }

  emit(event) {
    if (this.disposed || !this.pool || !event) return 0;
    if (!this.pool.hasMoteFamily || !this.pool.hasMoteFamily()) return 0;
    const kind = typeof event.kind === 'number'
      ? (MATERIAL_FLOW_RECIPES[event.kind] && MATERIAL_FLOW_RECIPES[event.kind].id) : event.kind;
    const recipe = RECIPE_BY_ID.get(kind);
    if (!recipe) return 0;
    const count = Math.max(0, Math.floor(Number(event.count) || 0));
    if (!count) return 0;
    const x = Number(event.x) || 0;
    const y = Number.isFinite(event.y) ? event.y : 0.5;
    const z = Number(event.z) || 0;
    const dx = Number(event.dx) || 1;
    const dz = Number(event.dz) || 0;
    const radius = Math.max(0.2, Number(event.radius) || 10);
    const life = Math.max(0.08, Number(event.life) || 0.8);
    const strength = Math.max(0, Number(event.strength) || 1);
    const seed = Number.isFinite(event.seed) ? event.seed : 0;
    const halfAngle = Number.isFinite(event.halfAngle) ? event.halfAngle : 0.56;
    const tint = recipe.rgb || [1, 1, 1];
    const hot = [tint[0] * 1.5 * strength + 0.2, tint[1] * 1.5 * strength + 0.2, tint[2] * 1.5 * strength + 0.2];
    const cold = [tint[0] * 0.22, tint[1] * 0.22, tint[2] * 0.22];
    let radialAccel = 0;
    let swirl = 0;
    let speedMin;
    let speedMax;
    if (INWARD_KINDS.has(kind)) {
      // Drain inward: motes spawn about the rim and fall toward the centre, swirling faster as
      // they fall — the held-body well read.
      radialAccel = radius * 2.2;
      swirl = 2.4;
      speedMin = radius * 0.05;
      speedMax = radius * 0.2;
    } else if (OUTWARD_KINDS.has(kind)) {
      radialAccel = -radius * 0.9;
      swirl = kind === 'heat' ? 1.6 : 0.4;
      speedMin = radius * 0.3;
      speedMax = radius * 0.85;
    } else {
      speedMin = radius * 0.2;
      speedMax = radius * 0.6;
      swirl = 0.8;
    }
    const written = this.pool.spawnMoteBurst(x, y, z, dx, 0, dz, {
      count,
      coneAngle: Math.min(Math.PI, halfAngle * 2),
      speedMin, speedMax,
      lifeMin: life * 0.7, lifeMax: life,
      size0: 0.45, size1: 1.35, sizeSpread: 0.5,
      hot, cold, op0: Math.min(1, strength), op1: 0,
      radialAccel, swirl, drag: 0.6, seed,
    });
    this.stats.emitted += written;
    this.stats.dropped += count - written;
    return written;
  }

  update() {}
  publish() {}
  reproject() {}
  clear() {
    // Rewind/reset/reduced-motion: every live mote retires now. The lanes' clears are global
    // events (a rewind or reset wipes the field's matter either way), so retiring the shared
    // family whole is the semantic, not a leak across lanes.
    const pool = this.pool;
    if (pool && pool.clearFamily) pool.clearFamily('mote');
  }
  dispose() { this.disposed = true; }
}

export function createLeanFlowAdapter(pool) {
  return new LeanFlowAdapter(pool);
}
