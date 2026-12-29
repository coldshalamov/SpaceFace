// GPU-aged effects pool (Track E, step E1): spawn on the CPU, age on the GPU.
//
// The legacy VFX pools integrate every live particle, smoke puff and trail streak on the CPU each
// frame and re-upload the whole live range. Here every record is written ONCE, at spawn: spawn
// position, velocity, acceleration + drag, spawn time, life, size and colour/opacity endpoints,
// axis, stretch and seed. The vertex shader evaluates age = uGpTime - spawnTime and derives the
// position, size, colour and opacity in closed form; a slot that is not yet drawn or is past its
// life collapses to a degenerate primitive (vertex cost only, no fragments). Per frame the CPU does
// nothing for a live record: it advances one uniform and uploads the slots written that frame as
// bounded dirty ranges of one interleaved buffer.
//
// Slots are allocated first-fit (the lowest dead slot) and the drawn count trims down from the top
// as records retire, so a family draws its live peak, never the whole ring: steady emission of N
// live records keeps the instance count near N (the legacy compaction rule, see vfx.js
// _integrateParticles: a recycled high slot must not turn into a capacity-wide draw).
//
// Shards, trails and smoke reuse the legacy fragment shaders and base geometry. The pool also
// draws dedicated spark and ember shaders. Families (one draw each):
//   shard  - additive  - hot contact sparks, embers, engine/trail grains, wound smoke, dust grains
//                        (everything vfx._spawnParticle admits; legacy: particleShards.js)
//   streak - additive  - attached projectile/engine trail streaks (legacy: engineTrailSurfaces.js)
//   puff   - flipbook  - SPR_PUFF smoke/dust billows on the authored smoke atlas (legacy:
//                        flipbookSprites.js 'smoke', straight-alpha NormalBlending as before)
//   spark  - additive  - velocity-aligned hot streaks that rebound from an optional floor
//   ember  - additive  - compact glowing grains that cool over their flight
// The flipbook family reads its sheet from the instanced sprite pool (instancedSpritePool.js
// flipbookSheetTexture), so both paths sample one resident texture.
//
// Clock: uGpTime is the owner's effects clock, advanced by exactly the world-step delta the legacy
// integrators applied (vfx.update), so hit-stop (dt 0), the dock freeze and the opening hold stop
// these records with everything else. Times are stored relative to a pool epoch that is re-based
// when the pool empties (or after EPOCH_REBASE_S), so float32 never jitters in long sessions.
// Draw rule (legacy integrators): a record draws once an integration step has run after its spawn.
// When the clock moves that is simply age > 0. A held step (dt 0) also counts as a step, so a record
// spawned before a held frame's advance() draws frozen at its spawn pose (age 0), exactly as the
// legacy _integrateParticles(0) / _integrateSprites(0) wrote it; a per-record spawn serial against
// uGpSerialCut tells those apart from records spawned after that advance. (vfx.update returns on
// a held world step before any integrator runs, so the owner never advances by 0: a hit-stop spawn
// stays undrawn until the world moves on both paths. The rule covers direct callers of the pool.)
//
// Fragment fill, not record count, is what a big soft sprite costs: forty large smoke puffs can
// cost more than 4,000 sparks, and the count caps above cannot see that. Every luminous record
// therefore holds its projected cover in the view's shared ledger (vfxBudget.js CoverLedger) from
// its write in _write until it retires: peak size with its growth and stretch, clipped to the
// view and placed on a small screen grid. The preset budget (videoSettingsDefaults
// poolCoverBudget) limits both the whole view and each cell, so stacked smoke stops long before
// the same smoke spread out. Sparks, embers, danger lines and the thrown-body cue are charged and
// never refused. Other shards and streaks may shrink to 60% once where that really lowers their
// peak, then drop; smoke yields first. Round families (puff, ember) draw an eight-vertex octagon
// whose inscribed circle matches the old quad's radius, so they stop shading the corner pixels
// that always fade to zero alpha; spark, streak and shard keep their stretched quads.
//
// Motion matches the legacy integrator exactly at its reference step (1/60 s):
//   v <- (v + a h) d,  p <- p + v h,  d = 1 - min(1, drag h)
// in closed form via the geometric series (dampedAxis below; the shader is the same expression).
import * as THREE from 'three';
import { createShardGeometry, SHARD_FRAG } from '../particleShards.js';
import { createInstancedTrailStreakMaterial, createTrailStreakGeometry } from '../engineTrailSurfaces.js';
import { createFlipbookGeometry, createFlipbookMaterial } from '../combat/flipbookSprites.js';
import { POOL_CAPS, registerPool, unregisterPool } from '../../core/poolCaps.js';
import { FragmentBursts } from './fragmentBursts.js';
import { spriteOverdrawArea } from '../combat/instancedSpritePool.js';
import { VFX_COVER_LANE, vfxCoverLane } from '../../presentation/vfxAdmissionPriority.js';
import { CoverReservations, VFX_BUDGET, coverLedgerForScene } from './vfxBudget.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  createDynamicComponentSpan,
  createRowPublisher,
  markDynamicComponentRange,
  markDynamicBufferItems,
  resetDynamicComponentSpan,
  registerDynamicBufferOwner,
} from '../dynamicBufferRanges.js';
import {
  SPARK_ATTRIBUTES, SPARK_CAPACITY, SPARK_HELD, SPARK_SHAPE, SPARK_STRIDE, createSparkMaterial, createSparkQuad,
} from './kit/sparkLook.js';

/** The legacy integrators' reference step; the closed form is exact at whole multiples of it. */
export const GPU_PARTICLE_REFERENCE_STEP = 1 / 60;
/** Opacity retained over a protected hull in both sprite passes and the shader. */
export const GPU_SMOKE_NEAR_BODY_MIN_OPACITY = 0.12;
/** Protected hull discs passed to the puff family per frame (player + bosses + champions). */
export const GPU_SMOKE_PROTECTED_HULL_CAP = 16;
export const GPU_PARTICLE_FAMILIES = Object.freeze(['shard', 'streak', 'puff', 'spark', 'ember']);

const scenePools = new WeakMap();
const sceneFloors = new WeakMap();

export function gpuParticlePoolForScene(scene) {
  return scenePools.get(scene);
}

// The set can mount before the deferred VFX pool. Keep the height on the scene's lifetime.
export function setSceneParticleFloor(scene, y) {
  if (y === null) sceneFloors.delete(scene);
  else sceneFloors.set(scene, y);
  scenePools.get(scene)?.setFloorPlane(y);
}

// The shared table divides the particle budget among the authored families.
const FAMILY_CAPACITY = POOL_CAPS.particles.families;
const SPARK_DRAG = 1.2;
const SPARK_GRAVITY = 220;
const SPARK_RESTITUTION = 0.35;
const SPARK_CROSSING_STEPS = 10;
const SPARK_START = new THREE.Color(0xffda9c).multiplyScalar(4);
const SPARK_END = new THREE.Color(0xff5b1a);
const ION_START = new THREE.Color(0x9cfaff).multiplyScalar(4);
const ION_END = new THREE.Color(0x106dff).multiplyScalar(2);
const EMBER_BUOYANCY = 12;
const EMBER_GRAVITY = 96;
const EMBER_START = new THREE.Color(0xfff4d0);
const EMBER_ORANGE = new THREE.Color(0xff8a3d);
const EMBER_END = new THREE.Color(0x3a0a00);
const EMBER_ORANGE_AGE = 0.5;

const STRIDE = 32; // 8 x vec4 per record
const EPOCH_REBASE_S = 900;
// First overflow response for shard/streak: shrink size0 once by this factor.
export const GPU_PARTICLE_COVER_CLAMP = 0.6;
// Priority at which a streak is the thrown-body marker, seated at once by _claim.
const STREAK_CUE_PRIORITY = 0.9;
// A kill's burst, or anything done beside the pilot, is at least this important: the newest one takes the
// oldest of its own rank at once instead of waiting for it to fade.
const MATTERS_PRIORITY = 0.6;
// Births waiting for a faded slot. The wait is a fifth of a second, so a long queue is only a long search.
const PENDING_LIMIT = 600;
// Screen shapes of the base geometries, per unit size: the round families' octagon (area and
// corner radius) and the shard sliver's share of its length x width box.
const OCTAGON_AREA = 2 * (Math.SQRT2 - 1);
const OCTAGON_RADIUS = 0.5 / Math.cos(Math.PI / 8);
const SHARD_FILL = 0.484;
const DEFAULT_PRIORITY = 0;
// Spawn serials stay exact in float32 below 2^24; they reset every time the clock moves.
const SERIAL_LIMIT = 16777215;
const HIDDEN = 26;
const SERIAL = 27;

// Record layout (floats): 0 pos.xyz spawnTime | 4 vel.xyz life | 8 accel.xyz drag |
// 12 size0 size1 axis stretch | 16 colour0.rgb opacity0 | 20 colour1.rgb opacity1 |
// 24 seed aspect hidden serial (hidden: the draw budget skips it this frame; serial: spawn order
// since the clock last moved, read with uGpSerialCut for the held-frame draw rule)
const ATTRIBUTE_NAMES = ['aGp0', 'aGp1', 'aGp2', 'aGp3', 'aGp4', 'aGp5', 'aGp6', 'aGp7'];

// ---------------------------------------------------------------------------------------------
// Pure curves. vfx.js imports these, so the CPU path and this mirror share one definition.
// ---------------------------------------------------------------------------------------------

// Pooled-particle lifecycle: ignition is instant (a hit has no spool-up), radiance holds while the
// fragment is compact and hot, then material erodes to nothing exactly at the retirement plane.
// The stable per-element seed staggers hold and cooling rate, so a burst thins out as fragments
// run out at different moments instead of blinking off together.
export function particleLifeAlpha(t, seed) {
  const hold = 0.08 + 0.14 * seed;
  if (t <= hold) return 1;
  const u = (t - hold) / (1 - hold);
  return u >= 1 ? 0 : Math.pow(1 - u, 1.5 + 1.4 * seed);
}

// Matter rhythm follows what the fragment is: dispersing matter (smoke, dust) billows out fast
// then settles into its residual volume; a cooling fragment holds its size while hot, then
// collapses late. Authored size0->size1 direction selects the curve.
export function particleLifeSize(size0, size1, t) {
  if (size1 > size0) {
    const g = 1 - (1 - t) * (1 - t);
    return size0 + (size1 - size0) * g;
  }
  if (size1 < size0) {
    const s = Math.pow(1 - t, 1.8);
    return size1 + (size0 - size1) * s;
  }
  return size0;
}

// Smoke/dust billow: fast early dilation, settling tail, per-seed rate so simultaneous puffs never
// dilate in lockstep.
export function spritePuffGrowth(t, seed) { return 1 - Math.pow(1 - t, 1.6 + seed); }

/** The least important slot of a full family that ranks below `p`, or -1. */
function lowestBelow(family, p) {
  let found = -1, rank = Math.min(p, 1);
  for (let i = 0; i < family.activeCapacity; i++) {
    if (family.priority[i] < rank) { found = i; rank = family.priority[i]; }
  }
  return found;
}

/** Both smoke passes collect live slots in draw order, then sort far to near.
 * Equal depths keep their original order, including at the budget cutoff. */
export class PuffOrder {
  constructor(capacity) {
    this.slots = new Int32Array(capacity);
    this.scratch = new Int32Array(capacity);
    this.depth = new Float64Array(capacity);
  }

  add(i, slot, dx, dy, dz) {
    this.slots[i] = slot;
    this.depth[slot] = dx * dx + dy * dy + dz * dz;
  }

