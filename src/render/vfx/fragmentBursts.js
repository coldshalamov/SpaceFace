// Solid wreckage uses the same clock, record format and commit as the luminous trails.
// Only emission runs on the CPU. The deck shares one limit across all material shapes.
import * as THREE from 'three';
import { POOL_CAPS, registerPool, unregisterPool } from '../../core/poolCaps.js';
import { hash32 } from '../../core/rng.js';
import { impactOutwardNormal, impactTangentFraction } from '../combat/impactEventRecord.js';
import {
  FRAGMENT_FAMILY_LIST, buildFragmentGeometry, createFragmentAtlas, createFragmentMaterial,
  remapUvIntoBand, resolveFragmentFamily,
} from './fragmentFamilies.js';
import { VFX_BUDGET } from './vfxBudget.js';

const CAP = POOL_CAPS.debris.cap;
const TAU = Math.PI * 2;
const clamp01 = x => Math.max(0, Math.min(1, x || 0));
const range = (seed, shift) => ((seed >>> shift) & 255) / 255;
const preset = (family, life, lifeVar, speed, speedVar, size, sizeVar, r, g, b) =>
  ({ family, life, lifeVar, speed, speedVar, size, sizeVar, r, g, b });
const METAL = preset('metal', 0.55, 0.55, 10, 22, 1.6, 2.8, 1.25, 1.05, 0.85);
const STONE = preset('stone', 1.1, 1.2, 9, 15, 1.2, 2.6, 1.05, 1, 0.92);
const MINING = preset('stone', 0.4, 0.45, 8, 16, 0.5, 1.1, 1.06, 1, 0.94);
const ICE = preset('ice', 1, 1.1, 10, 16, 1.1, 2.2, 1, 1.04, 1.1);
const CRYSTAL = preset('crystal', 0.5, 0, 47, 21, 4, 2, 1, 1.08, 1.25);
const CARGO = preset('cargo', 0.65, 0.75, 8, 18, 1.3, 2.1, 1.05, 1, 0.96);
const CASING = preset('casing', 0.9, 0.6, 4, 5, 0.8, 0.35, 1.35, 1.1, 0.55);
const CONTACT = { metal: METAL, stone: STONE, cargo: CARGO, ice: ICE };

// The whole batch remains opaque. Local heat multiplies the lit paint and the
// last fifth contracts each piece to zero without depth-ordering artefacts.
function bindSolidShader(shader) {
  Object.assign(shader.uniforms, this.uniforms);
  shader.vertexShader = this.gpVertex + shader.vertexShader
    .replace('#include <beginnormal_vertex>', `
      #include <beginnormal_vertex>
      float age = max(0.0, uGpTime - aGp0.w);
      float t = min(1.0, age / max(0.0001, aGp1.w));
      float yaw = aGp3.z + age * aGp3.w;
      float roll = aGp6.x * 6.2831853 + age * aGp6.y;
      float cy = cos(yaw), sy = sin(yaw), cr = cos(roll), sr = sin(roll);
      mat3 tumble = mat3(cy, 0., -sy, sy*sr, cr, cy*sr, sy*cr, -sr, cy*cr);
      // Solid batches reserve the unused end-size channel for fracture shape.
      // Apply the inverse transpose to the normal before rotating the block.
      vec3 axes = mix(vec3(1.0), vec3(0.77+0.7*aGp6.x, 0.97-0.42*aGp6.x,
        1.12-0.54*aGp6.x), aGp3.y);
      objectNormal /= axes;
      objectNormal = tumble * objectNormal;
      tumble[0] *= axes.x;
      tumble[1] *= axes.y;
      tumble[2] *= axes.z;
      vGpPaint = mix(aGp4.rgb, aGp5.rgb, smoothstep(0., .72, t));
    `)
    .replace('#include <begin_vertex>', `
      vec3 center = gpPosition(age);
      float scale = gpStepped(age)
        ? aGp3.x * (1.0 - smoothstep(.8, 1., t)) * gpRetireFade() * gpDistanceFade(center)
        : 0.0;
      vec3 transformed = center + (tumble * position) * scale;
    `);
  shader.fragmentShader = 'varying vec3 vGpPaint;\n' + shader.fragmentShader
    .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vGpPaint;');
}

function solidKey() { return 'sf-fragment-flight-v1'; }

