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
const HOT_EDGE = preset('metal', 0.26, 0.22, 11, 18, 0.36, 0.45, 2.4, 1.04, 0.24);
const DIM_EDGE = { ...HOT_EDGE, r: 0.72, g: 0.42, b: 0.18 };
const RED_ENAMEL = { family: 'metal', r: 1.16, g: .075, b: .032 };
const STONE = preset('stone', 1.1, 1.2, 9, 15, 1.2, 2.6, 1.05, 1, 0.92);
const MINING = preset('stone', 0.4, 0.45, 8, 16, 0.5, 1.1, 1.06, 1, 0.94);
const ICE = preset('ice', 1, 1.1, 10, 16, 1.1, 2.2, 1, 1.04, 1.1);
const ICE_GRIT = preset('ice', 0.38, 0.42, 9, 17, 0.55, 1.25, 1, 1.04, 1.1);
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
      float profile = floor(aGp6.x);
      float variation = fract(aGp6.x);
      float roll = variation * 6.2831853 + age * aGp6.y;
      float cy = cos(yaw), sy = sin(yaw), cr = cos(roll), sr = sin(roll);
      mat3 tumble = mat3(cy, 0., -sy, sy*sr, cr, cy*sr, sy*cr, -sr, cy*cr);
      // The integer part selects a stock section, the fraction seeds its roll.
      vec3 axes = mix(vec3(1.), vec3(1.08+0.32*variation, 0.95-0.34*variation,
        0.95-0.36*variation), aGp3.y);
      if (profile == 1.) axes *= vec3(1.24, .68, .57); // splinter
      if (profile == 2.) axes *= vec3(1.15, 1.65, .19); // exposed rib
      if (profile == 3.) axes *= vec3(.78, 1.35, .46); // curled chip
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
    .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vGpPaint;')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vGpPaint * max(0., vGpPaint.r - 1.35);`);
}