  sorted(count) {
    let src = this.slots, dst = this.scratch;
    const depth = this.depth;
    // Small clouds need just one insertion pass. Merge dense bursts in bounded runs.
    const run = 16;
    for (let start = 0; start < count; start += run) {
      const end = Math.min(start + run, count);
      for (let i = start + 1; i < end; i++) {
        const slot = src[i], key = depth[slot];
        let j = i;
        while (j > start && depth[src[j - 1]] < key) { src[j] = src[j - 1]; j--; }
        src[j] = slot;
      }
    }
    for (let width = run; width < count; width *= 2) {
      for (let start = 0; start < count; start += width * 2) {
        const mid = Math.min(start + width, count), end = Math.min(mid + width, count);
        let left = start, right = mid;
        for (let k = start; k < end; k++) {
          dst[k] = right === end || (left < mid && depth[src[left]] >= depth[src[right]])
            ? src[left++] : src[right++];
        }
      }
      const swap = src; src = dst; dst = swap;
    }
    return src;
  }
}


function smoothstep01(x) {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

/** Trail-streak opacity: hold the authored brightness, then erode the final stretch to nothing. */
export function trailStreakOpacity(op0, t) {
  const erode = t < 0.55 ? 1 : 1 - smoothstep01((t - 0.55) / 0.45);
  return op0 * (1 - t * 0.85) * erode;
}

/** Distant smoke keeps full opacity without taking a square root. */
export function hullSmokeOpacity(dx, dz, radius, hullRadius) {
  const body = Math.max(2, hullRadius || 2);
  const edge = radius * 0.5 + body, falloff = Math.max(8, body * 2.4);
  const outer = edge + falloff;
  if (dx * dx + dz * dz >= outer * outer) return 1;
  const t = Math.max(0, Math.min(1, (Math.hypot(dx, dz) - edge) / falloff));
  return GPU_SMOKE_NEAR_BODY_MIN_OPACITY + (1 - GPU_SMOKE_NEAR_BODY_MIN_OPACITY) * t;
}

export function smokeOpacityCapNear(hulls, count, x, z, scale) {
  const radius = Math.max(0.5, Number(scale) || 0);
  let cap = 1;
  for (let i = 0; i < count * 4; i += 4) {
    cap = Math.min(cap, hullSmokeOpacity(hulls[i] - x, hulls[i + 1] - z, radius, hulls[i + 2]));
  }
  return cap;
}

// A record has one drag coefficient for all axes. Compute its sums once for XZ projection.
const series = { dn: 0, s: 0, ss: 0 };
function dampedSeries(drag, age) {
  const h = GPU_PARTICLE_REFERENCE_STEP;
  const n = age / h;
  const d = 1 - Math.min(1, Math.max(0, drag) * h);
  let s; // sum_{j=1..n} d^j
  let ss; // sum_{k=1..n} S_k
  let dn;
  if (d <= 0) {
    s = 0; ss = 0; dn = n > 0 ? 0 : 1;
  } else if (1 - d < 1e-5) {
    s = n; ss = n * (n + 1) * 0.5; dn = 1;
  } else {
    dn = Math.pow(d, n);
    s = d * (1 - dn) / (1 - d);
    ss = d / (1 - d) * (n - s);
  }
  series.dn = dn; series.s = s; series.ss = ss;
  return series;
}

/**
 * Closed form of the legacy damped step on one axis after `age` seconds:
 *   v <- (v + a h) d ; p <- p + v h ; d = 1 - min(1, drag h), h = GPU_PARTICLE_REFERENCE_STEP.
 * Exact at whole multiples of h; continuous between them. Writes {p, v} into out.
 */
export function dampedAxis(p0, v0, a, drag, age, out) {
  const h = GPU_PARTICLE_REFERENCE_STEP;
  const { dn, s, ss } = dampedSeries(drag, age);
  out.v = dn * v0 + a * h * s;
  out.p = p0 + h * (v0 * s + a * h * ss);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Shaders. The vertex stage is shared; each family's block writes its legacy varyings.
// ---------------------------------------------------------------------------------------------

const GP_COMMON = /* glsl */`
  attribute vec4 aGp0; // spawn position xyz, spawn time
  attribute vec4 aGp1; // velocity xyz, life
  attribute vec4 aGp2; // acceleration xyz, drag
  attribute vec4 aGp3; // size0, size1, axis, stretch
  attribute vec4 aGp4; // colour0 rgb, opacity0
  attribute vec4 aGp5; // colour1 rgb, opacity1
  attribute vec4 aGp6; // seed, aspect, hidden, spawn serial
  attribute vec4 aGp7; // retirement time, or -10000
  uniform float uGpTime;
  float gpRetireFade() { return aGp7.x < -9999.0 ? 1.0 : 1.0 - smoothstep(0.0, 0.2, uGpTime - aGp7.x); }
  uniform float uGpStep;
  uniform float uGpSerialCut; // records with a lower serial saw this frame's (held) step
  uniform vec2 uGpShift; // origin rebase carried since the records were written

  float gpDistanceFade(vec3 pos) {
    float farPlane = abs(projectionMatrix[2][3]) > 0.5
      ? projectionMatrix[3][2] / (projectionMatrix[2][2] + 1.0)
      : (projectionMatrix[3][2] - 1.0) / projectionMatrix[2][2];
    float depth = -(modelViewMatrix * vec4(pos, 1.0)).z;
    return 1.0 - smoothstep(farPlane * 0.9, farPlane, depth);
  }

  // Legacy draw rule: drawn once an integration step ran after the spawn. A moving clock means
  // age > 0; on a held frame an age-0 record spawned before that frame's step draws at rest.
  bool gpStepped(float age) {
    return age > 0.0 || (age == 0.0 && aGp6.w < uGpSerialCut);
  }

  // Legacy step v <- (v + a h) d, p <- p + v h in closed form (gpuParticlePool.dampedAxis).
  vec3 gpDampedStep(float age) {
    float h = uGpStep;
    float n = age / h;
    float d = 1.0 - min(1.0, max(0.0, aGp2.w) * h);
    float s;
    float ss;
    float dn;
    if (d <= 0.0) {
      s = 0.0; ss = 0.0;
      dn = n > 0.0 ? 0.0 : 1.0;
    } else if (1.0 - d < 1e-5) {
      s = n; ss = n * (n + 1.0) * 0.5;
      dn = 1.0;
    } else {
      dn = pow(d, n);
      s = d * (1.0 - dn) / (1.0 - d);
      ss = d / (1.0 - d) * (n - s);
    }
    return vec3(s, ss, dn);
  }

  vec3 gpPosition(float age) {
    vec3 step = gpDampedStep(age);
    vec3 p = aGp0.xyz + uGpStep * (aGp1.xyz * step.x + aGp2.xyz * uGpStep * step.y);
    p.xz += uGpShift;
    return p;
  }
`;

const SHARD_VERTEX = /* glsl */`
  ${GP_COMMON}
  varying vec2 vShardUv;
  varying vec3 vShardColor;
  varying float vShardAlpha;
  varying float vShardSeed;

  float gpLifeAlpha(float t, float seed) {
    float hold = 0.08 + 0.14 * seed;
    if (t <= hold) return 1.0;
    float u = (t - hold) / (1.0 - hold);
    return u >= 1.0 ? 0.0 : pow(1.0 - u, 1.5 + 1.4 * seed);
  }
  float gpLifeSize(float s0, float s1, float t) {
    if (s1 > s0) { float g = 1.0 - (1.0 - t) * (1.0 - t); return s0 + (s1 - s0) * g; }
    if (s1 < s0) { return s1 + (s0 - s1) * pow(1.0 - t, 1.8); }
    return s0;
  }

  void main() {
    float age = uGpTime - aGp0.w;
    float life = aGp1.w;
    // The legacy pool drew a particle only after its first integration step (a held dt-0 step
    // included) and retired it at age >= life; a spawn after this frame's step waits, as before.
    if (!gpStepped(age) || age >= life) {
      vShardUv = vec2(0.0); vShardColor = vec3(0.0); vShardAlpha = 0.0; vShardSeed = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / life;
    vec3 pos = gpPosition(age);
    float size = gpLifeSize(aGp3.x, aGp3.y, t);
    float alpha = gpLifeAlpha(t, aGp6.x);
    float trailAxis = aGp3.z;
    float trailStretch = aGp3.w;
    vShardUv = uv;
    vShardColor = mix(aGp4.rgb, aGp5.rgb, t);
    vShardAlpha = alpha * gpRetireFade() * gpDistanceFade(pos);
    vShardSeed = fract(trailAxis * 0.75487766 + trailStretch * 0.56984029);
    vec2 dir = vec2(cos(trailAxis), sin(trailAxis));
    vec2 perp = vec2(-dir.y, dir.x);
    float along = (uv.x - 1.0) * trailStretch * (0.3 + 0.7 * alpha);
    float side = position.y * size;
    vec2 planar = dir * along + perp * side;
    vec3 world = pos + vec3(planar.x, position.z * size, planar.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
  }
`;

const STREAK_VERTEX = /* glsl */`
  ${GP_COMMON}
  varying vec2 vTrailUv;
  varying vec3 vTrailColor;
  varying float vTrailOpacity;

  void main() {
    float age = uGpTime - aGp0.w;
    float life = aGp1.w;
    // Legacy streaks were written (and drawn) the moment they spawned, so age 0 draws.
    if (age < 0.0 || age >= life) {
      vTrailUv = vec2(0.0); vTrailColor = vec3(0.0); vTrailOpacity = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / life;
    // No gravity or drag on this family. The straight flight drops the
    // damped-step branch and its acceleration attribute from this shader.
    vec3 pos = aGp0.xyz + aGp1.xyz * age;
    pos.xz += uGpShift;
    float erode = t < 0.55 ? 1.0 : 1.0 - smoothstep(0.0, 1.0, (t - 0.55) / 0.45);
    vTrailUv = uv;
    vTrailColor = aGp4.rgb;
    vTrailOpacity = max(0.0, aGp4.w * (1.0 - t * 0.85) * erode) * gpRetireFade() * gpDistanceFade(pos);
    // The fixed-width streak has no end-size animation. Its second size
    // lane stores the elevation of the unit axis. Roll only the narrow
    // dimension towards the eye so a dive never turns the plane invisible.
    float width = max(0.01, aGp3.x * 0.42);
    float len = max(0.01, aGp3.x * aGp3.w);
    float xzLen = sqrt(max(0.0, 1.0 - aGp3.y * aGp3.y));
    vec3 axis = mat3(modelViewMatrix) * vec3(cos(aGp3.z) * xzLen, aGp3.y, sin(aGp3.z) * xzLen);
    vec4 center = modelViewMatrix * vec4(pos, 1.0);
    vec3 across = cross(axis, projectionMatrix[2][3] == 0.0 ? vec3(0.0, 0.0, 1.0) : -center.xyz);
    across *= inversesqrt(max(dot(across, across), 0.000001));
    center.xyz += across * (position.x * width) - axis * (position.z * len);
    gl_Position = projectionMatrix * center;
  }
`;

const PUFF_VERTEX = /* glsl */`
  ${GP_COMMON}
  uniform float uAdditive;
  uniform float uGpMaxSmokeScale;
  uniform float uGpHullCount;
  uniform vec4 uGpHulls[${GPU_SMOKE_PROTECTED_HULL_CAP}];
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;
  flat varying vec2 vPhase;

  void main() {
    float age = uGpTime - aGp0.w;
    float life = aGp1.w;
    // aGp6.z: the integrated-GPU sprite budget skips this puff's draw this frame (it stays alive).
    if (aGp6.z > 0.5 || !gpStepped(age) || age >= life) {
      vUv = vec2(0.0); vTint = vec3(0.0); vOpacity = 0.0; vPhase = vec2(0.0);
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / life;
    float seed = aGp6.x;
    vec3 pos = gpPosition(age);
    float scale = aGp3.x + (aGp3.y - aGp3.x) * (1.0 - pow(1.0 - t, 1.6 + seed));
    // VFX-02: a smoke body may not bury a boss or the player.
    float radius = max(0.5, scale);
    float cap = 1.0;
    for (int i = 0; i < ${GPU_SMOKE_PROTECTED_HULL_CAP}; i++) {
      if (float(i) >= uGpHullCount) break;
      vec4 hull = uGpHulls[i];
      float bodyRadius = max(2.0, hull.z);
      float overlap = length(hull.xy - pos.xz) - (radius * 0.5 + bodyRadius);
      float k = clamp(overlap / max(8.0, bodyRadius * 2.4), 0.0, 1.0);
      cap = min(cap, ${GPU_SMOKE_NEAR_BODY_MIN_OPACITY.toFixed(4)} + (1.0 - ${GPU_SMOKE_NEAR_BODY_MIN_OPACITY.toFixed(4)}) * k);
    }
    float drawScale = max(0.01, min(scale * 1.3, uGpMaxSmokeScale));
    vUv = uv;
    vTint = aGp4.rgb;
    vOpacity = max(0.0, (aGp4.w + (aGp5.w - aGp4.w) * t) * cap) * gpRetireFade() * gpDistanceFade(pos) * (1.0 - smoothstep(0.9, 1.0, t));
    vPhase = vec2(clamp(t, 0.0, 1.0), fract(seed));
    // Camera-facing quad, exactly the legacy flipbook vertex stage.
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float c = cos(aGp3.z), s = sin(aGp3.z);
    vec2 p0 = position.xy * vec2(drawScale);
    vec2 q = vec2(c * p0.x - s * p0.y, s * p0.x + c * p0.y);
    vec3 toCam = normalize(cameraPosition - pos);
    float backOff = uAdditive < 0.5 ? 5.5 : smoothstep(10.0, 26.0, drawScale) * 3.8;
    vec3 world = pos - toCam * backOff + right * q.x + up * q.y;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(world, 1.0);
  }
`;

const HOT_PARTICLE_VERTEX = /* glsl */`
  ${GP_COMMON}
  uniform vec2 uGpFloor; // deck height, with 1 in y when a deck is present
  #ifndef GP_SPARK
    uniform vec3 uGpEmberOrange;
  #endif
  varying vec2 vHotUv;
  varying vec3 vHotColor;
  varying float vHotAlpha;

  float gpHeight(float y, float vy, float ay, vec3 step) {
    return y + uGpStep * (vy * step.x + ay * uGpStep * step.y);
  }

  void main() {
    float age = uGpTime - aGp0.w;
    float life = aGp1.w;
    if (!gpStepped(age) || age >= life) {
      vHotUv = vec2(0.0); vHotColor = vec3(0.0); vHotAlpha = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    bool hasFloor = uGpFloor.y > 0.5;
    float floorY = uGpFloor.x;
    float t = age / life;
    vec3 step = gpDampedStep(age);
    vec3 pos = aGp0.xyz;
    pos.xz += aGp1.xz * (uGpStep * step.x) + uGpShift;
    float y = hasFloor ? max(pos.y, floorY) : pos.y;
    float vy = aGp1.y;
    vHotUv = uv;
    vHotAlpha = (1.0 - t) * (1.0 - t) * gpRetireFade();

    #ifdef GP_SPARK
      float ay = hasFloor ? aGp2.y : 0.0;
      pos.y = gpHeight(y, vy, ay, step);
      vec3 velocity = aGp1.xyz * step.z;
      velocity.y += ay * uGpStep * step.x;
      if (hasFloor && pos.y < floorY) {
        // Find the first crossing of the damped arc, then evaluate the rebound from the deck.
        float low = 0.0;
        float high = age;
        for (int i = 0; i < ${SPARK_CROSSING_STEPS}; i++) {
          float mid = (low + high) * 0.5;
          if (gpHeight(y, vy, ay, gpDampedStep(mid)) < floorY) high = mid;
          else low = mid;
        }
        float hit = (low + high) * 0.5;
        vec3 impact = gpDampedStep(hit);
        float rebound = max(0.0, -(vy * impact.z + ay * uGpStep * impact.x)) * ${SPARK_RESTITUTION};
        vec3 after = gpDampedStep(age - hit);
        pos.y = gpHeight(floorY, rebound, ay, after);
        // After the first rebound, the spark settles into a skid until it cools.
        velocity.y = pos.y > floorY ? rebound * after.z + ay * uGpStep * after.x : 0.0;
        pos.y = max(floorY, pos.y);
      }
      vec4 viewPos = modelViewMatrix * vec4(pos, 1.0);
      vec3 viewVel = mat3(modelViewMatrix) * velocity;
      float speed = length(viewVel);
      vec3 along = speed > 0.001 ? viewVel / speed : vec3(1.0, 0.0, 0.0);
      vec2 side = length(along.xy) > 0.001 ? normalize(vec2(-along.y, along.x)) : vec2(1.0, 0.0);
      float stretch = clamp(speed * 0.035, 0.65, 5.0) * mix(1.0, 0.45, t);
      viewPos.xyz += along * ((uv.x - 1.0) * stretch);
      viewPos.xy += side * (position.y * aGp3.x);
      vHotColor = mix(aGp4.rgb, aGp5.rgb, t);
    #else
      float ay = hasFloor ? aGp2.y : ${EMBER_BUOYANCY.toFixed(1)};
      pos.y = gpHeight(y, vy, ay, step);
      if (hasFloor) pos.y = max(floorY, pos.y);
      vec4 viewPos = modelViewMatrix * vec4(pos, 1.0);
      viewPos.xy += position.xy * mix(aGp3.x, aGp3.y, t);
      float orangeAge = ${EMBER_ORANGE_AGE.toFixed(1)};
      vHotColor = t <= orangeAge
        ? mix(aGp4.rgb, uGpEmberOrange, t / orangeAge)
        : mix(uGpEmberOrange, aGp5.rgb, (t - orangeAge) / (1.0 - orangeAge));
    #endif
    vHotAlpha *= gpDistanceFade(pos);
    gl_Position = projectionMatrix * viewPos;
  }
`;

const HOT_PARTICLE_FRAGMENT = /* glsl */`
  varying vec2 vHotUv;
  varying vec3 vHotColor;
  varying float vHotAlpha;

  void main() {
    #ifdef GP_SPARK
      float width = mix(0.14, 1.0, vHotUv.x);
      float edge = abs(vHotUv.y * 2.0 - 1.0) / width;
      float shape = (1.0 - smoothstep(0.2, 1.0, edge)) * vHotUv.x;
    #else
      float radius = length(vHotUv * 2.0 - 1.0);
      float shape = 1.0 - smoothstep(0.15, 0.92, radius);
    #endif
    gl_FragColor = vec4(vHotColor, shape * vHotAlpha);
  }
`;

// ---------------------------------------------------------------------------------------------
// Family construction: legacy fragment + base geometry, new GPU-aged vertex stage.
// ---------------------------------------------------------------------------------------------

function baseGeometryFrom(source, round = false) {
  const geometry = new THREE.InstancedBufferGeometry();
  const position = source.getAttribute('position');
  // Round soft sprites (puff, ember halo): an eight-vertex octagon in place of the quad.
  // Vertices sit at 22.5° + k*45° with apothem 0.5 — the inscribed circle matches the old
  // quad's radius (half-extent), UVs stay the quad's affine map (uv = position + 0.5), so
  // every surviving fragment shades exactly as before and only the always-transparent
  // corners stop being rasterized. A source that is already an octagon (resize carries the
  // family geometry over) falls through to the clone path untouched.
  if (round && position && position.count === 4) {
    const radius = 0.5 / Math.cos(Math.PI / 8);
    const positions = new Float32Array(24);
    const uvs = new Float32Array(16);
    const index = [];
    for (let k = 0; k < 8; k++) {
      const angle = Math.PI / 8 + (k * Math.PI) / 4;
      const x = radius * Math.cos(angle);
      const y = radius * Math.sin(angle);
      positions[k * 3] = x;
      positions[k * 3 + 1] = y;
      uvs[k * 2] = x + 0.5;
      uvs[k * 2 + 1] = y + 0.5;
    }
    for (let k = 1; k < 7; k++) index.push(0, k, k + 1);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    return geometry;
  }
  geometry.setAttribute('position', position.clone());
  const uv = source.getAttribute('uv');
  if (uv) geometry.setAttribute('uv', uv.clone());
  if (source.index) geometry.setIndex(source.index.clone());
  return geometry;
}

function familySpec(id, smokeSheet, smokeFlow) {
  if (id === 'shard') {
    const geometry = createShardGeometry();
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_shard',
      uniforms: {
        uTrailScroll: { value: 0 },
        uTrailTime: { value: 0 },
      },
      vertexShader: SHARD_VERTEX,
      fragmentShader: SHARD_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    return { geometry, material, renderOrder: 10 };
  }
  if (id === 'streak') {
    const legacy = createInstancedTrailStreakMaterial();
    const geometry = baseGeometryFrom(createTrailStreakGeometry());
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_streak',
      uniforms: {
        uTrailScroll: { value: 0 },
        uTrailTime: { value: 0 },
      },
      vertexShader: STREAK_VERTEX,
      fragmentShader: legacy.fragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    legacy.dispose();
    return { geometry, material, renderOrder: 11 };
  }
  if (id === 'puff') {
    const legacy = createFlipbookMaterial('smoke', smokeSheet, smokeFlow);
    const geometry = baseGeometryFrom(createFlipbookGeometry(), true);
    const hulls = [];
    for (let i = 0; i < GPU_SMOKE_PROTECTED_HULL_CAP; i++) hulls.push(new THREE.Vector4());
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_puff',
      uniforms: {
        ...legacy.uniforms,
        uGpMaxSmokeScale: { value: 1e9 },
        uGpHullCount: { value: 0 },
        uGpHulls: { value: hulls },
      },
      vertexShader: PUFF_VERTEX,
      fragmentShader: legacy.fragmentShader,
      transparent: legacy.transparent,
      depthWrite: legacy.depthWrite,
      depthTest: legacy.depthTest,
      blending: legacy.blending,
      side: legacy.side,
      toneMapped: legacy.toneMapped,
    });
    material.userData.spacefaceTransientTechnique = 'authored-flipbook';
    legacy.dispose();
    return { geometry, material, renderOrder: 11 };
  }
  const spark = id === 'spark';
  const source = createFlipbookGeometry();
  // Ember is a round halo (radial fade); spark is a stretched streak and keeps its quad —
  // an octagon would visibly clip the streak sides near its head.
  const geometry = baseGeometryFrom(source, !spark);
  source.dispose();
  const material = new THREE.ShaderMaterial({
    name: `SF_GpuPool_${id}`,
    defines: spark ? { GP_SPARK: 1 } : {},
    uniforms: spark ? {} : { uGpEmberOrange: { value: EMBER_ORANGE } },
    vertexShader: HOT_PARTICLE_VERTEX,
    fragmentShader: HOT_PARTICLE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  return { geometry, material, renderOrder: 11 };
}

function boundedCapacity(id, capacity) {
  return Math.min(FAMILY_CAPACITY[id], Math.max(1, Math.floor(capacity || 1)));
}

function createFamily(scene, id, capacity, smokeSheet, solid = null, smokeFlow = null) {
  const cap = solid ? capacity : boundedCapacity(id, capacity);
  const { geometry, material, renderOrder } = solid ?? familySpec(id, smokeSheet, smokeFlow);
  material.uniforms.uGpTime = { value: 0 };
  material.uniforms.uGpStep = { value: GPU_PARTICLE_REFERENCE_STEP };
  material.uniforms.uGpSerialCut = { value: 0 };
  material.uniforms.uGpShift = { value: new THREE.Vector2() };
  // Keep empty families out of three's render list (same rule as the sprite buckets).
  material.visible = false;
  const mesh = new THREE.InstancedMesh(geometry, material, cap);
  // The SF_VFX_*_sprite_instances name admits the family to the first-flight program compile
  // (latePipelineAdmission) exactly like the legacy sprite buckets it stands beside.
  mesh.name = `SF_VFX_gpu_${id}_sprite_instances`;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  mesh.userData.spacefaceVfxSpriteBatch = false;
  mesh.userData.spacefaceGpuParticleFamily = id;
  // Flight-only by construction: the lean draw guard (leanDrawProof, C1) may prove it once after a
  // clean draw and then draw it plainly.
  mesh.userData.sfLeanProof = true;
  return {
    ...createRecordStore(scene, `vfx-gpu-pool-${id}`, mesh, cap, STRIDE, ATTRIBUTE_NAMES),
    id,
    activeCapacity: cap,
    material,
    death: new Float64Array(cap), // absolute death time (pool clock); 0 = never used
    priority: new Float64Array(cap),
    takenAt: new Float64Array(cap).fill(-1), // the step a full family last reseated the slot
    overflowOrder: null, overflowAt: -1,
    head: 0, fadeHead: 0, priorityHead: 0, cueHead: 0, // monotone cursors per clock step, including overflow
    highWater: 0, // drawn instance count: one past the highest live (or just-written) slot
    anyHidden: false, // some record carries the draw-budget hidden flag
    spawned: 0,
  };
}

// The storage and upload every family of the pool shares, first-fit or ring: one interleaved
// record buffer, its dirty spans, and the scene's upload coordinator where there is one.
function createRecordStore(scene, ownerId, mesh, capacity, stride, names) {
  if (scene && typeof scene.add === 'function') scene.add(mesh);
  const geometry = mesh.geometry;
  const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * stride), stride, 1);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const attrs = names.map((name, k) => {
    const view = new THREE.InterleavedBufferAttribute(buffer, 4, k * 4);
    geometry.setAttribute(name, view);
    return view;
  });
  const owner = registerDynamicBufferOwner(scene, {
    id: ownerId, mesh, attributes: [{ name: 'records', attribute: buffer }],
  });
  return {
    capacity, stride, mesh, geometry, attrs, buffer, data: buffer.array, owner,
    committedCount: -1,
    dirty: createDynamicComponentSpan(buffer.array.length),
    direct: owner ? null : createRowPublisher(buffer, stride),
  };
}