export class FragmentBursts {
  constructor(pool, addFamily, vertex) {
    this.pool = pool;
    this.atlas = createFragmentAtlas();
    this.serial = 0;
    this.budget = false;
    this.reduced = false;
    this.normal = new THREE.Vector3();
    this.order = new Uint32Array(CAP);
    this.length = this.cursor = 0;
    this.sweptAt = 0;
    const source = vertex + '\nvarying vec3 vGpPaint;\n';
    this.families = [...FRAGMENT_FAMILY_LIST, 'casing'].map((id, i) => {
      const casing = id === 'casing';
      const geometry = casing
        ? new THREE.CylinderGeometry(0.07, 0.07, 0.28, 6).rotateZ(Math.PI / 2)
        : buildFragmentGeometry(id);
      if (casing) remapUvIntoBand(geometry, 'metal', 'bare');
      const material = createFragmentMaterial(casing ? 'metal' : id, this.atlas, casing ? { color: 0xc9a227 } : null);
      material.uniforms = {};
      material.gpVertex = source;
      material.onBeforeCompile = bindSolidShader;
      material.customProgramCacheKey = solidKey;
      const family = addFamily(id, CAP, { geometry, material, renderOrder: 0 });
      family.solidIndex = i;
      return family;
    });
    if (pool.scene) registerPool('debris', this, pool.scene);
  }

  // Birth order is compacted at most once per moving step, only under new demand.
  // Reclaim before allocation so a recycled slot cannot survive in the old order.
  count() {
    if (this.sweptAt === this.pool.clock) return this.length;
    this.sweptAt = this.pool.clock;
    let n = 0, retiring = 0;
    for (let i = 0; i < this.length; i++) {
      const entry = this.order[i];
      if (this.families[entry >>> 16].death[entry & 65535] <= this.sweptAt) continue;
      if (i < this.cursor) retiring++;
      this.order[n++] = entry;
    }
    this.cursor = retiring;
    return this.length = n;
  }

  evictOldest() {
    if (this.count() <= this.cursor) return false;
    const entry = this.order[this.cursor++];
    return this.pool._fade(this.families[entry >>> 16], entry & 65535);
  }

  reset() {
    this.sweptAt = -1;
    this.count();
    if (!this.length) this.serial = 0;
  }

  dispose() {
    if (this.pool.scene) unregisterPool('debris', this, this.pool.scene);
    this.atlas.dispose();
  }

  _burst(type, x, y, z, nx, ny, nz, count, radial = false, seed = 0, source = null) {
    const n = Math.min(CAP, Math.max(0, Math.round(count || 0)));
    const scale = this.reduced ? 0.55 : 1;
    const family = this.pool.families[type.family];
    const base = hash32(seed, ++this.serial);
    const phase = radial ? range(base, 0) * TAU : Math.atan2(nz, nx);
    const vx = source?.targetVelocityX || 0, vz = source?.targetVelocityZ || 0;
    const radius = Math.min(36, Math.max(0, source?.radius || 0));
    const split = radius > 0 && (type === STONE || type === ICE);
    const incline = radial ? 0 : Math.atan2(ny, Math.hypot(nx, nz));
    let emitted = 0;
    for (let i = 0; i < n; i++) {
      const key = hash32(base, i);
      // Opening the two sides of the same fault gives the fragments a common
      // history. Faster small ejecta carry the direction of the impact.
      const slab = split && i < 4;
      const angle = slab
        ? phase + (i % 2 ? Math.PI : 0) + (i < 2 ? -0.45 : 0.56) + (range(key, 0) - 0.5) * 0.46
        : phase + (radial ? i * TAU / n : (range(key, 0) - 0.5) * 1.55);
      const tilt = incline + (range(key, 8) - 0.4) * 0.72;
      const speed = (type.speed + range(key, 16) * type.speedVar) * scale
        * (slab ? 0.75 + radius * 0.025 : split ? 2.25 : 1);
      const planar = Math.cos(tilt) * speed;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const size = slab ? radius * (1.04 - 0.185 * i + range(key, 24) * 0.20)
        : (type.size + range(key, 24) * type.sizeVar) * (split ? Math.min(1.7,0.65 + radius*0.038) : 1);
      const spin = hash32(i, key);
      const life = type.life + range(spin, 0) * type.lifeVar;
      const spawn = slab ? radius * 0.36 : type === CRYSTAL ? 6 : radius * range(spin, 16) * 0.28;
      const tumble = slab ? 0.25 : 1;
      if (this.pool.spawnFragment(family, type, x + dx * spawn, y, z + dz * spawn,
        vx + dx * planar, Math.sin(tilt) * speed, vz + dz * planar, size, life, angle,
        (range(spin, 8) - 0.5) * 17 * scale * tumble, range(spin, 16), (range(spin, 24) - 0.5) * 23 * scale * tumble) >= 0) emitted++;
    }
    return emitted;
  }

  _count(n) {
    const amount = Math.max(0, Math.round(n));
    return (this.budget || this.reduced) && amount > 1
      ? Math.max(1, Math.round(amount * VFX_BUDGET.fragmentBurstScale)) : amount;
  }