const brittleSource = { radius: 0, vx: 0, vz: 0, angVel: 0, rot: NaN };
function solidKey() { return 'sf-fragment-flight-v2'; }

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
      // The authored tear runs down Z. Flight uses local X as the long axis.
      if (id === 'ice' || id === 'metal' || id === 'cargo') geometry.rotateY(Math.PI / 2);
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
    const radius = Math.min(36, Math.max(0, source?.radius ?? 0));
    const split = radius > 0;
    const normal = source?.hasNormal && Math.hypot(source.normalX, source.normalZ) > 0;
    const internalSplit = split && radial && !normal && !source?.hasDirection && (type === STONE || type === ICE);
    const phase = normal ? Math.atan2(source.normalZ, source.normalX)
      : radial && !source?.hasDirection ? range(base, 0) * TAU : Math.atan2(nz, nx);
    const seam = Number.isFinite(source?.rot) ? source.rot : phase + Math.PI / 2;
    const vx = source?.targetVelocityX ?? source?.vel?.x ?? source?.vx ?? 0;
    const vy = source?.targetVelocityY ?? 0;
    const vz = source?.targetVelocityZ ?? source?.vel?.z ?? source?.vz ?? 0;
    const omega = source?.angVel || 0;
    const incline = radial ? 0 : Math.atan2(ny, Math.hypot(nx, nz));
    let emitted = 0;
    for (let i = 0; i < n; i++) {
      const key = hash32(base, i);
      // Opening the two sides of the same fault gives the fragments a common
      // history. Faster small ejecta carry the direction of the impact.
      const slab = split && i < 3;
      // A pressure split with no incoming strike parts around the old
      // centre. Don't send every broken rock along the fallback +X axis.
      const jitter = range(key, 0) - .5;
      const angle = internalSplit ? phase + (slab ? i * TAU / 3 + jitter * .48 : jitter * TAU)
        : slab ? phase + (i === 0 ? -0.18 : i === 1 ? 0.84 : -1.24) + jitter * .28
          : phase + (radial && !split ? i * TAU / n : jitter * 2.45);
      const tilt = incline + (range(key, 8) - 0.4) * 0.72;
      const speed = (type.speed + range(key, 16) * type.speedVar) * scale
        * (slab ? 0.75 + radius * 0.025 : split ? 2.25 : 1);
      const planar = Math.cos(tilt) * speed;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const size = slab ? Math.min(radius, type === METAL || type === CARGO ? 9 : 36) * (1.04 - 0.185 * i + range(key, 24) * 0.20)
        : (type.size + range(key, 24) * type.sizeVar) * (split ? Math.min(1.7,0.65 + radius*0.038) : 1);
      const spin = hash32(i, key);
      const life = (type.life + range(spin, 0) * type.lifeVar) * (split && !slab ? 0.36 : 1);
      const spawn = slab ? radius * (0.29 + 0.13 * i) : type === CRYSTAL ? 6 : radius * range(spin, 16) * 0.28;
      const ox = dx * spawn, oz = dz * spawn;
      const tumble = slab ? 0.25 : 1;
      const profile = type === CARGO ? i % 2 * 2 : type === METAL ? (slab ? 0 : 3)
        : type === STONE || type === ICE ? i % 2 : 0;
      // Positive Three yaw turns X toward -Z, opposite to simulation heading.
      const heading = internalSplit && slab ? angle + Math.PI / 2
        : slab ? seam + (i === 0 ? 0 : i === 1 ? 0.36 : -0.62) : angle;
      if (this.pool.spawnFragment(family, type, x + ox, y, z + oz,
        vx - omega * oz + dx * planar, vy + Math.sin(tilt) * speed, vz + omega * ox + dz * planar,
        size, life, -heading, -omega + (range(spin, 8) - 0.5) * 17 * scale * tumble,
        profile + range(spin, 16) * 0.999, (range(spin, 24) - 0.5) * 23 * scale * tumble) >= 0) emitted++;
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

  // A projectile can take a chip without fracturing the whole object.
  // Seed from the shot and inherit the velocity of the point that was hit.
  spawnStrikeChip(x, y, z, nx, ny, nz, ax, ay, az, body, hit, seed) {
    if (this.reduced || !body?.pos) return 0;
    const material = body.type === 'asteroid'
      ? resolveFragmentFamily(body.data?.materialId || body.data?.oreType) === 'ice' ? ICE_GRIT : MINING
      : METAL;
    const omega = body.angVel || 0;
    const source = this.chipSource ??= {};
    source.vx = (body.vel?.x || 0) - omega * (hit.z - body.pos.z);
    source.vz = (body.vel?.z || 0) + omega * (hit.x - body.pos.x);
    source.targetVelocityY = body.vel?.y || 0;
    const dot = Math.min(0, nx*ax + ny*ay + nz*az);
    // Favor the normal at a square strike and the tangent at a graze.
    return this._burst(material, x, y, z, ax - 2*dot*nx, ay - 2*dot*ny, az - 2*dot*nz,
      this.budget || material === METAL ? 1 : 2, false, seed, source);
  }

  spawnMiningEjecta(x, y, z, nx, ny, nz, count = 8, hint, motion = null) {
    return this._burst(resolveFragmentFamily(hint) === 'ice' ? ICE : MINING,
      x, y, z, nx, ny, nz, this._count(count), false, 0, motion);
  }

  /** What a yanked body is made of, torn off the side it was pulled by: ice, stone or its own plating. */
  spawnShed(x, y, z, dx, dz, body, count, seed, motion) {
    const family = body.type === 'asteroid' ? resolveFragmentFamily(body.data?.materialId || body.data?.oreType) : 'metal';
    const big = family === 'ice' ? ICE : family === 'metal' ? METAL : STONE, grit = family === 'ice' ? ICE_GRIT : family === 'metal' ? HOT_EDGE : MINING;
    const n = this._count(count), few = Math.ceil(n * 0.4);
    return this._burst(big, x, y, z, dx, 0.2, dz, few, false, seed, motion)
      + this._burst(grit, x, y, z, dx, 0.2, dz, n - few, false, seed + 1, motion);
  }

  /** Plating off a hull that was run down: torn plates and hot splinters, all gone the way of the blow. Few and big:
   *  many small ones read as crumbs at play size. */
  // `least` and `most` size the plates to the camera and to the ship they came off, so a far view still shows pieces.
  spawnPlating(x, y, z, axis, seed, weight, motion, least = 0, most = Infinity) {
    const count = this._count(5 + 10 * weight), plates = Math.ceil(count * 0.45);
    for (let i = 0; i < count; i++) {
      const key = hash32(seed, i), plate = i < plates, off = (range(key, 0) - 0.5) * (plate ? 1.1 : 1.5);
      const a = axis + off, speed = ((plate ? 35 : 90) + (plate ? 75 : 190) * range(key, 8)) * (0.6 + 0.6 * weight);
      const own = (plate ? 4.5 + 6 * range(key, 16) : 2 + 2.4 * range(key, 16)) * (0.6 + 0.7 * weight);
      const size = Math.max(own, Math.min(most, least * (plate ? 0.75 + 0.6 * range(key, 16) : 0.3)));
      const roll = (plate ? 5 : 13) + 8 * range(key, 24), side = i % 2 ? -1 : 1;
      this.pool.spawnFragment(this.pool.families.metal, plate ? METAL : HOT_EDGE, x, y, z,
        motion.vx + Math.cos(a) * speed, 6 + 18 * range(key, 16), motion.vz + Math.sin(a) * speed,
        size, (plate ? 0.6 : 0.3) + 0.4 * range(key, 24), -a, side * roll * 0.6,
        (plate ? (i % 2 ? 3 : 0) : 1) + range(key, 8) * 0.99, -side * roll);
    }
  }

  spawnCollisionSpall(x, y, z, nx, ny, nz, count = 12, hint) {
    return this._burst(resolveFragmentFamily(hint) === 'ice' ? ICE : STONE,
      x, y, z, nx, ny, nz, this._count(count));
  }

  spawnFracture(x, y, z, entry) {
    const type = CONTACT[resolveFragmentFamily(entry.materialId)];
    if (!type || entry.remnantIds?.length || entry.count > 0) return 0;
    const count = Math.max(6, this._count(Math.min(24, Math.max(8, entry.radius || 8))));
    return this._burst(type, x, y, z, entry.dirX ?? 1, 0.12, entry.dirZ ?? 0, count,
      !entry.hasNormal && !entry.hasDirection, entry.serial, entry);
  }

  spawnCrystalShards(x, y, z, count) {
    return this._burst(CRYSTAL, x, y, z, 0, 0, 0, count, true);
  }

  // Two opposed curls of red enamel and a few torn straps from a small
  // pressure vessel. The fuel burn already owns the incandescent chips.
  spawnTankCasing(x, y, z, radius, axis, seed, motionReduced, full) {
    const count = this._count(full ? 6 : 3);
    const motion = motionReduced ? .19 : 1;
    for (let i = 0; i < count; ++i) {
      const key = hash32(seed, i), side = i % 2 ? -1 : 1;
      const shell = i < 2;
      const angle = axis + side * (Math.PI / 2 + (range(key, 8) - .5) * (shell ? .45 : 2.7));
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const speed = motion * ((shell ? 27 : 48) + range(key, 16) * 27);
      const roll = motion * side * (4 + range(key, 24) * 9);
      this.pool.spawnFragment(this.pool.families.metal, i < 4 ? RED_ENAMEL : METAL,
        x + dx * radius * .48, y + .8, z + dz * radius * .48,
        dx * speed, motion * (4 + range(key, 0) * 8), dz * speed,
        radius * (shell ? .62 : .24), .55 + .24 * range(key, 8), -axis, roll * .58,
        (shell ? 3 : 2) + range(key, 16) * .99, -roll);
    }
  }

  // Two banks of newly exposed welds peel away along a crush seam. Long
  // sections roll more slowly than the short chips caught between them.
  spawnShearedMetal(x, z, axis, seed, heavy, y = 0) {
    const count = this._count(heavy ? 9 : 5);
    for (let i = 0; i < count; i++) {
      const key = hash32(seed, i);
      const side = i % 2 ? -1 : 1;
      const a = axis + side * Math.PI / 2 + (range(key, 0) - 0.5) * 1.95;
      const long = i < 2;
      const speed = (long ? 51 : 82) + 77 * range(key, 8);
      const size = (long ? 4.7 : 1.5) + 2.4 * range(key, 16);
      const roll = (long ? 5 : 12) + 7 * range(key, 24);
      this.pool.spawnFragment(this.pool.families.metal, HOT_EDGE, x, y + 1.2, z,
        Math.cos(a) * speed, 4 + 12 * range(key, 16), Math.sin(a) * speed,
        size, 0.38 + 0.24 * range(key, 24), -a, side * roll * 0.65,
        (long ? 1 : 3) + range(key, 8) * 0.99, -side * roll);
    }
  }

  // Small curled chips use the solid deck's cooling and terminal shrink.
  // No slab, cargo or broad ember spray is implied by a fuel vent.
  spawnHotEdges(x, z, entry, count, flashScale) {
    const type = flashScale < 1 ? DIM_EDGE : HOT_EDGE;
    const vy = entry.targetVelocityY || 0;
    const y = (Number.isFinite(entry.y) ? entry.y : 0) + vy * (entry.frameStart || 0);
    const base = hash32(entry.serial, entry.phaseIndex);
    const scale = Math.min(1.8, Math.sqrt(entry.extent / 10)) * entry.power;
    const remaining = entry.schedule.duration - entry.age;
    for (let i = 0; i < this._count(count); i++) {
      const seed = hash32(base, i);
      const a = entry.angle + (range(seed, 0) - 0.5) * 3.8;
      const speed = (type.speed + type.speedVar * range(seed, 8)) * scale * (this.reduced ? 0.55 : 1);
      const size = (type.size + type.sizeVar * range(seed, 16)) * scale;
      const life = Math.min(remaining, type.life + type.lifeVar * range(seed, 24));
      this.pool.spawnFragment(this.pool.families.metal, type, x, y + 0.65, z,
        entry.impulseX + Math.cos(a) * speed, vy + speed * 0.21, entry.impulseZ + Math.sin(a) * speed,
        size, life, -a, 9, 3 + range(seed, 16) * 0.99, -7);
    }
  }

  spawnExplosion(x, y, z, count = 28, options) {
    const requested = Math.min(CAP, Math.max(0, Math.round(Number(count) || 0)));
    if (!requested) return 0;
    const source = options?.source;
    if (source?.materialId === 'fuel') return 0;
    const industrial = source?.sourceType === 'station' || resolveFragmentFamily(source?.materialId) === 'cargo';
    const cargo = industrial ? 1 : clamp01(options?.cargoShare);
    const plates = Math.max(3, Math.round(requested * 0.45 * (1 - cargo * 0.5)));
    let emitted = industrial ? 0 : this._burst(METAL, x, y, z, source?.dirX ?? 1, 0, source?.dirZ ?? 0, this._count(plates), true, options?.seed, options?.source);
    if (cargo) emitted += this._burst(CARGO, x, y, z, source?.dirX ?? 1, 0, source?.dirZ ?? 0, Math.max(2, this._count(requested * 0.3 * cargo)), true, options?.seed, options?.source);
    // The kill lifecycle owns its single mass-scaled ember release.
    return emitted;
  }

  // Chunk notifications already have real bodies. Only shed fine grit at the
  // local contact, even when the parent notification follows in the same tick.
  spawnBrittleImpact(rec, view) {
    const grit = rec.materialId === 'ice' ? ICE_GRIT : MINING;
    const count = this._count(1 + clamp01(rec.severity) * 7);
    const normal = impactOutwardNormal(rec, this.normal);
    brittleSource.radius = rec.splitRadius || 0;
    brittleSource.vx = rec.vx;
    brittleSource.vz = rec.vz;
    brittleSource.angVel = rec.angVel;
    brittleSource.rot = rec.rot;
    return this._burst(grit, view?.x ?? rec.x, view?.y ?? rec.y, view?.z ?? rec.z,
      normal?.x ?? rec.nx, normal?.y ?? rec.ny, normal?.z ?? rec.nz, count, !normal, rec.serial, brittleSource);
  }

  emitFromImpact(rec, view) {
    const type = rec && CONTACT[resolveFragmentFamily(rec.materialId)];
    const severity = clamp01(rec?.severity);
    if (!type || !severity) return 0;
    const count = this._count((1 + severity * 7) * (1 - clamp01(impactTangentFraction(rec)) * 0.45));
    const x = view?.x ?? rec.x, y = view?.y ?? rec.y, z = view?.z ?? rec.z;
    const normal = impactOutwardNormal(rec, this.normal);
    const parent = rec.eventClass === 'breakup' ? rec : null;
    if (normal) return this._burst(type, x, y, z, normal.x, normal.y, normal.z, count, false, rec.serial, parent);
    // An unsigned solver axis is a pair of directions, never an outward normal.
    const nx = Number(rec.nx) || 0, ny = Number(rec.ny) || 0, nz = Number(rec.nz) || 0;
    const half = Math.max(1, Math.round(count * 0.5));
    return this._burst(type, x, y, z, nx, ny, nz, half, false, rec.serial, parent)
      + this._burst(type, x, y, z, -nx, -ny, -nz, half, false, rec.serial, parent);
  }

  spawnShieldImpact(x, y, z, nx, ny, nz) {
    this._spray(x, y, z, nx, ny, nz, 10, true);
  }

  /** `tint` ({r,g,b} linear) is the colour the sparks cool to; `vel` is the speed of the ship that fired. */
  spawnMuzzle(x, y, z, nx, ny, nz, variant, casing, tint = null, vel = null) {
    this._spray(x, y, z, nx, ny, nz, variant === 3 ? 16 : variant === 2 ? 12 : 8, false, tint, vel);
    if (casing || variant === 2) this._burst(CASING, x, y, z, nz, 0.4, -nx, 1);
  }

  _spray(x, y, z, nx, ny, nz, count, shield, tint = null, vel = null) {
    const base = Math.atan2(nz, nx), incline = Math.atan2(ny, Math.hypot(nx, nz));
    const n = this._count(count);
    const serial = ++this.serial;
    const r = tint ? tint.r : 0.25, g = tint ? tint.g : 0.64, b = tint ? tint.b : 1;
    const vx = vel?.x || 0, vy = vel?.y || 0, vz = vel?.z || 0;
    for (let i = 0; i < n; i++) {
      const key = hash32(serial, i);
      const angle = base + (range(key, 0) - 0.5) * (shield ? 1.9 : 0.66);
      const speed = (shield ? 9 + range(key, 8) * 13 : 26 + range(key, 8) * 29) * (this.reduced ? 0.55 : 1);
      const life = shield ? 0.2 + range(key, 16) * 0.25 : 0.05 + range(key, 16) * 0.05;
      const size = 0.5 + range(key, 24) * 0.8;
      const tilt = incline + (range(key, 16) - 0.5) * 0.65;
      this.pool.spawnShard(x, y, z, vx + Math.cos(angle) * speed * Math.cos(tilt),
        vy + Math.sin(tilt) * speed, vz + Math.sin(angle) * speed * Math.cos(tilt), life, size, size * 0.17,
        tint ? 0.5 + r * 0.6 : 0.85, tint ? 0.4 + g * 0.6 : 1, tint ? 0.25 + b * 0.6 : 1.1, r, g, b, 1.4, angle, shield ? 1.45 : 2.3, range(key, 8), shield ? 0.55 : 0.2);
    }
  }
}