/**
 * Upload the dirty rows below `limit` and set the drawn count. A first-fit family passes its
 * drawn count as the limit: a retired slot is rewritten before it shows again. A ring passes its
 * capacity, because a rewind or a raised preset cap can show an older record.
 */
function publishRecords(store, active, limit, stats = null) {
  const { owner, dirty, direct, mesh, stride } = store;
  let floats = 0;
  for (let i = 0; i < dirty.ranges.length; i++) {
    const { start, count } = dirty.ranges[i];
    const visible = Math.min(count, limit * stride - start);
    if (visible <= 0) break;
    if (owner) markDynamicBufferItems(owner, 0, start / stride, visible / stride);
    else direct.mark(start / stride, visible / stride);
    floats += visible;
  }
  if (dirty.ranges.length) resetDynamicComponentSpan(dirty);
  if (!floats && store.committedCount === active && mesh.count === active) return;
  store.committedCount = active;
  if (owner) commitDynamicBufferOwner(owner, active);
  else {
    mesh.count = active;
    if (floats) direct.flush();
  }
  if (floats && stats) {
    stats.uploads++;
    stats.uploadFloats += floats;
  }
}

function disposeRecordStore(store, material) {
  // Releasing an owner can throw mid-publication; the coordinator then still owns its callback,
  // and one failed release must not strand the other families' GL resources.
  try { store.owner?.release?.(); } catch (_) { /* coordinator keeps the stale callback */ }
  store.owner = null;
  store.mesh.parent?.remove(store.mesh);
  store.mesh.dispose?.();
  store.geometry.dispose();
  material.dispose();
}