  // Loading needs a non-empty draw for each lit geometry and material layout.
  stageSamples() {
    for (const type of [METAL, STONE, ICE, CRYSTAL, CARGO, CASING]) {
      this._burst(type, 0, 1, -12, 1, 0, 0, 1);
    }
  }

  spawnMiningEjecta(x, y, z, nx, ny, nz, count = 8, hint) {
    return this._burst(resolveFragmentFamily(hint) === 'ice' ? ICE : MINING,
      x, y, z, nx, ny, nz, this._count(count));
  }

  spawnCollisionSpall(x, y, z, nx, ny, nz, count = 12, hint) {
    return this._burst(resolveFragmentFamily(hint) === 'ice' ? ICE : STONE,
      x, y, z, nx, ny, nz, this._count(count));
  }

  spawnFracture(x, y, z, entry) {
    const type = entry.materialId === 'ice' ? ICE : STONE;
    const count = Math.max(6, this._count(Math.min(24, Math.max(8, entry.radius))));
    return this._burst(type, x, y, z, entry.dirX, 0.12, entry.dirZ, count, false, entry.serial, entry);
  }

  spawnCrystalShards(x, y, z, count) {
    return this._burst(CRYSTAL, x, y, z, 0, 0, 0, count, true);
  }

  spawnExplosion(x, y, z, count = 28, options) {
    const requested = Math.min(CAP, Math.max(0, Math.round(Number(count) || 0)));
    if (!requested) return 0;
    const cargo = clamp01(options?.cargoShare);
    const plates = Math.max(3, Math.round(requested * 0.45 * (1 - cargo * 0.5)));
    let emitted = this._burst(METAL, x, y, z, 0, 0, 0, this._count(plates), true, options?.seed, options?.source);
    if (cargo) emitted += this._burst(CARGO, x, y, z, 0, 0, 0, this._count(requested * 0.3 * cargo), true, options?.seed, options?.source);
    // The kill lifecycle owns its single mass-scaled ember release.
    return emitted;
  }

  emitFromImpact(rec) {
    const type = rec && CONTACT[resolveFragmentFamily(rec.materialId)];
    const severity = clamp01(rec?.severity);
    if (!type || !severity) return 0;
    const count = this._count((1 + severity * 7) * (1 - clamp01(impactTangentFraction(rec)) * 0.45));
    const x = Number(rec.x) || 0, y = Number(rec.y) || 0, z = Number(rec.z) || 0;
    const normal = impactOutwardNormal(rec, this.normal);
    if (normal) return this._burst(type, x, y, z, normal.x, normal.y, normal.z, count);
    // An unsigned solver axis is a pair of directions, never an outward normal.
    const nx = Number(rec.nx) || 0, ny = Number(rec.ny) || 0, nz = Number(rec.nz) || 0;
    const half = Math.max(1, Math.round(count * 0.5));
    return this._burst(type, x, y, z, nx, ny, nz, half)
      + this._burst(type, x, y, z, -nx, -ny, -nz, half);
  }

  spawnShieldImpact(x, y, z, nx, ny, nz) {
    this._spray(x, y, z, nx, ny, nz, 10, true);
  }

  spawnMuzzle(x, y, z, nx, ny, nz, variant, casing) {
    this._spray(x, y, z, nx, ny, nz, variant === 3 ? 16 : variant === 2 ? 12 : 8, false);
    if (casing || variant === 2) this._burst(CASING, x, y, z, nz, 0.4, -nx, 1);
  }

  _spray(x, y, z, nx, ny, nz, count, shield) {
    const base = Math.atan2(nz, nx), incline = Math.atan2(ny, Math.hypot(nx, nz));
    const n = this._count(count);
    const serial = ++this.serial;
    for (let i = 0; i < n; i++) {
      const key = hash32(serial, i);
      const angle = base + (range(key, 0) - 0.5) * (shield ? 1.9 : 0.66);
      const speed = (shield ? 9 + range(key, 8) * 13 : 26 + range(key, 8) * 29) * (this.reduced ? 0.55 : 1);
      const life = shield ? 0.2 + range(key, 16) * 0.25 : 0.07 + range(key, 16) * 0.09;
      const size = 0.5 + range(key, 24) * 0.8;
      const tilt = incline + (range(key, 16) - 0.5) * 0.65;
      this.pool.spawnShard(x, y, z, Math.cos(angle) * speed * Math.cos(tilt),
        Math.sin(tilt) * speed, Math.sin(angle) * speed * Math.cos(tilt), life, size, size * 0.17,
        0.85, 1, 1.1, 0.25, 0.64, 1, 1.4, angle, shield ? 1.45 : 2.3, range(key, 8), shield ? 0.55 : 0.2);
    }
  }
}