// Keep first-fit births together, but don't upload a whole family when a distant
// expiring slot also changes. The scene coordinator's gap and span limits apply.
function markDirty(family, slot, count = 1) {
  markDynamicComponentRange(family.dirty, slot * family.stride, count * family.stride);
}

function trimHighWater(family, now) {
  // Retired records at the top stop being drawn: the instance count follows the live peak.
  const death = family.death;
  let top = family.highWater;
  while (top > 0 && death[top - 1] <= now) top--;
  family.highWater = top;
}

/**
 * First fit: the lowest dead slot. Records only retire when the clock moves (advance rewinds
 * `head` to 0 then), so between two moves the forward scan from `head` is exact, and a slot past
 * the high-water mark is only ever taken at the mark itself (every slot above it is dead). Live
 * records stay packed at the bottom and the drawn count tracks how many are alive, not how many
 * slots the family has. A full family starts fading its oldest record and queues the replacement.
 */
function allocate(family, now) {
  const cap = family.activeCapacity;
  const death = family.death;
  for (let slot = family.head; slot < cap; slot++) {
    if (death[slot] <= now) {
      family.head = slot + 1;
      return slot;
    }
  }
  family.head = cap;
  return -1;
}

/**
 * Create the pool. `scene` may be any Object3D; the dynamic-buffer coordinator is used when the
 * scene has one, otherwise uploads fall back to attribute update ranges.
 */
export function createGpuParticlePool(scene, {
  shardCapacity = FAMILY_CAPACITY.shard,
  streakCapacity = FAMILY_CAPACITY.streak,
  puffCapacity = FAMILY_CAPACITY.puff,
  smokeSheet = null, smokeFlow = null,
  coverBudget = 0,
  fragments = false, fragmentCapacity = POOL_CAPS.debris.cap,
} = {}) {
  const families = {
    shard: createFamily(scene, 'shard', shardCapacity, smokeSheet),
    streak: createFamily(scene, 'streak', streakCapacity, smokeSheet),
    puff: puffCapacity > 0 && smokeSheet ? createFamily(scene, 'puff', puffCapacity, smokeSheet, null, smokeFlow) : null,
    spark: createFamily(scene, 'spark', FAMILY_CAPACITY.spark),
    ember: createFamily(scene, 'ember', FAMILY_CAPACITY.ember),
  };
  const pool = new GpuParticlePool(scene, families, { coverBudget });
  if (fragments) {
    pool.fragments = new FragmentBursts(pool, (id, cap, spec) => {
      const family = families[id] = createFamily(scene, id, Math.min(cap, fragmentCapacity), null, spec);
      pool._familyList.push(family);
      return family;
    }, GP_COMMON);
  }
  return pool;
}

export class GpuParticlePool {
  constructor(scene, families, { coverBudget = 0 } = {}) {
    this.scene = scene;
    this.families = families;
    this._familyList = Object.values(families).filter(Boolean);
    const floorUniform = { value: new THREE.Vector2() };
    families.spark.material.uniforms.uGpFloor = floorUniform;
    families.ember.material.uniforms.uGpFloor = floorUniform;
    if (scene) {
      scenePools.set(scene, this);
      this.setFloorPlane(sceneFloors.get(scene) ?? null);
    }
    this._poolOwner = { count: () => this._liveCount(), evictOldest: () => this._retireOldest() };
    if (scene) registerPool('particles', this._poolOwner, scene);
    this.clock = 0; // owner effects clock, seconds
    this.epoch = 0; // stored times are clock - epoch
    this.shiftX = 0;
    this.shiftZ = 0;
    this._pendingSpawns = [];
    this._freeSpawns = []; // waiting-birth records, reused
    this._drainingSpawns = false;
    this._queuedAge = 0;
    this.spawnSerial = 0; // spawns since the clock last moved
    this.serialCut = 0; // spawns before the last held (dt 0) advance; 0 after a moving one
    this.clockMoved = false; // the last advance moved the clock
    this.stats = { spawns: 0, dropped: 0, uploads: 0, uploadFloats: 0, budgetHidden: 0, coverDropped: 0, coverClamped: 0 };
    // Cover ledger (see header). It enforces nothing until the owner sets a budget AND a
    // per-frame camera scale. Each luminous family owns a fixed block of reservation slots.
    this.ledger = coverLedgerForScene(scene);
    let slots = 0;
    for (const family of this._familyList) { family.coverBase = slots; slots += FAMILY_CAPACITY[family.id]; }
    this._coverFamily = new Uint8Array(slots);
    this._familyList.forEach((f, i) => this._coverFamily.fill(i, f.coverBase, f.coverBase + FAMILY_CAPACITY[f.id]));
    this.cover = new CoverReservations(this.ledger, slots);
    this._coverView = this.ledger.viewSerial;
    this.setCoverBudget(coverBudget);
    // Three calls this with the real camera and raster as a family draws. Nothing is read back.
    const observe = (renderer, _scene, camera) => this.ledger.observe(renderer, camera);
    for (const family of this._familyList) family.mesh.onBeforeRender = observe;
  }

  get coverBudget() { return this.ledger.budget; }

  /** Set the preset cover budget (view areas; 0 disables the ledger). */
  setCoverBudget(budget) { this.ledger.setBudget(budget); }

  /** Once per displayed frame, from the owner: take this view and re-place held cover if it moved. */
  setCoverFrame(pixelsPerWorldUnit, scenePixels) {
    this.ledger.beginFrame(pixelsPerWorldUnit, scenePixels);
    if (this._coverView === this.ledger.viewSerial) return;
    this._coverView = this.ledger.viewSerial;
    const { heads, next } = this.cover;
    for (let b = 0; b < heads.length; b++) {
      for (let id = heads[b]; id >= 0; id = next[id]) {
        this._projectRecord(id);
        this.cover.reseat(id);
      }
    }
  }

  /** Live cover held by this pool, in view areas. */
  coverTotal() {
    this.cover.expire(this.clock);
    return Math.max(0, this.cover.total);
  }

  /** Project one birth: peak size over its life, with the stretch its vertex stage applies. */
  _projectCover(id, x, y, z, vx, vy, vz, size0, size1, axis, stretch) {
    const ledger = this.ledger;
    const start = Math.max(0, Number(size0) || 0);
    const peak = Math.max(start, Number(size1) || 0);
    if (id === 'puff' || id === 'ember') {
      const extent = id === 'ember' ? peak
        : Math.min(peak * 1.3, this.families.puff.material.uniforms.uGpMaxSmokeScale.value);
      return ledger.project(x, y, z, 0, 0, 0, extent * OCTAGON_RADIUS, extent * extent * OCTAGON_AREA);
    }
    let dx = Math.cos(axis), dy = 0, dz = Math.sin(axis);
    let length = Math.abs(Number(stretch) || 0), width = peak, fill = 1, back = 0.5;
    if (id === 'shard') fill = SHARD_FILL;
    else if (id === 'streak') {
      width = start * 0.42; length *= start; back = 0;
      if (size1) {
        dy = size1; // streaks reuse end-size for unit axis Y
        const flat = Math.sqrt(Math.max(0, 1 - dy * dy));
        dx *= flat; dz *= flat;
      }
    }
    else {
      const speed = Math.hypot(vx, vy, vz);
      length = Math.max(0.65, Math.min(5, speed * 0.035));
      if (speed > 0.001) { dx = vx / speed; dy = vy / speed; dz = vz / speed; }
    }
    const half = length / 2, shift = -length * back; // shards and sparks trail behind their head
    return ledger.project(x + dx * shift, y + dy * shift, z + dz * shift,
      dx * half, dy * half, dz * half, width / 2, length * width * fill);
  }

  /** Project a live record where it has flown to. Only a moved view asks for this. */
  _projectRecord(id) {
    const family = this._familyList[this._coverFamily[id]];
    const d = family.data, o = (id - family.coverBase) * STRIDE;
    const age = Math.max(0, this._relativeNow() - d[o + 3]), drag = d[o + 11];
    const { s, ss } = dampedSeries(drag, age);
    const h = GPU_PARTICLE_REFERENCE_STEP;
    const x = d[o] + h * (d[o + 4] * s + d[o + 8] * h * ss) + this.shiftX;
    const z = d[o + 2] + h * (d[o + 6] * s + d[o + 10] * h * ss) + this.shiftZ;
    const y = family.id === 'streak' || family.id === 'puff' ? d[o + 1] + age * d[o + 5] : d[o + 1];
    this._projectCover(family.id, x, y, z, d[o + 4], d[o + 5], d[o + 6],
      d[o + 12], d[o + 13], d[o + 14], d[o + 15]);
  }

  /**
   * Spawn-time cover gate (no allocation): 1 = admit as authored, GPU_PARTICLE_COVER_CLAMP
   * = admit with size0 shrunk once, -1 = drop. It only asks; _write makes the single charge.
   */
  _coverFactor(id, x, y, z, vx, vy, vz, size0, size1, axis, stretch, priority) {
    const ledger = this.ledger;
    // advance() expires reservations before births. _claim never changes this footprint,
    // so _write can reserve the admitted projection directly, even for a clamped birth.
    this._projectCover(id, x, y, z, vx, vy, vz, size0, size1, axis, stretch);
    if (!ledger.active) return 1;
    const lane = id === 'puff' ? vfxCoverLane(VFX_COVER_LANE.RESIDUAL, priority)
      : id === 'streak' && priority >= STREAK_CUE_PRIORITY ? VFX_COVER_LANE.FORCE
        : vfxCoverLane(VFX_COVER_LANE.MATERIAL, priority);
    if (ledger.admits(lane)) return 1;
    // Shrinking only helps where size0 is the peak. A billow is drawn as authored or not at all.
    if (id === 'streak' || (id === 'shard' && size0 > size1)) {
      const small = size0 * GPU_PARTICLE_COVER_CLAMP;
      this._projectCover(id, x, y, z, vx, vy, vz, small, size1, axis, stretch);
      if (ledger.admits(lane)) return GPU_PARTICLE_COVER_CLAMP;
    }
    this.stats.coverDropped++;
    this.stats.dropped++;
    return -1;
  }

  _releaseFamilyCover(family) {
    if (!(family.coverBase >= 0) || this.cover.count === 0) return;
    for (let slot = 0; slot < family.capacity; slot++) this.cover.release(family.coverBase + slot);
  }

  familyList() {
    return this._familyList;
  }

  meshes() {
    return this.familyList().map((family) => family.mesh);
  }

  /** Advance the effects clock by the step the legacy integrators would have applied. */
  advance(dt) {
    if (dt > 0) {
      this.clock += dt;
      this.clockMoved = true;
      // Every record spawned so far is now older than 0; only later spawns sit at age 0.
      this.spawnSerial = 0;
      this.serialCut = 0;
      // Records retire only here, so first fit rescans from the bottom once per move.
      const list = this._familyList; // indexed: a for..of here is an iterator a frame
      for (let i = 0; i < list.length; i++) list[i].head = list[i].fadeHead = list[i].priorityHead = list[i].cueHead = 0;
      this.cover.expire(this.clock);
      this._drainSpawns();
    } else {
      // A held step still counts as the step that draws everything spawned before it.
      this.clockMoved = false;
      this.serialCut = this.spawnSerial;
    }
    return this.clock;
  }

  _relativeNow() {
    return this.clock - this.epoch;
  }

  _write(family, slot, x, y, z, vx, vy, vz, ax, ay, az, drag, life,
    size0, size1, axis, stretch, r0, g0, b0, op0, r1, g1, b1, op1, seed, aspect) {
    const o = slot * STRIDE;
    const d = family.data;
    // Positions are stored against the shift accumulated so far, so a later rebase moves them.
    d[o] = x - this.shiftX; d[o + 1] = y; d[o + 2] = z - this.shiftZ; d[o + 3] = this._relativeNow() - this._queuedAge;
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = ax; d[o + 9] = ay; d[o + 10] = az; d[o + 11] = drag;
    d[o + 12] = size0; d[o + 13] = size1; d[o + 14] = axis; d[o + 15] = stretch;
    d[o + 16] = r0; d[o + 17] = g0; d[o + 18] = b0; d[o + 19] = op0;
    d[o + 20] = r1; d[o + 21] = g1; d[o + 22] = b1; d[o + 23] = op1;
    d[o + 24] = seed; d[o + 25] = aspect; d[o + HIDDEN] = 0; d[o + SERIAL] = this.spawnSerial;
    d[o + 28] = -10000;
    if (this.spawnSerial < SERIAL_LIMIT) this.spawnSerial++;
    family.death[slot] = this.clock + Math.max(0, life - this._queuedAge);
    // The one cover charge for this birth. Reusing a live slot releases the old record's first.
    // Solid wreckage is opaque and has no block.
    if (family.coverBase >= 0) {
      // Sparks and embers bypass _coverFactor, but still contribute to held cover.
      if (family.id === 'spark' || family.id === 'ember') {
        this._projectCover(family.id, x, y, z, vx, vy, vz, size0, size1, axis, stretch);
      }
      this.cover.reserve(family.coverBase + slot, family.death[slot], this.clock);
    }
    if (slot + 1 > family.highWater) family.highWater = slot + 1;
    markDirty(family, slot);
    family.spawned++;
    this.stats.spawns++;
    this.hallShafts?.charge(family.id, x, y, z);
  }

  _liveCount() {
    let count = 0;
    for (const family of this._familyList) {
      if (family.solidIndex != null) continue;
      for (let i = 0; i < family.highWater; i++) if (family.death[i] > this.clock) count++;
    }
    return count;
  }

  _retireOldest() {
    let chosen = null, slot = -1, oldest = Infinity;
    for (const family of this._familyList) {
      if (family.solidIndex != null) continue;
      for (let i = 0; i < family.highWater; i++) {
        const o = i * STRIDE;
        if (family.priority[i] >= 1
          || family.death[i] <= this.clock || family.data[o + 28] > -9999) continue;
        if (family.data[o + 3] < oldest) { oldest = family.data[o + 3]; chosen = family; slot = i; }
      }
    }
    return chosen ? this._fade(chosen, slot) : false;
  }

  _fade(chosen, slot) {
    const o = slot * STRIDE;
    chosen.data[o + 28] = this._relativeNow();
    chosen.death[slot] = Math.min(chosen.death[slot], this.clock + 0.2);
    if (chosen.coverBase >= 0) this.cover.reschedule(chosen.coverBase + slot, chosen.death[slot], this.clock);
    markDirty(chosen, slot);
    return true;
  }

  _queueSpawn(method, family, args, life, priority = 0) {
    if (!family || this._drainingSpawns || family.owner?.invalid || family.owner?.disposed) return;
    const hero = priority >= 1 || (family.id === 'streak' && priority >= .9);
    const queue = this._pendingSpawns;
    let row = null;
    if (queue.length >= PENDING_LIMIT) {
      let victim = 0;
      while (victim < queue.length && queue[victim].hero) victim++;
      this.stats.dropped++;
      if (victim === queue.length) {
        if (!hero) return;
        victim = 0;
      }
      // Not copyWithin: on an array of objects it moves them one at a time, milliseconds in a full fight.
      // The victim is nearly always the head, which shift drops without moving or allocating anything.
      row = victim === 0 ? queue.shift() : queue.splice(victim, 1)[0];
    }
    row ||= this._freeSpawns.pop() || { args: [] };
    row.method = method; row.family = family; row.queuedAt = this.clock; row.life = life; row.hero = hero;
    row.args.length = args.length;
    for (let i = 0; i < args.length; i++) row.args[i] = args[i];
    queue.push(row);
  }

  _drainSpawns() {
    const queue = this._pendingSpawns;
    if (!queue.length) return;
    this._drainingSpawns = true;
    let kept = 0;
    try {
      // Stable compaction. The per-family first-fit cursor only advances, so
      // a full family is examined once even during a large chain reaction.
      for (let i = 0; i < queue.length; i++) {
        const pending = queue[i];
        const age = Math.max(0, this.clock - pending.queuedAt);
        if (age >= pending.life) { this.stats.dropped++; this._freeSpawns.push(pending); continue; }
        const family = pending.family;
        while (family.head < family.activeCapacity && family.death[family.head] > this.clock) family.head++;
        if (family.head >= family.activeCapacity
          || (family.solidIndex != null && this.fragments.count() >= POOL_CAPS.debris.cap)) {
          queue[kept++] = pending;
          continue;
        }
        // All five families inherit the actual impact clock, including the
        // cover expiry. A delayed streak must never replay a shot as new.
        this._queuedAge = age;
        this[pending.method](...pending.args);
        this._freeSpawns.push(pending);
      }
      queue.length = kept;
    } finally {
      this._queuedAge = 0;
      this._drainingSpawns = false;
    }
  }

  _claim(family, priority, allowOverflow = true) {
    if (!family || family.owner?.invalid || family.owner?.disposed) return -1;
    if (family.owner) assertDynamicBufferOwnerWritable(family.owner);
    const p = Number.isFinite(priority) ? priority : DEFAULT_PRIORITY;
    let slot = allocate(family, this.clock);
    if (slot < 0 && !allowOverflow) return -1;
    if (slot < 0) {
      // Maximum-priority danger lines can immediately reclaim
      // even a fading decoration. A break never cuts a warning's authored life.
      // Each pass visits each slot at most once across the whole burst.
      // The thrown-body marker lasts less than a queue fade. Seat its direction
      // immediately over ambient streaks, without shortening a stronger tell.
      const cue = family.id === 'streak' && p >= 0.9 && p < 1;
      const urgent = p >= 1 || cue;
      const cursor = cue ? 'cueHead' : urgent ? 'priorityHead' : 'fadeHead';
      // A reused low slot can be the newest particle. Order only a full family
      // on its first overflow this step, then consume that order across the burst.
      if (family.overflowAt !== this.clock) {
        family.overflowAt = this.clock;
        const order = family.overflowOrder ??= Array.from({ length: family.activeCapacity }, (_, i) => i);
        const d = family.data, q = family.priority;
        // Least important first, oldest first among equals.
        order.sort((a, b) => q[a] - q[b] || d[a * STRIDE + 3] - d[b * STRIDE + 3]
          || d[a * STRIDE + SERIAL] - d[b * STRIDE + SERIAL]);
      }
      while (family[cursor] < family.activeCapacity) {
        const i = family.overflowOrder[family[cursor]++];
        if (family.priority[i] >= 1 || (family.id === 'streak' && family.priority[i] > p)) continue;
        // The three cursors walk one order: never take what was born into a full family this step.
        if (family.takenAt[i] === this.clock) continue;
        // Something that matters more is born this step, even over a record that is already fading.
        if (urgent || p > family.priority[i] || (p >= MATTERS_PRIORITY && p === family.priority[i])) { slot = i; break; }
        if (family.data[i * STRIDE + 28] > -9999) continue;
        // Never retire what matters more than the newcomer: it waits for a natural death.
        if (p < family.priority[i]) { family[cursor]--; break; }
        this._fade(family, i);
        break;
      }
      // Every lesser record may have been reseated this step: what matters still beats what matters less.
      if (slot < 0 && p >= MATTERS_PRIORITY) slot = lowestBelow(family, p);
      if (slot < 0) return -1;
      family.takenAt[slot] = this.clock;
    }
    family.priority[slot] = p;
    return slot;
  }

  spawnFragment(family, type, x, y, z, vx, vy, vz, size, life, angle, yaw, seed, spin) {
    const deck = this.fragments;
    if (deck.count() >= POOL_CAPS.debris.cap) {
      deck.evictOldest();
      this._queueSpawn('spawnFragment', family, arguments, life);
      return -1;
    }
    const slot = this._claim(family, 0);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, 0.38, life,
      size, type.family === 'stone' || type.family === 'ice' ? 1 : 0, angle, yaw, type.r, type.g, type.b, 1, 0.84, 0.86, 0.92, 1, seed, spin);
    deck.order[deck.length++] = (family.solidIndex << 16) | slot;
    return slot;
  }

  /** One shard particle (the legacy _spawnParticle record, frame-local coordinates). */
  spawnShard(x, y, z, vx, vy, vz, life, size0, size1, r0, g0, b0, r1, g1, b1,
    drag, trailAxis, trailStretch, seed, priority) {
    const factor = this._coverFactor('shard', x, y, z, vx, vy, vz, size0, size1, trailAxis, trailStretch, priority);
    if (factor < 0) return -1;
    const family = this.families.shard;
    const slot = this._claim(family, priority);
    if (slot < 0) { this._queueSpawn('spawnShard', family, arguments, life, priority); return -1; }
    const start = size0 * factor;
    this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, drag, life,
      start, size1, trailAxis, trailStretch, r0, g0, b0, 1, r1, g1, b1, 1, seed, 1);
    if (factor < 1) this.stats.coverClamped++;
    return slot;
  }

  /** One trail streak (legacy _spawnProjectileTrailStreak/_spawnTrailStreak record). */
  spawnStreak(x, y, z, vx, vz, life, baseSize, stretch, axisAngle, r, g, b, op0, priority, vy = 0, axisY = 0, queue = true) {
    const factor = this._coverFactor('streak', x, y, z, vx, vy, vz, baseSize, axisY, axisAngle, stretch, priority);
    if (factor < 0) return -1;
    const family = this.families.streak;
    const slot = this._claim(family, priority, queue);
    if (slot < 0) { if (queue) this._queueSpawn('spawnStreak', family, arguments, life, priority); return -1; }
    const size = baseSize * factor;
    this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, 0, life,
      size, axisY, axisAngle, stretch, r, g, b, op0, r, g, b, op0, 0, 1);
    if (factor < 1) this.stats.coverClamped++;
    return slot;
  }

  /** One flipbook smoke puff (legacy SPR_PUFF sprite record). */
  spawnPuff(x, y, z, vx, vz, life, size0, size1, op0, op1, r, g, b, roll, seed, aspect, priority, vy = 0) {
    if (!this.families.puff || this._coverFactor('puff', x, y, z, vx, vy, vz, size0, size1, 0, 0, priority) < 0) return -1;
    const family = this.families.puff;
    const slot = this._claim(family, priority);
    if (slot < 0) { this._queueSpawn('spawnPuff', family, arguments, life, priority); return -1; }
    this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, 0, life,
      size0, size1, roll, 0, r, g, b, op0, r, g, b, op1, seed, aspect);
    return slot;
  }

  /** Set the render-space deck height, or clear it when leaving the hall. */
  setFloorPlane(y) {
    this.families.spark.material.uniforms.uGpFloor.value.set(y ?? 0, y === null ? 0 : 1);
  }

  /** One impact spark. Pass hash32(eventId, index) as the per-particle seed. */
  spawnSpark(x, y, z, vx, vy, vz, seed, intensity = 1, ion = false) {
    const jitter = (Math.imul(seed, 0x9e3779b1) >>> 0) / 0x100000000;
    const life = ion ? 0.095 + jitter * 0.105 : 0.25 + jitter * 0.45;
    const width = (ion ? 0.54 : 0.18) + jitter * 0.14;
    const family = this.families.spark;
    // Hit sparks and embers are all one rank: a full family gives up its oldest to the newest.
    const slot = this._claim(family, MATTERS_PRIORITY);
    if (slot < 0) { this._queueSpawn('spawnSpark', family, arguments, life); return -1; }
    // Ionisation decays in flight. Only physical chips fall and rebound.
    const start = ion ? ION_START : SPARK_START, end = ion ? ION_END : SPARK_END;
    this._write(family, slot, x, y, z, vx, vy, vz, 0, ion ? 0 : -SPARK_GRAVITY, 0, SPARK_DRAG, life,
      width, width, 0, 0, start.r * intensity, start.g * intensity, start.b * intensity, 1,
      end.r, end.g, end.b, 0, jitter, 1);
    return slot;
  }

  /** One cooling ember, including a grain of slag. Pass hash32(eventId, index) as its seed. */
  spawnEmber(x, y, z, vx, vy, vz, seed) {
    const jitter = (Math.imul(seed, 0x9e3779b1) >>> 0) / 0x100000000;
    const life = 0.8 + jitter * 1.6;
    const size = 0.24 + jitter * 0.32;
    const family = this.families.ember;
    const slot = this._claim(family, MATTERS_PRIORITY);
    if (slot < 0) { this._queueSpawn('spawnEmber', family, arguments, life); return -1; }
    this._write(family, slot, x, y, z, vx, vy, vz, 0, -EMBER_GRAVITY, 0, 0, life,
      size, size * 0.35, 0, 0, EMBER_START.r, EMBER_START.g, EMBER_START.b, 1,
      EMBER_END.r, EMBER_END.g, EMBER_END.b, 0, jitter, 1);
    return slot;
  }

  hasPuffFamily() { return !!this.families.puff; }

  _hullMirror() {
    const family = this.families.puff;
    const out = this._hullScratch || (this._hullScratch = new Float32Array(GPU_SMOKE_PROTECTED_HULL_CAP * 4));
    const hulls = family.material.uniforms.uGpHulls.value;
    for (let i = 0; i < hulls.length; i++) {
      out[i * 4] = hulls[i].x; out[i * 4 + 1] = hulls[i].y; out[i * 4 + 2] = hulls[i].z; out[i * 4 + 3] = 0;
    }
    return out;
  }

  /** Live records per family (diagnostics; scans up to the high-water mark). */
  liveCount(id = 'shard') {
    const family = this.families[id];
    if (!family) return 0;
    let live = 0;
    for (let i = 0; i < family.highWater; i++) if (family.death[i] > this.clock) live++;
    return live;
  }

  /** Puff-family per-frame inputs: protected hull discs and the budget smoke-scale ceiling. */
  setSmokeProtection(hulls, maxSmokeScale = Infinity) {
    const family = this.families.puff;
    if (!family) return;
    const u = family.material.uniforms;
    let n = 0;
    if (hulls) {
      for (let i = 0; i < hulls.length && n < GPU_SMOKE_PROTECTED_HULL_CAP; i++) {
        const hull = hulls[i];
        if (!hull || !hull.pos) continue;
        u.uGpHulls.value[n].set(hull.pos.x || 0, hull.pos.z || 0, Number(hull.radius) || 2, 0);
        n++;
      }
    }
    u.uGpHullCount.value = n;
    u.uGpMaxSmokeScale.value = Number.isFinite(maxSmokeScale) ? maxSmokeScale : 1e9;
  }

  /**
   * Once a drawn view places the cover ledger, a puff's birth reservation is its only admission:
   * this clears any hidden flag and passes the running area through. Until then (the first frames
   * of a scene) the older rule below stands in.
   *
   * Integrated-GPU sprite budget (VFX_BUDGET) on the puff family. It limits what DRAWS, never what
   * is alive: the legacy smoke pass kept every puff integrating and only dropped its write, so
   * missile and wound smoke keep their full life here too. Puffs that draw this frame are visited
   * far to near (the legacy smoke write order) and charged with the legacy rule: past `cap` drawn,
   * or from the fifth on once the running area would pass `maxArea`, a puff is hidden this frame.
   * The hidden flag is one record float, uploaded only when it flips. `budget` null (budget off)
   * clears every flag. Budget fields: cam {x, y, z, k} (k = 1 / (2 tan(fov/2)), 0 = flat charge),
   * cap, maxArea, maxSmokeScale, index (puffs already drawn), area (overdraw already charged).
   * Returns { area, index, hidden }: the running overdraw area and drawn index after the puffs.
   */
  applyPuffDrawBudget(budget) {
    const out = this._budgetOut || (this._budgetOut = { area: 0, index: 0, hidden: 0 });
    out.area = budget ? budget.area || 0 : 0;
    out.index = budget ? budget.index || 0 : 0;
    out.hidden = 0;
    const family = this.families.puff;
    if (!family) return out;
    const d = family.data;
    const top = family.highWater;
    if (!budget || this.ledger.enforcing) {
      if (family.anyHidden) {
        for (let i = 0; i < top; i++) {
          if (d[i * STRIDE + HIDDEN] !== 0) { d[i * STRIDE + HIDDEN] = 0; markDirty(family, i); }
        }
        family.anyHidden = false;
      }
      return out;
    }
    if (!this._budgetOrder || this._budgetOrder.slots.length < family.capacity) {
      this._budgetOrder = new PuffOrder(family.capacity);
      this._budgetPos = new Float64Array(family.capacity * 3);
    }
    const smoke = this._budgetOrder;
    const pos = this._budgetPos;
    const time = Math.fround(this.clock - this.epoch);
    const cut = this.serialCut;
    const cam = budget.cam;
    const camX = cam ? cam.x : 0;
    const camY = cam ? cam.y : 0;
    const camZ = cam ? cam.z : 0;
    let n = 0;
    for (let i = 0; i < top; i++) {
      const o = i * STRIDE;
      const age = time - d[o + 3];
      // Only puffs the vertex stage would draw this frame are charged (same test as PUFF_VERTEX).
      if (!(age > 0 || (age === 0 && d[o + SERIAL] < cut)) || age >= d[o + 7]) continue;
      // Puffs carry no drag or acceleration: the closed form is p0 + v age.
      const x = d[o] + d[o + 4] * age + this.shiftX;
      const y = d[o + 1] + d[o + 5] * age;
      const z = d[o + 2] + d[o + 6] * age + this.shiftZ;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      smoke.add(n++, i, x - camX, y - camY, z - camZ);
    }
    const order = smoke.sorted(n);
    const cap = Number.isFinite(budget.cap) ? budget.cap : Infinity;
    const maxArea = Number.isFinite(budget.maxArea) ? budget.maxArea : Infinity;
    const maxScale = Number.isFinite(budget.maxSmokeScale) ? budget.maxSmokeScale : Infinity;
    let area = out.area;
    let index = out.index;
    let hidden = 0;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const o = i * STRIDE;
      let hide = index >= cap;
      if (!hide) {
        const t = (time - d[o + 3]) / d[o + 7];
        const scale = d[o + 12] + (d[o + 13] - d[o + 12]) * spritePuffGrowth(t, d[o + 24]);
        const drawScale = Math.min(maxScale, Math.max(0.01, scale * 1.3));
        const charge = spriteOverdrawArea(cam, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], drawScale);
        if (index >= 4 && area + charge > maxArea) hide = true;
        else { area += charge; index++; }
      }
      const flag = hide ? 1 : 0;
      if (d[o + HIDDEN] !== flag) { d[o + HIDDEN] = flag; markDirty(family, i); }
      if (hide) { hidden++; family.anyHidden = true; }
    }
    this.stats.budgetHidden += hidden;
    out.area = area;
    out.index = index;
    out.hidden = hidden;
    return out;
  }

  /** Shared fragment uniforms (trail flow phase). */
  setTrailUniforms(time, scroll) {
    for (const id of ['shard', 'streak']) {
      const u = this.families[id].material.uniforms;
      u.uTrailTime.value = time;
      u.uTrailScroll.value = scroll;
    }
  }

  /** Origin rebase: carry every live record (legacy pools shifted each live anchor). */
  reproject(dx, dz) {
    if (!Number.isFinite(dx) || !Number.isFinite(dz) || (dx === 0 && dz === 0)) return;
    this.shiftX += dx;
    this.shiftZ += dz;
    this.ledger.rebase(dx, dz); // one owner moves the shared view; held cells stay where they are
    for (const pending of this._pendingSpawns) {
      // A fragment's arguments lead with its family and type.
      const at = pending.method === 'spawnFragment' ? 2 : 0;
      pending.args[at] += dx; pending.args[at + 2] += dz;
    }
    // Keep the accumulated shift small: fold it into the stored records when it grows.
    if (Math.abs(this.shiftX) > 4096 || Math.abs(this.shiftZ) > 4096) this._foldShift();
  }

  _foldShift() {
    for (const family of this.familyList()) {
      const d = family.data;
      for (let i = 0; i < family.highWater; i++) {
        d[i * STRIDE] += this.shiftX;
        d[i * STRIDE + 2] += this.shiftZ;
      }
      if (family.highWater) markDirty(family, 0, family.highWater);
    }
    this.shiftX = 0;
    this.shiftZ = 0;
  }

  _rebaseEpoch() {
    const delta = this.clock - this.epoch;
    const now32 = Math.fround(delta);
    for (const family of this.familyList()) {
      const d = family.data;
      for (let i = 0; i < family.highWater; i++) {
        // A record stamped with the current time stays at exactly age 0 (the float32 stamp and
        // the double delta differ in their low bits).
        const o = i * STRIDE + 3;
        d[o] = d[o] === now32 ? 0 : d[o] - delta;
        if (d[o + 25] > -9999) d[o + 25] -= delta;
      }
      if (family.highWater) markDirty(family, 0, family.highWater);
    }
    this.epoch = this.clock;
  }

  /** Drop every record now (new world / transient clear), or only the named families. */
  clear(ids = null) {
    if (!ids) this._pendingSpawns.length = 0;
    else this._pendingSpawns = this._pendingSpawns.filter((pending) => !ids.includes(pending.family.id));
    if (!ids) this.cover.clear();
    for (const family of this.familyList()) {
      if (ids && !ids.includes(family.id)) continue;
      this._releaseFamilyCover(family);
      family.death.fill(0);
      family.head = family.fadeHead = family.priorityHead = family.cueHead = 0;
      family.overflowAt = -1;
      family.anyHidden = false;
      family.highWater = 0;
      resetDynamicComponentSpan(family.dirty);
      // Slots at or above the high-water mark are never drawn, and every slot below it is
      // rewritten before the mark passes it again, so the stale records need no upload.
      this._commitFamily(family, this.clock - this.epoch);
    }
    this.fragments?.reset();
  }

  /**
   * Particle-quality migration: new capacity, live records packed to the bottom of it. A
   * downgrade below the live count is an admission event, as in legacy _syncParticleQuality: the
   * strongest residents stay and, among equals, the newest; the kept records keep their order.
   */
  resize(id, capacity) {
    const family = this.families[id];
    if (family?.solidIndex != null) return false;
    if (!family) return false;
    const cap = boundedCapacity(id, capacity);
    if (cap === family.capacity) return false;
    const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE, 1);
    buffer.setUsage(THREE.DynamicDrawUsage);
    const now = this.clock;
    const src = family.data;
    let live = [];
    for (let slot = 0; slot < family.highWater; slot++) if (family.death[slot] > now) live.push(slot);
    if (live.length > cap) {
      const p = family.priority;
      live.sort((a, b) => p[b] - p[a]
        || src[b * STRIDE + 3] - src[a * STRIDE + 3]
        || src[b * STRIDE + SERIAL] - src[a * STRIDE + SERIAL]);
      live = live.slice(0, cap).sort((a, b) => a - b);
    }
    const keep = live.length;
    const death = new Float64Array(cap);
    const priority = new Float64Array(cap);
    for (let k = 0; k < keep; k++) {
      const slot = live[k];
      buffer.array.set(src.subarray(slot * STRIDE, (slot + 1) * STRIDE), k * STRIDE);
      death[k] = family.death[slot];
      priority[k] = family.priority[slot];
    }
    // A fresh geometry carries the new records; the old one is disposed so its GL buffers (the
    // old record buffer included) are freed now.
    const oldGeometry = family.geometry;
    const geometry = baseGeometryFrom(oldGeometry, family.id === 'puff' || family.id === 'ember');
    for (let k = 0; k < ATTRIBUTE_NAMES.length; k++) {
      geometry.setAttribute(ATTRIBUTE_NAMES[k], new THREE.InterleavedBufferAttribute(buffer, 4, k * 4));
    }
    this._releaseFamilyCover(family);
    if (family.owner) family.owner.release?.();
    family.mesh.count = 0;
    family.committedCount = -1;
    // InstancedMesh.dispose() frees the old instanceMatrix buffer and the mesh's binding states;
    // the renderer re-registers the mesh on its next draw.
    family.mesh.dispose();
    family.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16);
    family.mesh.geometry = geometry;
    oldGeometry.dispose();
    family.geometry = geometry;
    family.owner = registerDynamicBufferOwner(this.scene, {
      id: `vfx-gpu-pool-${id}`,
      mesh: family.mesh,
      attributes: [{ name: 'records', attribute: buffer }],
    });
    family.buffer = buffer;
    family.data = buffer.array;
    family.death = death;
    family.priority = priority;
    family.overflowOrder = null;
    family.overflowAt = -1;
    family.activeCapacity = cap;
    family.capacity = cap;
    family.head = family.fadeHead = family.priorityHead = family.cueHead = 0;
    family.evict = 0;
    family.highWater = keep;
    family.dirty = createDynamicComponentSpan(buffer.array.length);
    family.direct = family.owner ? null : createRowPublisher(buffer, STRIDE);
    if (keep) markDirty(family, 0, keep);
    // The kept records hold their cover again under their new slots.
    for (let slot = 0; slot < keep; slot++) {
      this._projectRecord(family.coverBase + slot);
      this.cover.reserve(family.coverBase + slot, death[slot], now);
    }
    return true;
  }

  /**
   * Once per frame: set the clock uniforms and upload the slots written since the last commit
   * (bounded ranges per family). Retired records at the top of a family stop being drawn, so its
   * instance count follows the live peak; an all-dead family publishes an empty draw.
   */
  commit() {
    const now = this.clock;
    let anyLive = false;
    const list = this._familyList;
    for (let i = 0; i < list.length; i++) {
      const family = list[i];
      trimHighWater(family, now);
      if (family.highWater > 0) anyLive = true;
    }
    if (!anyLive) this.epoch = this.clock;
    // Never on a held frame: records stamped this instant must stay at exactly age 0.
    else if (this.clockMoved && this.clock - this.epoch > EPOCH_REBASE_S) this._rebaseEpoch();
    const rel = this.clock - this.epoch;
    for (let i = 0; i < list.length; i++) this._commitFamily(list[i], rel);
  }

  _commitFamily(family, rel) {
    if (family.owner?.invalid || family.owner?.disposed) {
      // A lost upload owner never draws again, so it may not keep holding the view's budget.
      this._releaseFamilyCover(family);
      family.mesh.count = 0;
      family.material.visible = false;
      return;
    }
    const u = family.material.uniforms;
    u.uGpTime.value = rel;
    u.uGpSerialCut.value = this.serialCut;
    u.uGpShift.value.set(this.shiftX, this.shiftZ);
    const active = family.highWater;
    family.material.visible = active > 0;
    publishRecords(family, active, active, this.stats);
  }

  dispose() {
    this._pendingSpawns.length = 0;
    this.cover.clear();
    this.ledger.forgetView();
    this.fragments?.dispose();
    if (this.scene) unregisterPool('particles', this._poolOwner, this.scene);
    if (scenePools.get(this.scene) === this) scenePools.delete(this.scene);
    const list = this.familyList();
    for (let i = 0; i < list.length; i++) disposeRecordStore(list[i], list[i].material);
  }

  /**
   * JS mirror of the vertex stages for one record at the current clock (tests and diagnostics).
   * Returns null for a slot that draws nothing this frame.
   */
  evaluate(id, slot, out = {}) {
    const family = this.families[id];
    if (!family || slot < 0 || slot >= family.highWater) return null;
    // uGpTime is a float32 uniform: mirror its rounding so age 0 compares exactly as on the GPU.
    const hulls = id === 'puff' ? this._hullMirror() : null;
    const u = family.material.uniforms;
    const floor = u.uGpFloor?.value;
    return evaluateGpuRecord(id, family.data, slot, Math.fround(this.clock - this.epoch),
      this.shiftX, this.shiftZ, out, hulls, hulls ? u.uGpHullCount.value : 0,
      id === 'puff' ? u.uGpMaxSmokeScale.value : Infinity, this.serialCut,
      floor?.y ? Math.fround(floor.x) : null);
  }
}

const _axis = { p: 0, v: 0 };

function evaluateHotVertical(id, data, o, drag, age, floorY, out) {
  const spark = id === 'spark';
  const ay = floorY === null ? (spark ? 0 : EMBER_BUOYANCY) : data[o + 9];
  const y = floorY === null ? data[o + 1] : Math.max(data[o + 1], floorY);
  const vy = data[o + 5];
  dampedAxis(y, vy, ay, drag, age, out);
  if (floorY !== null && out.p < floorY) {
    if (spark) {
      let low = 0;
      let high = age;
      for (let i = 0; i < SPARK_CROSSING_STEPS; i++) {
        const mid = (low + high) * 0.5;
        dampedAxis(y, vy, ay, drag, mid, out);
        if (out.p < floorY) high = mid;
        else low = mid;
      }
      const hit = (low + high) * 0.5;
      dampedAxis(y, vy, ay, drag, hit, out);
      const rebound = Math.max(0, -out.v) * SPARK_RESTITUTION;
      dampedAxis(floorY, rebound, ay, drag, age - hit, out);
    }
    if (out.p <= floorY) {
      out.p = floorY;
      out.v = 0;
    }
  }
}

/**
 * Pure mirror of the family vertex stages over one stored record. `serialCut` is uGpSerialCut:
 * on a held frame, age-0 records with a lower spawn serial draw at rest.
 */
export function evaluateGpuRecord(id, data, slot, time, shiftX = 0, shiftZ = 0, out = {}, hulls = null,
  hullCount = 0, maxSmokeScale = Infinity, serialCut = 0, floorY = null) {
  const o = slot * STRIDE;
  const age = time - data[o + 3];
  const life = data[o + 7];
  if (id === 'puff' && data[o + HIDDEN] > 0.5) return null;
  const stepped = id === 'streak' ? !(age < 0) : (age > 0 || (age === 0 && data[o + SERIAL] < serialCut));
  if (!stepped || age >= life) return null;
  const t = age / life;
  const drag = data[o + 11];
  const hot = id === 'spark' || id === 'ember';
  dampedAxis(data[o], data[o + 4], data[o + 8], drag, age, _axis); out.x = _axis.p + shiftX;
  out.vx = _axis.v;
  if (hot) evaluateHotVertical(id, data, o, drag, age, floorY, _axis);
  else dampedAxis(data[o + 1], data[o + 5], data[o + 9], drag, age, _axis);
  out.y = _axis.p;
  if (hot) out.vy = _axis.v;
  dampedAxis(data[o + 2], data[o + 6], data[o + 10], drag, age, _axis); out.z = _axis.p + shiftZ;
  out.vz = _axis.v;
  out.t = t;
  out.age = age;
  if (id === 'shard') {
    out.size = particleLifeSize(data[o + 12], data[o + 13], t);
    out.alpha = particleLifeAlpha(t, data[o + 24]);
    out.r = data[o + 16] + (data[o + 20] - data[o + 16]) * t;
    out.g = data[o + 17] + (data[o + 21] - data[o + 17]) * t;
    out.b = data[o + 18] + (data[o + 22] - data[o + 18]) * t;
  } else if (id === 'streak') {
    out.size = data[o + 12];
    out.ay = data[o + 13];
    const flat = Math.sqrt(Math.max(0, 1 - out.ay * out.ay));
    out.ax = Math.cos(data[o + 14]) * flat; out.az = Math.sin(data[o + 14]) * flat;
    out.r = data[o + 16]; out.g = data[o + 17]; out.b = data[o + 18];
    out.opacity = Math.max(0, trailStreakOpacity(data[o + 19], t));
  } else if (hot) {
    out.size = data[o + 12] + (data[o + 13] - data[o + 12]) * t;
    out.alpha = (1 - t) ** 2;
    if (id === 'spark') {
      out.r = data[o + 16] + (data[o + 20] - data[o + 16]) * t;
      out.g = data[o + 17] + (data[o + 21] - data[o + 17]) * t;
      out.b = data[o + 18] + (data[o + 22] - data[o + 18]) * t;
    } else if (t <= EMBER_ORANGE_AGE) {
      const u = t / EMBER_ORANGE_AGE;
      out.r = data[o + 16] + (EMBER_ORANGE.r - data[o + 16]) * u;
      out.g = data[o + 17] + (EMBER_ORANGE.g - data[o + 17]) * u;
      out.b = data[o + 18] + (EMBER_ORANGE.b - data[o + 18]) * u;
    } else {
      const u = (t - EMBER_ORANGE_AGE) / (1 - EMBER_ORANGE_AGE);
      out.r = EMBER_ORANGE.r + (data[o + 20] - EMBER_ORANGE.r) * u;
      out.g = EMBER_ORANGE.g + (data[o + 21] - EMBER_ORANGE.g) * u;
      out.b = EMBER_ORANGE.b + (data[o + 22] - EMBER_ORANGE.b) * u;
    }
  } else if (id !== 'puff') {
    const end = Math.max(0, (t - 0.8) / 0.2);
    out.size = data[o + 12] * (1 - end * end * (3 - 2 * end));
    out.yaw = data[o + 14] + age * data[o + 15];
    out.roll = data[o + 24] * 2 * Math.PI + age * data[o + 25];
  } else {
    const seed = data[o + 24];
    const scale = data[o + 12] + (data[o + 13] - data[o + 12]) * spritePuffGrowth(t, seed);
    const cap = smokeOpacityCapNear(hulls, hullCount, out.x, out.z, scale);
    out.size = scale;
    out.drawScale = Math.max(0.01, Math.min(scale * 1.3, maxSmokeScale));
    out.opacity = Math.max(0, (data[o + 19] + (data[o + 23] - data[o + 19]) * t) * cap);
  }
  const retireStart = data[o + 28];
  const u = retireStart < -9999 ? 0 : Math.max(0, Math.min(1, (time - retireStart) / 0.2));
  const retireFade = 1 - u * u * (3 - 2 * u);
  if (id === 'shard' || hot) out.alpha *= retireFade;
  else if (id !== 'streak' && id !== 'puff') out.size *= retireFade;
  else {
    out.opacity *= retireFade;
    if (id === 'puff') {
      const end = Math.max(0, Math.min(1, (t - 0.9) / 0.1));
      out.opacity *= 1 - end * end * (3 - 2 * end);
    }
  }
  return out;
}

export const GPU_PARTICLE_RECORD_STRIDE = STRIDE;

/**
 * A ring family: the newest birth overwrites the oldest slot, on the owner's clock, with no cover
 * charge and nothing refused but the preset's soft-sprite limits. Kept apart from the first-fit
 * families because overlapping soot and glow composite in ring order, births are stamped ahead
 * of the clock, and a rewind clears the lot. Storage, upload and disposal are the pool's code. Its
 * user clears, rebases and disposes it: it is made before the pool object and outlives a rebuild.
 */
export class GpuRingFamily {
  constructor(scene, { capacity, name, geometry, material, stride, names, renderOrder }) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    mesh.visible = false;
    mesh.count = 0;
    geometry.instanceCount = 0;
    this.store = createRecordStore(scene, `vfx-gpu-ring-${name}-${mesh.id}`, mesh, capacity, stride, names);
    this.capacity = capacity;
    this.mesh = mesh;
    this.geometry = geometry;
    this.material = material;
    this.buffer = this.store.buffer;
    this.attrs = this.store.attrs;
    this.cursor = 0;
    this.highWater = 0;
    this.liveUntil = -1;
    this.time = 0;
    this.emitted = 0;
    this.drawEnd = 0;
    this.drawLimit = capacity;
    this.drawTime = 0;
    this._heldFrame = -1;
    this._budgetActive = false;
    // Two allowances a frame, [the pilot and the room, the light crowd], so neither can spend the other's.
    this._framePuffs = [0, 0];
    this._frameGlows = [0, 0];
    this.crowd = false;
    this.budgetDropped = 0;
  }

  /** Integrated-GPU / low-preset particle/overdraw budget (fixed per preset). */
  setBudgetActive(active) {
    this._budgetActive = !!active;
  }

  /** Write one particle. Returns the slot index, or -1 if dropped by the frame overdraw budget. */
  emit(p) {
    let size0 = p.size0;
    let size1 = p.size1;
    let ringCap = this.capacity;
    if (this._budgetActive) {
      ringCap = Math.min(this.capacity, VFX_BUDGET.sparkMaxInstances);
      const lane = this.crowd ? 1 : 0;
      if (p.shape === SPARK_SHAPE.PUFF) {
        if (this._framePuffs[lane] >= VFX_BUDGET.sparkMaxPuffsPerFrame) {
          this.budgetDropped++;
          return -1;
        }
        this._framePuffs[lane]++;
        if (size0 > VFX_BUDGET.sparkMaxPuffScale) size0 = VFX_BUDGET.sparkMaxPuffScale;
        if (size1 > VFX_BUDGET.sparkMaxPuffScale) size1 = VFX_BUDGET.sparkMaxPuffScale;
      } else if (p.shape === SPARK_SHAPE.GLOW) {
        if (this._frameGlows[lane] >= VFX_BUDGET.sparkMaxGlowsPerFrame) {
          this.budgetDropped++;
          return -1;
        }
        this._frameGlows[lane]++;
        if (size0 > VFX_BUDGET.sparkMaxGlowScale) size0 = VFX_BUDGET.sparkMaxGlowScale;
        if (size1 > VFX_BUDGET.sparkMaxGlowScale) size1 = VFX_BUDGET.sparkMaxGlowScale;
      }
    }
    const i = this.cursor % ringCap;
    this.cursor = (i + 1) % ringCap;
    if (i + 1 > this.highWater) this.highWater = i + 1;
    const d = this.store.data, o = i * this.store.stride;
    d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z; d[o + 3] = p.birth;
    d[o + 4] = p.vx; d[o + 5] = p.vy; d[o + 6] = p.vz; d[o + 7] = p.life;
    d[o + 8] = size0; d[o + 9] = size1; d[o + 10] = p.drag === SPARK_HELD ? this._heldFrame : p.drag; d[o + 11] = p.stretch;
    d[o + 12] = p.r0; d[o + 13] = p.g0; d[o + 14] = p.b0; d[o + 15] = p.shape;
    d[o + 16] = p.r1; d[o + 17] = p.g1; d[o + 18] = p.b1; d[o + 19] = p.blend;
    d[o + 20] = p.cx; d[o + 21] = p.cz; d[o + 22] = p.accel; d[o + 23] = p.swirl;
    markDirty(this.store, i);
    const end = p.birth + p.life;
    if (i >= this.drawEnd) this.drawEnd = i + 1;
    if (end > this.liveUntil) this.liveUntil = end;
    this.emitted++;
    return i;
  }

  /** Upload what was written this frame and advance the clock. */
  update(time, { reducedFlash = false, budgetActive = null } = {}) {
    this.time = time;
    this._framePuffs.fill(0);
    this._frameGlows.fill(0);
    if (typeof budgetActive === 'boolean') this._budgetActive = budgetActive;
    this.material.uniforms.uTime.value = time;
    // A frame can repeat the same simulation clock (pause, high refresh, hit
    // stop). Use an exactly representable float32 stamp so old poses go dark.
    const frame = this._heldFrame;
    this.material.uniforms.uPlayer.value.y = frame;
    this._heldFrame = frame <= -16777216 ? -1 : frame - 1;
    this.material.uniforms.uFlash.value = reducedFlash ? 0.55 : 1;
    // Once the ring wraps, its historical high water can stay at 4096 for a
    // whole fight. Retire dead tails on every tier, without repacking or
    // changing slot order. A rewind or a raised cap can reveal older records.
    const limit = this._budgetActive ? Math.min(this.capacity, VFX_BUDGET.sparkMaxInstances) : this.capacity;
    const now = Math.fround(time);
    if (limit > this.drawLimit || now < this.drawTime) this.drawEnd = this.highWater;
    this.drawLimit = limit;
    this.drawTime = now;
    let drawCount = time < this.liveUntil ? Math.min(limit, this.drawEnd) : 0;
    const { data, stride } = this.store;
    while (drawCount) {
      const start = (drawCount - 1) * stride;
      // Use the shader's float32 birth, life floor and clock. A future
      // birth must remain in the draw even though it is invisible today.
      const age = Math.fround(now - data[start + 3]);
      const drag = data[start + 10];
      if ((drag >= 0 || drag === frame) && age < Math.max(Math.fround(1e-3), data[start + 7])) break;
      drawCount--;
    }
    this.geometry.instanceCount = this.drawEnd = drawCount;
    this._publish(drawCount);
    return drawCount > 0;
  }

  _publish(drawCount) {
    this.mesh.visible = drawCount > 0;
    const { owner } = this.store;
    if (owner && (owner.invalid || owner.disposed)) { this.mesh.visible = false; return; }
    publishRecords(this.store, drawCount, this.capacity);
  }

  /** Track the player hull in scene-local XZ so close blasts keep the ship silhouette clear. */
  setPlayer(x, z, radius) {
    const u = this.material.uniforms.uPlayer.value;
    if (Number.isFinite(x) && Number.isFinite(z) && radius > 0) u.set(x, u.y, z, radius);
    else u.set(0, u.y, 0, 0);
  }

  /** Floating-origin rebase: shift every origin and field centre. */
  reproject(dx, dz) {
    if ((!dx && !dz) || !this.highWater) return;
    const { data, stride } = this.store;
    for (let i = 0; i < this.highWater * stride; i += stride) {
      data[i] += dx; data[i + 2] += dz;
      data[i + 20] += dx; data[i + 21] += dz;
    }
    markDirty(this.store, 0, this.highWater);
    this._publish(this.drawEnd);
  }

  liveEstimate() {
    // Particles are written in birth order, so an upper bound is enough for budgets.
    return this.time < this.liveUntil ? Math.min(this.highWater, this.emitted) : 0;
  }

  clear() {
    this.cursor = 0;
    this.highWater = 0;
    this.liveUntil = -1;
    // The visible prefix now starts empty and every future slot is replaced in full.
    resetDynamicComponentSpan(this.store.dirty);
    this.drawEnd = 0;
    this._framePuffs.fill(0);
    this._frameGlows.fill(0);
    this.geometry.instanceCount = 0;
    this._publish(0);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    disposeRecordStore(this.store, this.material);
  }
}

/** The VFX kit's sparks, soot and glow (kit/sparkLook.js): one ring, one draw. */
export function createKitSparks(scene, { capacity = SPARK_CAPACITY, name = 'SF_Kit_SparkField' } = {}) {
  return new GpuRingFamily(scene, {
    capacity, name, geometry: createSparkQuad(), material: createSparkMaterial(),
    stride: SPARK_STRIDE, names: SPARK_ATTRIBUTES, renderOrder: 18,
  });
}
