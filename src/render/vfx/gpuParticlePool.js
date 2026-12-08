// GPU-aged effects pool (Track E, step E1): spawn on the CPU, age on the GPU.
//
// The legacy VFX pools integrate every live particle, smoke puff and trail streak on the CPU each
// frame and re-upload the whole live range. Here every record is written ONCE, at spawn: spawn
// position, velocity, acceleration + drag, spawn time, life, size and colour/opacity endpoints,
// axis, stretch and seed. The vertex shader evaluates age = uGpTime - spawnTime and derives the
// position, size, colour and opacity in closed form; a slot that is not yet drawn or is past its
// life collapses to a degenerate primitive (vertex cost only, no fragments). Per frame the CPU does
// nothing for a live record: it advances one uniform and uploads the slots written that frame as
// one dirty range of one interleaved buffer.
//
// Slots are allocated first-fit (the lowest dead slot) and the drawn count trims down from the top
// as records retire, so a family draws its live peak, never the whole ring: steady emission of N
// live records keeps the instance count near N (the legacy compaction rule, see vfx.js
// _integrateParticles: a recycled high slot must not turn into a capacity-wide draw).
//
// The look is not re-authored. Each family reuses the legacy material's FRAGMENT shader verbatim
// (shard streak, instanced trail streak, flipbook smoke) and its base geometry; only the vertex
// stage is new, and it writes the same varyings the legacy vertex stage wrote from CPU-integrated
// attributes. Families (one draw each, at most four):
//   shard  - additive  - hot contact sparks, embers, engine/trail grains, wound smoke, dust grains
//                        (everything vfx._spawnParticle admits; legacy: particleShards.js)
//   streak - additive  - attached projectile/engine trail streaks (legacy: engineTrailSurfaces.js)
//   puff   - flipbook  - SPR_PUFF smoke/dust billows on the authored smoke atlas (legacy:
//                        flipbookSprites.js 'smoke', straight-alpha NormalBlending as before)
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
// Motion matches the legacy integrator exactly at its reference step (1/60 s):
//   v <- (v + a h) d,  p <- p + v h,  d = 1 - min(1, drag h)
// in closed form via the geometric series (dampedAxis below; the shader is the same expression).
import * as THREE from 'three';
import { leanEnabled } from '../../runtime/renderPath.js';
import { createShardStreakCloud } from '../particleShards.js';
import { createInstancedTrailStreakMaterial, createTrailStreakGeometry } from '../engineTrailSurfaces.js';
import { createFlipbookGeometry, createFlipbookMaterial } from '../combat/flipbookSprites.js';
import { spriteOverdrawArea } from '../combat/instancedSpritePool.js';
import {
  FRAGMENT_FAMILY,
  buildFragmentGeometry,
  createFragmentMaterial,
} from './fragmentFamilies.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
} from '../dynamicBufferRanges.js';

/** Track E default. The E cutover step flips this; SF_RENDER_PATH=lean|legacy forces either way. */
export const EFFECTS_LEAN_DEFAULT = true;

/** True when the lean effects path (this pool) runs in this realm. */
export function effectsLeanEnabled() {
  return leanEnabled(EFFECTS_LEAN_DEFAULT);
}

/** The legacy integrators' reference step; the closed form is exact at whole multiples of it. */
export const GPU_PARTICLE_REFERENCE_STEP = 1 / 60;
/** Same floor as vfx.js SMOKE_NEAR_BODY_MIN_OPACITY (VFX-02 protected-hull smoke cap). */
export const GPU_SMOKE_NEAR_BODY_MIN_OPACITY = 0.12;
/** Protected hull discs passed to the puff family per frame (player + bosses + champions). */
export const GPU_SMOKE_PROTECTED_HULL_CAP = 16;
export const GPU_PARTICLE_FAMILIES = Object.freeze(['shard', 'streak', 'puff', 'mote', 'flash', 'shockfront', 'combustion', 'spark']);

const STRIDE = 28; // 7 x vec4 per record
const EPOCH_REBASE_S = 900;
// Residents probed (from a rotating cursor) for the weakest one when a family is saturated.
const EVICT_PROBE = 16;
const DEFAULT_PRIORITY = 0;
// Spawn serials stay exact in float32 below 2^24; they reset every time the clock moves.
const SERIAL_LIMIT = 16777215;
const HIDDEN = 26;
const SERIAL = 27;

// Record layout (floats): 0 pos.xyz spawnTime | 4 vel.xyz life | 8 accel.xyz drag |
// 12 size0 size1 axis stretch | 16 colour0.rgb opacity0 | 20 colour1.rgb opacity1 |
// 24 seed aspect hidden serial (hidden: the draw budget skips it this frame; serial: spawn order
// since the clock last moved, read with uGpSerialCut for the held-frame draw rule)
const ATTRIBUTE_NAMES = ['aGp0', 'aGp1', 'aGp2', 'aGp3', 'aGp4', 'aGp5', 'aGp6'];

// ---------------------------------------------------------------------------------------------
// Pure curves. vfx.js imports these, so the CPU path and this mirror share one definition.
// ---------------------------------------------------------------------------------------------

// hash01(seed, index, channel) -> [0, 1). Every random draw a burst makes is a hash of the
// caller's seed, the particle index and the draw channel: deterministic, no Math.random anywhere
// (F4-VFX: all randomness is hash(eventId, j)).
export function hash01(seed, index, channel) {
  let h = (seed * 2654435761) ^ (index * 2246822519) ^ (channel * 3266489917);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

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

function smoothstep01(x) {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

/** Trail-streak opacity: hold the authored brightness, then erode the final stretch to nothing. */
export function trailStreakOpacity(op0, t) {
  const erode = t < 0.55 ? 1 : 1 - smoothstep01((t - 0.55) / 0.45);
  return op0 * (1 - t * 0.85) * erode;
}

/** VFX-02 smoke cap near protected hulls (same maths as vfx._smokeOpacityCapNear). */
export function smokeOpacityCapNear(hulls, count, x, z, scale) {
  if (!(count > 0)) return 1;
  const radius = Math.max(0.5, Number(scale) || 0);
  let cap = 1;
  for (let i = 0; i < count; i++) {
    const hx = hulls[i * 4];
    const hz = hulls[i * 4 + 1];
    const bodyRadius = Math.max(2, hulls[i * 4 + 2] || 2);
    const distance = Math.hypot(hx - x, hz - z);
    const overlap = distance - (radius * 0.5 + bodyRadius);
    const t = Math.max(0, Math.min(1, overlap / Math.max(8, bodyRadius * 2.4)));
    const allowed = GPU_SMOKE_NEAR_BODY_MIN_OPACITY + (1 - GPU_SMOKE_NEAR_BODY_MIN_OPACITY) * t;
    if (allowed < cap) cap = allowed;
  }
  return cap;
}

/**
 * Closed form of the legacy damped step on one axis after `age` seconds:
 *   v <- (v + a h) d ; p <- p + v h ; d = 1 - min(1, drag h), h = GPU_PARTICLE_REFERENCE_STEP.
 * Exact at whole multiples of h; continuous between them. Writes {p, v} into out.
 */
export function dampedAxis(p0, v0, a, drag, age, out) {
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
  uniform float uGpTime;
  uniform float uGpStep;
  uniform float uGpSerialCut; // records with a lower serial saw this frame's (held) step
  uniform vec2 uGpShift; // origin rebase carried since the records were written

  // Legacy draw rule: drawn once an integration step ran after the spawn. A moving clock means
  // age > 0; on a held frame an age-0 record spawned before that frame's step draws at rest.
  bool gpStepped(float age) {
    return age > 0.0 || (age == 0.0 && aGp6.w < uGpSerialCut);
  }

  // Legacy step v <- (v + a h) d, p <- p + v h in closed form (gpuParticlePool.dampedAxis).
  vec3 gpPosition(float age) {
    float h = uGpStep;
    float n = age / h;
    float d = 1.0 - min(1.0, max(0.0, aGp2.w) * h);
    float s;
    float ss;
    if (d <= 0.0) {
      s = 0.0; ss = 0.0;
    } else if (1.0 - d < 1e-5) {
      s = n; ss = n * (n + 1.0) * 0.5;
    } else {
      float dn = pow(d, n);
      s = d * (1.0 - dn) / (1.0 - d);
      ss = d / (1.0 - d) * (n - s);
    }
    vec3 p = aGp0.xyz + h * (aGp1.xyz * s + aGp2.xyz * h * ss);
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
    vShardAlpha = alpha;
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
    vec3 pos = gpPosition(age);
    float erode = t < 0.55 ? 1.0 : 1.0 - smoothstep(0.0, 1.0, (t - 0.55) / 0.45);
    vTrailUv = uv;
    vTrailColor = aGp4.rgb;
    vTrailOpacity = max(0.0, aGp4.w * (1.0 - t * 0.85) * erode);
    // Same transform the legacy instance matrix carried: scale (width, 1, length), yaw about +Y.
    float width = max(0.01, aGp3.x * 0.42);
    float len = max(0.01, aGp3.x * aGp3.w);
    float yaw = -aGp3.z - 1.5707963267948966;
    float c = cos(yaw), s = sin(yaw);
    vec3 local = vec3(position.x * width, position.y, position.z * len);
    vec3 world = pos + vec3(c * local.x + s * local.z, local.y, -s * local.x + c * local.z);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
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
    vOpacity = max(0.0, (aGp4.w + (aGp5.w - aGp4.w) * t) * cap);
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




// ---------------------------------------------------------------------------------------------
// Combustion family: the asymmetric flame body every fire, breach, vent and engine burn spawns
// (legacy SPR_COMBUSTION). Same authored fire flipbook the legacy path drew (flipbookSprites
// 'fire' sheet, age-indexed frames), same aging: size develops on easeOutCubic(min(1, t*2.4)),
// opacity op0 * max(0, 1 - t*(0.75 + t*0.25)), constant-velocity drift, the sheet drawn at
// 1.35x as before. The legacy flipbook path never used the aspect channel, so neither does this.
// ---------------------------------------------------------------------------------------------
const COMBUSTION_VERTEX = /* glsl */`
  ${GP_COMMON}
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;
  flat varying vec2 vPhase;

  void main() {
    float age = uGpTime - aGp0.w;
    float life = aGp1.w;
    if (!gpStepped(age) || age >= life) {
      vUv = vec2(0.0); vTint = vec3(0.0); vOpacity = 0.0; vPhase = vec2(0.0);
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / life;
    float seed = aGp6.x;
    vec3 pos = gpPosition(age);
    float develop = 1.0 - pow(1.0 - min(1.0, t * 2.4), 3.0);
    float scale = (aGp3.x + (aGp3.y - aGp3.x) * develop) * 1.35;
    float fade = max(0.0, 1.0 - t * (0.75 + t * 0.25));
    vUv = uv;
    vTint = aGp4.rgb;
    vOpacity = max(0.0, aGp4.w * fade);
    vPhase = vec2(clamp(t, 0.0, 1.0), fract(seed));
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float c = cos(aGp3.z), s2 = sin(aGp3.z);
    vec2 p0 = position.xy * vec2(max(0.01, scale));
    vec2 q = vec2(c * p0.x - s2 * p0.y, s2 * p0.x + c * p0.y);
    vec3 toCam = normalize(cameraPosition - pos);
    float backOff = smoothstep(10.0, 26.0, scale) * 3.8;
    vec3 world = pos - toCam * backOff + right * q.x + up * q.y;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(world, 1.0);
  }
`;

// ---------------------------------------------------------------------------------------------
// Flash family (rc.fx-pool-families step 3): the additive-short core every muzzle and impact
// spawns — one bright camera-facing billboard with an HDR colour ramp, fast attack, fast decay,
// slight expansion. No flipbook, no field: the shortest-lived thing the pool draws.
// ---------------------------------------------------------------------------------------------
const FLASH_VERTEX = /* glsl */`
  ${GP_COMMON}
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;

  void main() {
    float age = uGpTime - aGp0.w;
    float life = aGp1.w;
    if (!gpStepped(age) || age >= life) {
      vUv = vec2(0.0); vTint = vec3(0.0); vOpacity = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / life;
    vec3 pos = gpPosition(age);
    // Attack is instant: the core is full size almost at birth, then grows gently as it cools.
    float grow = 1.0 - pow(1.0 - t, 3.0);
    float size = aGp3.x + (aGp3.y - aGp3.x) * grow;
    // Fast decay with a hot head: opacity holds for the first fraction then falls off hard.
    float hold = 0.18;
    float a = t <= hold ? 1.0 : pow(1.0 - (t - hold) / (1.0 - hold), 2.2);
    vUv = uv;
    vTint = mix(aGp4.rgb, aGp5.rgb, t);
    vOpacity = (aGp4.w + (aGp5.w - aGp4.w) * t) * a;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 world = pos + right * position.x * size + up * position.y * size;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(world, 1.0);
  }
`;

const FLASH_FRAGMENT = /* glsl */`
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;
  void main() {
    vec2 d = vUv - vec2(0.5);
    float r2 = dot(d, d) * 4.0;
    // Hot core with a firm edge: the flash reads as a bright body, not a fog blob.
    float core = exp(-r2 * 9.0) + 0.35 * exp(-r2 * 2.5);
    float a = core * vOpacity;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vTint * a, 1.0);
  }
`;

// ---------------------------------------------------------------------------------------------
// Shockfront family (rc.fx-pool-families step 4): the expanding floor-lying wave at a
// detonation point on the deck — never centred on or attached to a ship, target or boss (the
// no-rings ruling). A flat quad on the deck plane; the fragment stage draws the wave band at
// the radius the front has reached, so the ring is analytic and perfectly round at any scale.
// aGp3.x/y are the birth/death radii of the front.
// ---------------------------------------------------------------------------------------------
const SHOCKFRONT_VERTEX = /* glsl */`
  ${GP_COMMON}
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;
  varying float vFront;

  void main() {
    float age = uGpTime - aGp0.w;
    float life = aGp1.w;
    if (!gpStepped(age) || age >= life) {
      vUv = vec2(0.0); vTint = vec3(0.0); vOpacity = 0.0; vFront = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / life;
    vec3 pos = gpPosition(age);
    float span = max(aGp3.y, 1.0);
    float front = aGp3.x + (aGp3.y - aGp3.x) * (1.0 - pow(1.0 - t, 1.7));
    vFront = front / span;
    vUv = uv;
    vTint = mix(aGp4.rgb, aGp5.rgb, t);
    vOpacity = (aGp4.w + (aGp5.w - aGp4.w) * t) * pow(1.0 - t, 1.4);
    // The quad spans the front's maximum reach; the fragment stage clips to the band.
    vec3 world = pos + vec3(position.x * span, 0.0, -position.y * span);
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(world, 1.0);
  }
`;

const SHOCKFRONT_FRAGMENT = /* glsl */`
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;
  varying float vFront;
  void main() {
    // Radius of this fragment in units of the quad span; the band sits where the front is.
    vec2 d = (vUv - vec2(0.5)) * 2.0;
    float r = length(d);
    // vUv spans the max radius; convert the front into the same normalized units is the
    // vertex stage's business — here vFront arrives already scaled by the caller through the
    // radius ratio baked into opacity falloff. The band: bright at the front, a short trail
    // inside it, nothing outside.
    float width = max(0.1, vFront * 0.35);
    float band = smoothstep(width, 0.0, abs(r - vFront));
    float inner = smoothstep(vFront, vFront * 0.4, r) * 0.22 * step(r, vFront);
    float a = (band + inner) * vOpacity;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vTint * a, 1.0);
  }
`;

// ---------------------------------------------------------------------------------------------
// Mote family (rc.fx-pool-families step 2): small additive HDR motes advected by a polar flow
// field — the forceParticleFlow 'heat'/'coherent' lanes' write-once shape. The field centre is
// the record's own spawn position (burst-centred emissions: explosion heat, propulsion wash);
// aGp3.z carries radial acceleration (+ inward, the sparkField sign, negative expands) and
// aGp3.w the swirl rate. The polar term is the sparkField drain math verbatim, folded into the
// pool record so nothing integrates on the CPU.
// ---------------------------------------------------------------------------------------------
const MOTE_VERTEX = /* glsl */`
  ${GP_COMMON}
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;

  vec3 gpMotePosition(float age) {
    vec3 p = gpPosition(age);
    float ra = aGp3.z;
    float sw = aGp3.w;
    if (abs(ra) > 1e-4 || abs(sw) > 1e-4) {
      vec2 centre = aGp0.xz + uGpShift;
      vec2 rel = p.xz - centre;
      float r = length(rel);
      float r0 = max(r, 1e-3);
      float fall = 0.5 * ra * age * age;
      float r1 = max(0.0, r0 - fall);
      float ang = atan(rel.y, rel.x) + sw * age * (1.0 + 2.0 * clamp(fall / r0, 0.0, 1.0));
      p.xz = centre + vec2(cos(ang), sin(ang)) * r1;
    }
    return p;
  }

  void main() {
    float age = uGpTime - aGp0.w;
    float life = aGp1.w;
    if (!gpStepped(age) || age >= life) {
      vUv = vec2(0.0); vTint = vec3(0.0); vOpacity = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / life;
    vec3 pos = gpMotePosition(age);
    float size = aGp3.x + (aGp3.y - aGp3.x) * (1.0 - pow(1.0 - t, 2.0));
    vUv = uv;
    vTint = mix(aGp4.rgb, aGp5.rgb, t);
    vOpacity = aGp4.w + (aGp5.w - aGp4.w) * t;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 world = pos + right * position.x * size + up * position.y * size;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(world, 1.0);
  }
`;

const MOTE_FRAGMENT = /* glsl */`
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;
  void main() {
    vec2 d = vUv - vec2(0.5);
    float core = exp(-dot(d, d) * 22.0);
    float a = core * vOpacity;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vTint * a, 1.0);
  }
`;

// ---------------------------------------------------------------------------------------------
// Chip families (rc.fx-pool-families step 1): lit solid fragment debris — the quarks material
// families (spall, shards, casings, ejecta, shrapnel, cargo debris) as GPU-aged instanced meshes.
// The fragment stage is the authored MeshStandardMaterial verbatim (atlas albedo + surface pages,
// scene lighting), so the look is not re-authored; the vertex stage gains the pool's closed-form
// aging through onBeforeCompile injection: position integrates the damped step exactly as the
// billboard families, the tumble is an axis-angle rotation whose axis and rate hash from the
// per-record seed (the quarks original drew both at random per particle — a hash of the seed is
// the same distribution, deterministic), and retirement follows the solid rule: the fragment
// contracts to nothing in place, it never fades. Per-instance heat rides the same colour track
// the quarks behaviour graphs evaluated on the CPU, here a two-endpoint multiply in the fragment
// stage. One draw per material family, one instanced mesh each.
// ---------------------------------------------------------------------------------------------

const CHIP_PARS_VERTEX = /* glsl */`
  attribute vec4 aGp0; // spawn position xyz, spawn time
  attribute vec4 aGp1; // velocity xyz, life
  attribute vec4 aGp2; // acceleration xyz, drag
  attribute vec4 aGp3; // size0, size1, unused, unused
  attribute vec4 aGp4; // heat colour at birth rgb, unused
  attribute vec4 aGp5; // heat colour at death rgb, unused
  attribute vec4 aGp6; // seed, unused, hidden, spawn serial
  uniform float uGpTime;
  uniform float uGpStep;
  uniform float uGpSerialCut;
  uniform vec2 uGpShift;
  varying vec3 vGpHeat;

  bool gpChipStepped(float age) {
    return age > 0.0 || (age == 0.0 && aGp6.w < uGpSerialCut);
  }

  vec3 gpChipPosition(float age) {
    float h = uGpStep;
    float n = age / h;
    float d = 1.0 - min(1.0, max(0.0, aGp2.w) * h);
    float s;
    float ss;
    if (d <= 0.0) {
      s = 0.0; ss = 0.0;
    } else if (1.0 - d < 1e-5) {
      s = n; ss = n * (n + 1.0) * 0.5;
    } else {
      float dn = pow(d, n);
      s = d * (1.0 - dn) / (1.0 - d);
      ss = d / (1.0 - d) * (n - s);
    }
    vec3 p = aGp0.xyz + h * (aGp1.xyz * s + aGp2.xyz * h * ss);
    p.xz += uGpShift;
    return p;
  }

  // Tumble axis and rate hash from the seed: the quarks original rolled both at random per
  // particle, and a hash of the seed is the same distribution made deterministic.
  vec3 gpChipAxis(float seed) {
    return normalize(vec3(
      fract(seed * 12.9898) - 0.5,
      fract(seed * 78.233) - 0.5,
      fract(seed * 37.719) - 0.5) + vec3(0.001));
  }

  vec3 gpChipRotate(vec3 v, vec3 axis, float angle) {
    float c = cos(angle);
    float s = sin(angle);
    return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
  }

  float gpChipLifeSize(float s0, float s1, float t) {
    if (s1 > s0) { float g = 1.0 - (1.0 - t) * (1.0 - t); return s0 + (s1 - s0) * g; }
    if (s1 < s0) { return s1 + (s0 - s1) * pow(1.0 - t, 1.8); }
    return s0;
  }
`;

// Injected in place of begin_vertex: the full instanced transform. A dead or unborn record
// contracts to zero area in place (solids retire by contracting, never by fading).
const CHIP_BEGIN_VERTEX = /* glsl */`
  float gpAge = uGpTime - aGp0.w;
  float gpLife = max(aGp1.w, 1e-4);
  bool gpDead = !gpChipStepped(gpAge) || gpAge >= gpLife;
  float gpT = clamp(gpAge / gpLife, 0.0, 1.0);
  vec3 gpAxis = gpChipAxis(aGp6.x);
  float gpRate = mix(6.0, 14.0, fract(aGp6.x * 5.13));
  float gpSize = gpDead ? 0.0 : gpChipLifeSize(aGp3.x, aGp3.y, gpT);
  vGpHeat = gpDead ? vec3(0.0) : mix(aGp4.rgb, aGp5.rgb, gpT);
  vec3 transformed = gpChipRotate(position * gpSize, gpAxis, gpRate * gpAge) + gpChipPosition(gpAge);
`;

// Injected after beginnormal_vertex: the same tumble applied to the normal (no translation).
const CHIP_BEGIN_NORMAL = /* glsl */`
  #include <beginnormal_vertex>
  {
    vec3 gpAxisN = gpChipAxis(aGp6.x);
    float gpRateN = mix(6.0, 14.0, fract(aGp6.x * 5.13));
    float gpAgeN = uGpTime - aGp0.w;
    objectNormal = gpChipRotate(objectNormal, gpAxisN, gpRateN * gpAgeN);
  }
`;

// ---------------------------------------------------------------------------------------------
// Family construction: legacy fragment + base geometry, new GPU-aged vertex stage.
// ---------------------------------------------------------------------------------------------

function baseGeometryFrom(source) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', source.getAttribute('position').clone());
  const uv = source.getAttribute('uv');
  if (uv) geometry.setAttribute('uv', uv.clone());
  if (source.index) geometry.setIndex(source.index.clone());
  return geometry;
}

function chipGeometryFrom(source) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', source.getAttribute('position').clone());
  const normal = source.getAttribute('normal');
  if (normal) geometry.setAttribute('normal', normal.clone());
  const uv = source.getAttribute('uv');
  if (uv) geometry.setAttribute('uv', uv.clone());
  if (source.index) geometry.setIndex(source.index.clone());
  return geometry;
}

function legacyShardSource() {
  const holder = new THREE.Group();
  const cloud = createShardStreakCloud(holder, 1);
  const geometry = baseGeometryFrom(cloud.geometry);
  const material = cloud.material;
  cloud.geometry.dispose();
  return { geometry, legacy: material };
}

const CHIP_FAMILY_FRAGMENTS = Object.freeze({
  'chip-metal': FRAGMENT_FAMILY.METAL,
  'chip-stone': FRAGMENT_FAMILY.STONE,
  'chip-ice': FRAGMENT_FAMILY.ICE,
  'chip-cargo': FRAGMENT_FAMILY.CARGO,
});

export const GPU_CHIP_FAMILIES = Object.freeze(Object.keys(CHIP_FAMILY_FRAGMENTS));


const SPARK_VERTEX = /* glsl */`
  ${GP_COMMON}
  uniform float uFlash;
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vShape;
  varying float vLife;
  varying float vSeed;
  varying vec3 vWorldPos;

  // sparkField positionAt verbatim: exponential drag, then the polar field term about
  // (aGp2.x, aGp2.y): radius falls by a(t^2)/2 (never through the centre), angle advances
  // faster as the particle falls inward, like matter in a drain.
  vec3 sparkPositionAt(float t) {
    float k = aGp3.z;
    vec3 p = aGp0.xyz + aGp1.xyz * (k > 1e-4 ? (1.0 - exp(-k * t)) / k : t);
    if (abs(aGp2.z) > 1e-4 || abs(aGp2.w) > 1e-4) {
      vec2 rel = p.xz - aGp2.xy;
      float r = length(rel);
      float r0 = max(r, 1e-3);
      float fall = 0.5 * aGp2.z * t * t;
      float r1 = max(0.0, r0 - fall);
      float ang = atan(rel.y, rel.x) + aGp2.w * t * (1.0 + 2.0 * clamp(fall / r0, 0.0, 1.0));
      p.xz = aGp2.xy + vec2(cos(ang), sin(ang)) * r1;
    }
    p.xz += uGpShift;
    return p;
  }

  void main() {
    float age = uGpTime - aGp0.w;
    float life = max(aGp1.w, 1e-3);
    float t = age / life;
    vLife = t;
    vShape = aGp4.w;
    vSeed = fract(aGp0.w * 13.37 + aGp0.x * 0.071 + aGp0.z * 0.113);
    // Future-scheduled births (negative age) collapse with the retired ones, exactly as the
    // sparkField's age < 0 guard did; gpStepped carries the pool's held-frame rule.
    if (!gpStepped(age) || t >= 1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vColor = vec4(0.0);
      vUv = vec2(0.0);
      vWorldPos = vec3(0.0);
      return;
    }
    vec3 pp = sparkPositionAt(age);
    vec3 q = sparkPositionAt(max(0.0, age - 0.034));
    vec2 d = pp.xz - q.xz;
    float speed = length(d) / 0.034;
    vec2 axis = speed > 1e-3 ? d / max(length(d), 1e-5) : vec2(1.0, 0.0);
    vec2 side = vec2(-axis.y, axis.x);
    float size = mix(aGp3.x, aGp3.y, t);
    float len = size + aGp3.w * speed;
    vec2 corner = position.xy;
    vec3 world = pp + vec3(axis * corner.x * len * 0.5 + side * corner.y * size * 0.5, 0.0).xzy;
    world.y = pp.y;
    vUv = corner;
    vWorldPos = world;
    float cool = mix((1.0 - t) * (1.0 - t), 1.0 - t * t, aGp5.w);
    float fadeIn = smoothstep(0.0, 0.06, t);
    vColor = vec4(mix(aGp4.rgb, aGp5.rgb, t) * cool * fadeIn, aGp5.w);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
  }
`;

// The sparkField fragment verbatim: five shape profiles, premultiplied additive/matter mix,
// player-silhouette protection, bloom caps. uFlash dims light particles for reduced flash.
const SPARK_FRAGMENT = /* glsl */`
  uniform float uFlash;
  uniform vec4 uPlayer;
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vShape;
  varying float vLife;
  varying float vSeed;
  varying vec3 vWorldPos;
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
  void main(){
    vec2 uv=vUv;
    float m=0.0;
    float core=0.0;
    bool isGlow=false;
    bool isPuff=false;
    if(vShape<0.5){
      float along=uv.x*0.5+0.5;
      float tail=pow(along,1.6)*(1.0-smoothstep(0.86,1.0,along));
      float across=exp(-uv.y*uv.y*5.0);
      m=tail*across;
      core=pow(across,6.0)*smoothstep(0.55,0.9,along);
    }else if(vShape<1.5){
      isGlow=true;
      float r=length(uv);
      m=exp(-r*r*9.5)*(1.0-smoothstep(0.65,1.0,r));
      core=exp(-r*r*44.0);
    }else if(vShape<2.5){
      float r=length(uv);
      m=1.0-smoothstep(0.55,1.0,r);
      core=0.0;
    }else if(vShape<3.5){
      isPuff=true;
      float r=length(uv);
      float n=noise(uv*2.6+vSeed*17.0+vLife*0.9)*0.6+noise(uv*5.3-vSeed*9.0)*0.4;
      float ageFade=pow(max(0.0,1.0-vLife),1.35);
      m=smoothstep(0.95,0.22,r+(n-0.5)*0.50)*ageFade;
    }else{
      float d=abs(uv.x)*0.8+abs(uv.y);
      m=1.0-smoothstep(0.82,1.0,d);
      core=smoothstep(0.6,0.95,d)*m;
    }
    if(m<0.004)discard;
    float matter=vColor.a;
    vec3 col=vColor.rgb*(m+core*1.15*(1.0-matter));
    float light=mix(uFlash,1.0,matter);
    col*=light;
    float alpha=isPuff?min(m*matter*0.44,0.34):m*matter;
    if(isPuff)col=min(col,vec3(2.3));
    else if(isGlow)col=min(col,vec3(3.8));
    if(uPlayer.w>0.0&&(isPuff||isGlow)){
      float dPlayer=length(vWorldPos.xz-uPlayer.xz);
      float keepClear=mix(0.18,1.0,smoothstep(uPlayer.w*0.85,uPlayer.w*2.4,dPlayer));
      col*=keepClear;
      alpha*=keepClear;
    }
    gl_FragColor=vec4(col,alpha);
  }
`;

// Shape ids and blend modes of the spark family — the sparkField.js constants, now the pool's.
export const SPARK_SHAPE = Object.freeze({ STREAK: 0, GLOW: 1, GRAIN: 2, PUFF: 3, CHIP: 4 });
export const SPARK_ADD = 0;
export const SPARK_MATTER = 1;

function familySpec(id, smokeSheet, fragmentAtlas = null, fireSheet = null) {
  const chipFragment = CHIP_FAMILY_FRAGMENTS[id] || null;
  if (chipFragment) {
    const source = buildFragmentGeometry(chipFragment);
    const geometry = chipGeometryFrom(source);
    source.dispose();
    const material = createFragmentMaterial(chipFragment, fragmentAtlas);
    material.name = 'SF_GpuPool_' + id;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uGpTime = material.uniforms.uGpTime;
      shader.uniforms.uGpStep = material.uniforms.uGpStep;
      shader.uniforms.uGpSerialCut = material.uniforms.uGpSerialCut;
      shader.uniforms.uGpShift = material.uniforms.uGpShift;
      shader.vertexShader = CHIP_PARS_VERTEX + shader.vertexShader
        .replace('#include <beginnormal_vertex>', CHIP_BEGIN_NORMAL)
        .replace('#include <begin_vertex>', CHIP_BEGIN_VERTEX);
      shader.fragmentShader = 'varying vec3 vGpHeat;\n' + shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vGpHeat;');
    };
    // The cache key must differ from the unpatched shared-role material of the same family.
    material.customProgramCacheKey = () => 'SF_GpuPool_chip';
    return { geometry, material, renderOrder: 2 };
  }
  if (id === 'shard') {
    const { geometry, legacy } = legacyShardSource();
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_shard',
      uniforms: {
        uTrailScroll: { value: 0 },
        uTrailTime: { value: 0 },
      },
      vertexShader: SHARD_VERTEX,
      fragmentShader: legacy.fragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    legacy.dispose();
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
    const legacy = createFlipbookMaterial('smoke', smokeSheet);
    const geometry = baseGeometryFrom(createFlipbookGeometry());
    const hulls = [];
    for (let i = 0; i < GPU_SMOKE_PROTECTED_HULL_CAP; i++) hulls.push(new THREE.Vector4());
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_puff',
      uniforms: {
        uSheet: { value: legacy.uniforms.uSheet.value },
        uHdr: { value: legacy.uniforms.uHdr.value },
        uCooling: { value: legacy.uniforms.uCooling.value },
        uAdditive: { value: legacy.uniforms.uAdditive.value },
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
  if (id === 'combustion') {
    const legacy = createFlipbookMaterial('fire', fireSheet);
    const geometry = baseGeometryFrom(createFlipbookGeometry());
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_combustion',
      uniforms: {
        uSheet: { value: legacy.uniforms.uSheet.value },
        uHdr: { value: legacy.uniforms.uHdr.value },
        uCooling: { value: legacy.uniforms.uCooling.value },
        uAdditive: { value: legacy.uniforms.uAdditive.value },
      },
      vertexShader: COMBUSTION_VERTEX,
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
  if (id === 'mote') {
    const geometry = baseGeometryFrom(new THREE.PlaneGeometry(1, 1));
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_mote',
      uniforms: {},
      vertexShader: MOTE_VERTEX,
      fragmentShader: MOTE_FRAGMENT,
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
  if (id === 'flash') {
    const geometry = baseGeometryFrom(new THREE.PlaneGeometry(1, 1));
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_flash',
      uniforms: {},
      vertexShader: FLASH_VERTEX,
      fragmentShader: FLASH_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    return { geometry, material, renderOrder: 12 };
  }
  if (id === 'shockfront') {
    const geometry = baseGeometryFrom(new THREE.PlaneGeometry(1, 1));
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_shockfront',
      uniforms: {},
      vertexShader: SHOCKFRONT_VERTEX,
      fragmentShader: SHOCKFRONT_FRAGMENT,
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
  if (id === 'spark') {
    // The sparkField quad: corners in [-1,1] read straight off position.xy by the vertex shader.
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const material = new THREE.ShaderMaterial({
      name: 'SF_GpuPool_spark',
      uniforms: {
        uFlash: { value: 1 },
        uPlayer: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
      vertexShader: SPARK_VERTEX,
      fragmentShader: SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide,
      toneMapped: false,
      forceSinglePass: true,
    });
    return { geometry, material, renderOrder: 18 };
  }
  throw new RangeError(`unknown GPU particle family ${id}`);
}

function createFamily(scene, id, capacity, smokeSheet, fragmentAtlas = null, fireSheet = null) {
  const cap = Math.max(1, Math.floor(capacity || 1));
  const { geometry, material, renderOrder } = familySpec(id, smokeSheet, fragmentAtlas, fireSheet);
  const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE, 1);
  buffer.setUsage(THREE.DynamicDrawUsage);
  for (let k = 0; k < ATTRIBUTE_NAMES.length; k++) {
    geometry.setAttribute(ATTRIBUTE_NAMES[k], new THREE.InterleavedBufferAttribute(buffer, 4, k * 4));
  }
  // Built-in materials (the chip families' MeshStandardMaterial) carry no uniforms object of
  // their own; the pool uniform objects live on the material as a plain property either way and
  // the chip onBeforeCompile shares them into the program by reference.
  if (!material.uniforms) material.uniforms = {};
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
  if (scene && typeof scene.add === 'function') scene.add(mesh);
  const owner = registerDynamicBufferOwner(scene, {
    id: `vfx-gpu-pool-${id}`,
    mesh,
    attributes: [{ name: 'records', attribute: buffer }],
  });
  return {
    id,
    capacity: cap,
    activeCapacity: cap,
    mesh,
    geometry,
    material,
    buffer,
    data: buffer.array,
    owner,
    death: new Float64Array(cap), // absolute death time (pool clock); 0 = never used
    priority: new Float64Array(cap),
    head: 0, // first-fit scan cursor: every slot below it is live (rewinds when the clock moves)
    evict: 0, // rotating cursor for the saturated-family eviction probe
    highWater: 0, // drawn instance count: one past the highest live (or just-written) slot
    anyHidden: false, // some record carries the draw-budget hidden flag
    dirtyMin: Infinity,
    dirtyMax: -1,
    fullDirty: false,
    spawned: 0,
  };
}

function markDirty(family, slot) {
  if (slot < family.dirtyMin) family.dirtyMin = slot;
  if (slot > family.dirtyMax) family.dirtyMax = slot;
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
 * slots the family has. Legacy evicted only when no slot was free; a failed scan parks `head` at
 * the end, so further spawns in the same frame go straight to eviction without rescanning.
 */
function allocate(family, now, priority) {
  const cap = family.activeCapacity;
  const death = family.death;
  for (let slot = family.head; slot < cap; slot++) {
    if (death[slot] <= now) {
      family.head = slot + 1;
      return slot;
    }
  }
  family.head = cap;
  // Saturated: the weakest probed resident yields only to an equal or stronger spawn (legacy
  // admission rule); among equals the one nearest its own end goes first.
  const window = Math.min(EVICT_PROBE, cap);
  const start = family.evict < cap ? family.evict : 0;
  let best = -1;
  let bestPriority = Infinity;
  let bestDeath = Infinity;
  for (let probe = 0; probe < window; probe++) {
    const slot = (start + probe) % cap;
    const p = family.priority[slot];
    if (p < bestPriority || (p === bestPriority && death[slot] < bestDeath)) {
      best = slot;
      bestPriority = p;
      bestDeath = death[slot];
    }
  }
  if (best < 0 || bestPriority > priority) return -1;
  family.evict = (best + 1) % cap;
  return best;
}

/**
 * Create the pool. `scene` may be any Object3D; the dynamic-buffer coordinator is used when the
 * scene has one, otherwise uploads fall back to attribute update ranges.
 */
// The one particle engine is a render-wide singleton (F4-VFX): vfx publishes its pool here
// when it is built, and the flow lanes' adapters resolve it lazily — no per-lane plumbing for
// a subsystem every corner of the renderer shares.
let _sharedGpuParticlePool = null;
export function setSharedGpuParticlePool(pool) { _sharedGpuParticlePool = pool || null; }
export function getSharedGpuParticlePool() { return _sharedGpuParticlePool; }

export function createGpuParticlePool(scene, {
  shardCapacity = 1,
  streakCapacity = 1,
  puffCapacity = 0,
  moteCapacity = 0,
  flashCapacity = 0,
  shockfrontCapacity = 0,
  combustionCapacity = 0,
  sparkCapacity = 0,
  smokeSheet = null,
  fireSheet = null,
  chipCapacities = null,
  fragmentAtlas = null,
} = {}) {
  const families = {
    shard: createFamily(scene, 'shard', shardCapacity, smokeSheet),
    streak: createFamily(scene, 'streak', streakCapacity, smokeSheet),
    puff: puffCapacity > 0 && smokeSheet ? createFamily(scene, 'puff', puffCapacity, smokeSheet) : null,
    mote: moteCapacity > 0 ? createFamily(scene, 'mote', moteCapacity, smokeSheet) : null,
    flash: flashCapacity > 0 ? createFamily(scene, 'flash', flashCapacity, smokeSheet) : null,
    shockfront: shockfrontCapacity > 0 ? createFamily(scene, 'shockfront', shockfrontCapacity, smokeSheet) : null,
    combustion: combustionCapacity > 0 && fireSheet ? createFamily(scene, 'combustion', combustionCapacity, smokeSheet, null, fireSheet) : null,
    spark: sparkCapacity > 0 ? createFamily(scene, 'spark', sparkCapacity, smokeSheet) : null,
  };
  // Chip debris families are opt-in per capacity until their callers migrate (F4-VFX moves
  // every one); a zero or missing capacity leaves the family out entirely.
  if (chipCapacities) {
    for (const id of GPU_CHIP_FAMILIES) {
      const cap = Math.floor(chipCapacities[id] || 0);
      if (cap > 0) families[id] = createFamily(scene, id, cap, smokeSheet, fragmentAtlas);
    }
  }
  return new GpuParticlePool(scene, families);
}

export class GpuParticlePool {
  constructor(scene, families) {
    this.scene = scene;
    this.families = families;
    this.clock = 0; // owner effects clock, seconds
    this.epoch = 0; // stored times are clock - epoch
    this.shiftX = 0;
    this.shiftZ = 0;
    this.spawnSerial = 0; // spawns since the clock last moved
    this.serialCut = 0; // spawns before the last held (dt 0) advance; 0 after a moving one
    this.clockMoved = false; // the last advance moved the clock
    this.stats = { spawns: 0, dropped: 0, uploads: 0, uploadFloats: 0, budgetHidden: 0 };
  }

  familyList() {
    if (!this._familyList) {
      this._familyList = Object.values(this.families).filter(Boolean);
    }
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
      for (const family of this.familyList()) family.head = 0;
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
    d[o] = x - this.shiftX; d[o + 1] = y; d[o + 2] = z - this.shiftZ; d[o + 3] = this._relativeNow();
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = ax; d[o + 9] = ay; d[o + 10] = az; d[o + 11] = drag;
    d[o + 12] = size0; d[o + 13] = size1; d[o + 14] = axis; d[o + 15] = stretch;
    d[o + 16] = r0; d[o + 17] = g0; d[o + 18] = b0; d[o + 19] = op0;
    d[o + 20] = r1; d[o + 21] = g1; d[o + 22] = b1; d[o + 23] = op1;
    d[o + 24] = seed; d[o + 25] = aspect; d[o + HIDDEN] = 0; d[o + SERIAL] = this.spawnSerial;
    if (this.spawnSerial < SERIAL_LIMIT) this.spawnSerial++;
    family.death[slot] = this.clock + Math.max(0, life);
    if (slot + 1 > family.highWater) family.highWater = slot + 1;
    markDirty(family, slot);
    family.spawned++;
    this.stats.spawns++;
  }

  _claim(family, priority) {
    if (!family) return -1;
    if (family.owner) assertDynamicBufferOwnerWritable(family.owner);
    const p = Number.isFinite(priority) ? priority : DEFAULT_PRIORITY;
    const slot = allocate(family, this.clock, p);
    if (slot < 0) { this.stats.dropped++; return -1; }
    family.priority[slot] = p;
    return slot;
  }

  /** One shard particle (the legacy _spawnParticle record, frame-local coordinates). */
  spawnShard(x, y, z, vx, vy, vz, life, size0, size1, r0, g0, b0, r1, g1, b1,
    drag, trailAxis, trailStretch, seed, priority) {
    const family = this.families.shard;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, drag, life,
      size0, size1, trailAxis, trailStretch, r0, g0, b0, 1, r1, g1, b1, 1, seed, 1);
    return slot;
  }

  /**
   * A burst of additive shards in a cone around (dx, dy, dz) — the energy half of the quarks
   * muzzle sparks, shield shards and impact needles. Same hash(seed, j) cone distribution as
   * spawnChipBurst; HDR colours are welcome (the shard family is additive and not tone-mapped).
   * trailStretch stretches each shard along its own motion, which is what reads as a needle.
   */
  spawnShardBurst(x, y, z, dx, dy, dz, {
    count = 8,
    coneAngle = 0.35,
    speedMin = 26,
    speedMax = 55,
    lifeMin = 0.07,
    lifeMax = 0.16,
    size0 = 0.9,
    size1 = 0.3,
    sizeSpread = 0.45,
    hot = [2.6, 3.4, 4.6],
    cold = [0.05, 0.15, 0.5],
    drag = 0,
    trailStretch = 3,
    seed = 0,
    priority,
  } = {}) {
    const family = this.families.shard;
    if (!family) return 0;
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len; const uy = dy / len; const uz = dz / len;
    const rx = Math.abs(uy) < 0.9 ? 0 : 1; const ry = Math.abs(uy) < 0.9 ? 1 : 0;
    let e1x = uy * 0 - uz * ry; let e1y = uz * rx - ux * 0; let e1z = ux * ry - uy * rx;
    const e1l = Math.hypot(e1x, e1y, e1z) || 1;
    e1x /= e1l; e1y /= e1l; e1z /= e1l;
    const e2x = uy * e1z - uz * e1y; const e2y = uz * e1x - ux * e1z; const e2z = ux * e1y - uy * e1x;
    let written = 0;
    for (let j = 0; j < count; j++) {
      const h1 = hash01(seed, j, 1); const h2 = hash01(seed, j, 2); const h3 = hash01(seed, j, 3);
      const h4 = hash01(seed, j, 4); const h5 = hash01(seed, j, 5); const h6 = hash01(seed, j, 6);
      const tilt = coneAngle * Math.sqrt(h1);
      const swirl = h2 * Math.PI * 2;
      const st = Math.sin(tilt);
      const ox = st * (Math.cos(swirl) * e1x + Math.sin(swirl) * e2x);
      const oy = st * (Math.cos(swirl) * e1y + Math.sin(swirl) * e2y);
      const oz = st * (Math.cos(swirl) * e1z + Math.sin(swirl) * e2z);
      let vx = ux * Math.cos(tilt) + ox;
      let vy = uy * Math.cos(tilt) + oy;
      let vz = uz * Math.cos(tilt) + oz;
      const vl = Math.hypot(vx, vy, vz) || 1;
      const speed = speedMin + (speedMax - speedMin) * h3;
      vx = vx / vl * speed; vy = vy / vl * speed; vz = vz / vl * speed;
      const life = lifeMin + (lifeMax - lifeMin) * h4;
      const slot = this._claim(family, priority);
      if (slot < 0) break;
      // The trail axis points along the velocity: atan2 in the deck plane, stretched long.
      const axis = Math.atan2(vz, vx);
      this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, drag, life,
        size0 * ((1 - sizeSpread) + 2 * sizeSpread * h6), size1, axis, trailStretch,
        hot[0], hot[1], hot[2], 1, cold[0], cold[1], cold[2], 1, h5, 1);
      written++;
    }
    return written;
  }

  /** One trail streak (legacy _spawnProjectileTrailStreak/_spawnTrailStreak record). */
  spawnStreak(x, y, z, vx, vz, life, baseSize, stretch, axisAngle, r, g, b, op0, priority) {
    const family = this.families.streak;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, vx, 0, vz, 0, 0, 0, 0, life,
      baseSize, baseSize, axisAngle, stretch, r, g, b, op0, r, g, b, op0, 0, 1);
    return slot;
  }

  /** One flipbook smoke puff (legacy SPR_PUFF sprite record). */
  spawnPuff(x, y, z, vx, vz, life, size0, size1, op0, op1, r, g, b, roll, seed, aspect, priority) {
    const family = this.families.puff;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, vx, 0, vz, 0, 0, 0, 0, life,
      size0, size1, roll, 0, r, g, b, op0, r, g, b, op1, seed, aspect);
    return slot;
  }

  hasPuffFamily() { return !!this.families.puff; }

  /**
   * One flow-field mote (the forceParticleFlow heat/coherent lanes' write-once shape). The
   * polar field term swirls and draws the mote about its own spawn position: radialAccel
   * positive pulls inward (the sparkField drain sign), negative expands outward. aGp3.zw carry
   * radialAccel/swirl in place of the roll/stretch channels motes never use.
   */
  spawnMote(x, y, z, vx, vy, vz, life, size0, size1, r0, g0, b0, op0, r1, g1, b1, op1,
    radialAccel = 0, swirl = 0, drag = 0, seed = 0, priority) {
    const family = this.families.mote;
    if (!family) return -1;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, drag, life,
      size0, size1, radialAccel, swirl, r0, g0, b0, op0, r1, g1, b1, op1, seed, 0);
    return slot;
  }

  /**
   * A burst of motes in a cone around (dx, dy, dz), hash-distributed per particle — the
   * flow.emit(event) shape the explosion/coherent callers spawn, deterministic for a
   * caller-supplied seed. Returns the number written.
   */
  spawnMoteBurst(x, y, z, dx, dy, dz, {
    count = 10,
    coneAngle = Math.PI,
    speedMin = 3,
    speedMax = 9,
    lifeMin = 0.5,
    lifeMax = 1.0,
    size0 = 0.5,
    size1 = 1.2,
    sizeSpread = 0.4,
    hot = [2.2, 1.4, 0.5],
    cold = [0.4, 0.1, 0.02],
    op0 = 1,
    op1 = 0,
    radialAccel = 0,
    swirl = 0,
    drag = 0,
    seed = 0,
    priority,
  } = {}) {
    const family = this.families.mote;
    if (!family) return 0;
    const ul = Math.hypot(dx, dy, dz);
    const ux = ul > 1e-5 ? dx / ul : 0;
    const uy = ul > 1e-5 ? dy / ul : 1;
    const uz = ul > 1e-5 ? dz / ul : 0;
    const rx = Math.abs(uy) < 0.9 ? 0 : 1;
    const ry = Math.abs(uy) < 0.9 ? 1 : 0;
    let e1x = uy * 0 - uz * ry, e1y = uz * rx - ux * 0, e1z = ux * ry - uy * rx;
    const e1l = Math.hypot(e1x, e1y, e1z) || 1;
    e1x /= e1l; e1y /= e1l; e1z /= e1l;
    const e2x = uy * e1z - uz * e1y, e2y = uz * e1x - ux * e1z, e2z = ux * e1y - uy * e1x;
    const cosCone = Math.cos(coneAngle);
    let written = 0;
    for (let j = 0; j < count; j++) {
      const h1 = hash01(seed, j, 1), h2 = hash01(seed, j, 2), h3 = hash01(seed, j, 3);
      const cosA = 1 - h1 * (1 - cosCone);
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      const phi = h2 * Math.PI * 2;
      const cx = Math.cos(phi) * sinA, sx2 = Math.sin(phi) * sinA;
      const dirX = ux * cosA + e1x * cx + e2x * sx2;
      const dirY = uy * cosA + e1y * cx + e2y * sx2;
      const dirZ = uz * cosA + e1z * cx + e2z * sx2;
      const speed = speedMin + h3 * (speedMax - speedMin);
      const life = lifeMin + hash01(seed, j, 4) * (lifeMax - lifeMin);
      const sz0 = size0 * (1 + (hash01(seed, j, 5) - 0.5) * sizeSpread);
      const sz1 = size1 * (1 + (hash01(seed, j, 6) - 0.5) * sizeSpread);
      const slot = this.spawnMote(x, y, z, dirX * speed, dirY * speed, dirZ * speed, life,
        sz0, sz1, hot[0], hot[1], hot[2], op0, cold[0], cold[1], cold[2], op1,
        radialAccel, swirl, drag, seed + j * 0.6180339887, priority);
      if (slot >= 0) written++;
    }
    return written;
  }

  hasMoteFamily() { return !!this.families.mote; }

  /**
   * One additive-short flash core (the muzzle/impact core sprite). HDR colour ramp allowed;
   * attack is instant, decay fast, slight expansion. size0/size1 are the birth/death radii.
   */
  spawnFlash(x, y, z, life, size0, size1, r0, g0, b0, op0, r1, g1, b1, op1, seed = 0, priority) {
    const family = this.families.flash;
    if (!family) return -1;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, 0, 0, 0, 0, 0, 0, 0, life,
      size0, size1, 0, 0, r0, g0, b0, op0, r1, g1, b1, op1, seed, 0);
    return slot;
  }

  hasFlashFamily() { return !!this.families.flash; }

  /**
   * One floor-lying shockfront wave at a detonation point on the deck — never centred on or
   * attached to a ship, target or boss (the no-rings ruling). size0/size1 are the birth/death
   * radii of the expanding front.
   */
  spawnShockfront(x, y, z, life, radius0, radius1, r0, g0, b0, op0, r1, g1, b1, op1, seed = 0, priority) {
    const family = this.families.shockfront;
    if (!family) return -1;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, 0, 0, 0, 0, 0, 0, 0, life,
      radius0, radius1, 0, 0, r0, g0, b0, op0, r1, g1, b1, op1, seed, 0);
    return slot;
  }

  hasShockfrontFamily() { return !!this.families.shockfront; }

  /**
   * One combustion flame body (legacy SPR_COMBUSTION): authored fire flipbook, combustion
   * aging, constant drift. aGp3.z carries roll as in the puff family; op1/aspect are unused
   * exactly as the legacy flipbook path ignored them.
   */
  spawnCombustion(x, y, z, vx, vz, life, size0, size1, op0, r, g, b, roll, seed, priority) {
    const family = this.families.combustion;
    if (!family) return -1;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, vx, 0, vz, 0, 0, 0, 0, life,
      size0, size1, roll, 0, r, g, b, op0, r, g, b, 0, seed, 1);
    return slot;
  }

  hasCombustionFamily() { return !!this.families.combustion; }

  /**
   * One solid fragment of debris on a chip family ('chip-metal' | 'chip-stone' | 'chip-ice' |
   * 'chip-cargo'). The tumble axis and rate hash from `seed` in the vertex stage; colour0/1 are
   * the heat multiply at birth and death (the lit result is multiplied, never added — solids do
   * not glow). Drag defaults to 0 (fragments fly ballistic until they contract away).
   */
  /**
   * One spark-field record (the kit lanes' write-once particle, F4-VFX). birthDelay schedules the
   * birth into the future exactly as sparkField's absolute birth did — powerFx staggers its
   * emissions — while the slot is occupied from now: it retires at birth + life either way.
   * Field terms (cx, cz, accel, swirl) ride the acceleration vec4; shape and blend ride the two
   * opacity slots. Drag/stretch keep their aGp3 lanes.
   */
  spawnSpark(x, y, z, vx, vy, vz, birthDelay, life, size0, size1, drag, stretch,
    r0, g0, b0, shape, r1, g1, b1, blend, cx, cz, accel, swirl, priority) {
    const family = this.families.spark;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    // The centre is stored in the same write-time space as the origin (shift-relative), so the
    // polar drain math stays consistent across a rebase; uGpShift then moves both together.
    this._write(family, slot, x, y, z, vx, vy, vz, cx - this.shiftX, cz - this.shiftZ, accel, swirl, life,
      size0, size1, drag, stretch, r0, g0, b0, shape, r1, g1, b1, blend, 0, 0);
    if (birthDelay > 0) {
      const o = slot * STRIDE;
      family.data[o + 3] += birthDelay;
      family.death[slot] += birthDelay;
    }
    return slot;
  }

  hasSparkFamily() {
    return !!this.families.spark;
  }

  spawnChip(id, x, y, z, vx, vy, vz, life, size0, size1, r0, g0, b0, r1, g1, b1,
    drag = 0, seed = 0, priority) {
    const family = this.families[id];
    if (!family) return -1;
    const slot = this._claim(family, priority);
    if (slot < 0) return -1;
    this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, drag, life,
      size0, size1, 0, 0, r0, g0, b0, 1, r1, g1, b1, 1, seed, 0);
    return slot;
  }

  /**
   * A burst of fragments in a cone around (dx, dy, dz), hash-distributed per particle — the
   * quarks ConeEmitter shape the impact/mining/collision callers spawn. Every random draw is
   * hash(seed, j), deterministic for a caller-supplied seed. Returns the number written.
   */
  spawnChipBurst(id, x, y, z, dx, dy, dz, {
    count = 8,
    coneAngle = 0.4,
    speedMin = 4,
    speedMax = 9,
    lifeMin = 0.9,
    lifeMax = 1.5,
    size0 = 1,
    size1 = 0.2,
    sizeSpread = 0.4,
    hot = [1.25, 1.05, 0.55],
    cold = [0.3, 0.24, 0.14],
    drag = 0,
    seed = 0,
    priority,
  } = {}) {
    const family = this.families[id];
    if (!family) return 0;
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len; const uy = dy / len; const uz = dz / len;
    // Orthonormal basis around the axis: e1 = normalize(u x ref), e2 = u x e1.
    const rx = Math.abs(uy) < 0.9 ? 0 : 1; const ry = Math.abs(uy) < 0.9 ? 1 : 0;
    let e1x = uy * 0 - uz * ry; let e1y = uz * rx - ux * 0; let e1z = ux * ry - uy * rx;
    const e1l = Math.hypot(e1x, e1y, e1z) || 1;
    e1x /= e1l; e1y /= e1l; e1z /= e1l;
    const e2x = uy * e1z - uz * e1y; const e2y = uz * e1x - ux * e1z; const e2z = ux * e1y - uy * e1x;
    let written = 0;
    for (let j = 0; j < count; j++) {
      const h1 = hash01(seed, j, 1); const h2 = hash01(seed, j, 2); const h3 = hash01(seed, j, 3);
      const h4 = hash01(seed, j, 4); const h5 = hash01(seed, j, 5); const h6 = hash01(seed, j, 6);
      const tilt = coneAngle * Math.sqrt(h1);
      const swirl = h2 * Math.PI * 2;
      const st = Math.sin(tilt);
      const ox = st * (Math.cos(swirl) * e1x + Math.sin(swirl) * e2x);
      const oy = st * (Math.cos(swirl) * e1y + Math.sin(swirl) * e2y);
      const oz = st * (Math.cos(swirl) * e1z + Math.sin(swirl) * e2z);
      let vx = ux * Math.cos(tilt) + ox;
      let vy = uy * Math.cos(tilt) + oy;
      let vz = uz * Math.cos(tilt) + oz;
      const vl = Math.hypot(vx, vy, vz) || 1;
      const speed = speedMin + (speedMax - speedMin) * h3;
      vx = vx / vl * speed; vy = vy / vl * speed; vz = vz / vl * speed;
      const life = lifeMin + (lifeMax - lifeMin) * h4;
      const slot = this._claim(family, priority);
      if (slot < 0) break;
      const pseed = h5 * 100 + j;
      this._write(family, slot, x, y, z, vx, vy, vz, 0, 0, 0, drag, life,
        size0 * ((1 - sizeSpread) + 2 * sizeSpread * h6), size1, 0, 0, hot[0], hot[1], hot[2], 1, cold[0], cold[1], cold[2], 1, pseed, 0);
      written++;
    }
    return written;
  }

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

  /** Retire every live record of a family at once — the flow lanes' rewind/reset clear. The
   * record's life zeroes in the buffer itself (age >= 0 is always true), so the vertex stage
   * collapses the draw this frame, not at natural expiry. */
  clearFamily(id) {
    const family = this.families[id];
    if (!family) return;
    for (let i = 0; i < family.highWater; i++) {
      if (family.death[i] > this.clock) {
        family.data[i * STRIDE + 7] = 0;
        family.death[i] = 0;
        markDirty(family, i);
      }
    }
    // The killed tail stops drawing now, not at the next commit — rewind semantics are immediate.
    trimHighWater(family, this.clock);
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
    if (!budget) {
      if (family.anyHidden) {
        for (let i = 0; i < top; i++) {
          if (d[i * STRIDE + HIDDEN] !== 0) { d[i * STRIDE + HIDDEN] = 0; markDirty(family, i); }
        }
        family.anyHidden = false;
      }
      return out;
    }
    if (!this._budgetOrder || this._budgetOrder.length < family.capacity) {
      this._budgetOrder = new Int32Array(family.capacity);
      this._budgetDist = new Float64Array(family.capacity);
      this._budgetPos = new Float64Array(family.capacity * 3);
    }
    const order = this._budgetOrder;
    const dist = this._budgetDist;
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
      const dx = x - camX;
      const dy = y - camY;
      const dz = z - camZ;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      // Insertion by descending distance (legacy smoke order); the set changes slowly per frame.
      let b = n - 1;
      while (b >= 0 && dist[b] < distanceSq) {
        order[b + 1] = order[b];
        dist[b + 1] = dist[b];
        b--;
      }
      order[b + 1] = i;
      dist[b + 1] = distanceSq;
      n++;
    }
    const cap = Number.isFinite(budget.cap) ? budget.cap : Infinity;
    const maxArea = Number.isFinite(budget.maxArea) ? budget.maxArea : Infinity;
    const maxScale = Number.isFinite(budget.maxSmokeScale) ? budget.maxSmokeScale : Infinity;
    let area = out.area;
    let index = out.index;
    let hidden = 0;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const o = i * STRIDE;
      const t = (time - d[o + 3]) / d[o + 7];
      const scale = d[o + 12] + (d[o + 13] - d[o + 12]) * spritePuffGrowth(t, d[o + 24]);
      const drawScale = Math.min(maxScale, Math.max(0.01, scale * 1.3));
      let hide = index >= cap;
      if (!hide) {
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
      family.fullDirty = family.highWater > 0 || family.fullDirty;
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
      }
      family.fullDirty = family.highWater > 0 || family.fullDirty;
    }
    this.epoch = this.clock;
  }

  /** Drop every record now (new world / transient clear), or only the named families. */
  clear(ids = null) {
    for (const family of this.familyList()) {
      if (ids && !ids.includes(family.id)) continue;
      family.death.fill(0);
      family.head = 0;
      family.evict = 0;
      family.anyHidden = false;
      family.highWater = 0;
      family.dirtyMin = Infinity;
      family.dirtyMax = -1;
      family.fullDirty = false;
      // Slots at or above the high-water mark are never drawn, and every slot below it is
      // rewritten before the mark passes it again, so the stale records need no upload.
      this._commitFamily(family, this.clock - this.epoch);
    }
  }

  /**
   * Particle-quality migration: new capacity, live records packed to the bottom of it. A
   * downgrade below the live count is an admission event, as in legacy _syncParticleQuality: the
   * strongest residents stay and, among equals, the newest; the kept records keep their order.
   */
  resize(id, capacity) {
    const family = this.families[id];
    if (!family) return false;
    const cap = Math.max(1, Math.floor(capacity || 1));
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
    // old record buffer included) are freed now, as legacy resizeShardStreakCloud does.
    const oldGeometry = family.geometry;
    const geometry = baseGeometryFrom(oldGeometry);
    for (let k = 0; k < ATTRIBUTE_NAMES.length; k++) {
      geometry.setAttribute(ATTRIBUTE_NAMES[k], new THREE.InterleavedBufferAttribute(buffer, 4, k * 4));
    }
    if (family.owner) family.owner.release?.();
    family.mesh.count = 0;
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
    family.activeCapacity = cap;
    family.capacity = cap;
    family.head = 0;
    family.evict = 0;
    family.highWater = keep;
    family.fullDirty = keep > 0;
    family.dirtyMin = Infinity;
    family.dirtyMax = -1;
    return true;
  }

  /**
   * Once per frame: set the clock uniforms and upload the slots written since the last commit
   * (one range per family). Retired records at the top of a family stop being drawn, so its
   * instance count follows the live peak; an all-dead family publishes an empty draw.
   */
  commit() {
    const now = this.clock;
    let anyLive = false;
    for (const family of this.familyList()) {
      trimHighWater(family, now);
      if (family.highWater > 0) anyLive = true;
    }
    if (!anyLive) this.epoch = this.clock;
    // Never on a held frame: records stamped this instant must stay at exactly age 0.
    else if (this.clockMoved && this.clock - this.epoch > EPOCH_REBASE_S) this._rebaseEpoch();
    const rel = this.clock - this.epoch;
    for (const family of this.familyList()) this._commitFamily(family, rel);
  }

  /** Publish one family now (legacy trail streaks were drawn the moment they spawned). */
  commitFamily(id) {
    const family = this.families[id];
    if (family) this._commitFamily(family, this.clock - this.epoch);
  }

  _commitFamily(family, rel) {
    trimHighWater(family, this.clock);
    const u = family.material.uniforms;
    u.uGpTime.value = rel;
    u.uGpSerialCut.value = this.serialCut;
    u.uGpShift.value.set(this.shiftX, this.shiftZ);
    let start = family.dirtyMin;
    // Records written above the drawn count retired before their first draw: nothing to upload.
    let end = Math.min(family.dirtyMax, family.highWater - 1);
    if (family.fullDirty) { start = 0; end = family.highWater - 1; }
    const count = end >= start ? end - start + 1 : 0;
    const active = family.highWater;
    if (family.owner && !family.owner.invalid && !family.owner.disposed) {
      if (count > 0) markDynamicBufferItems(family.owner, 0, start, count);
      commitDynamicBufferOwner(family.owner, active);
    } else {
      family.mesh.count = active;
      if (count > 0) {
        family.buffer.clearUpdateRanges?.();
        family.buffer.addUpdateRange?.(start * STRIDE, count * STRIDE);
        family.buffer.needsUpdate = true;
      }
    }
    if (count > 0) {
      this.stats.uploads++;
      this.stats.uploadFloats += count * STRIDE;
    }
    family.material.visible = active > 0;
    family.dirtyMin = Infinity;
    family.dirtyMax = -1;
    family.fullDirty = false;
  }

  dispose() {
    for (const family of this.familyList()) {
      // Releasing an owner can throw mid-publication; the coordinator then still owns its callback,
      // and one failed release must not strand the other families' GL resources.
      try { family.owner?.release?.(); } catch (_) { /* coordinator keeps the stale callback */ }
      family.owner = null;
      family.mesh.parent?.remove(family.mesh);
      family.mesh.dispose();
      family.geometry.dispose();
      family.material.dispose();
    }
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
    return evaluateGpuRecord(id, family.data, slot, Math.fround(this.clock - this.epoch),
      this.shiftX, this.shiftZ, out, hulls, hulls ? u.uGpHullCount.value : 0,
      id === 'puff' ? u.uGpMaxSmokeScale.value : Infinity, this.serialCut);
  }
}

const _axis = { p: 0, v: 0 };

/**
 * Pure mirror of the family vertex stages over one stored record. `serialCut` is uGpSerialCut:
 * on a held frame, age-0 shard and puff records with a lower spawn serial draw at rest.
 */
export function evaluateGpuRecord(id, data, slot, time, shiftX = 0, shiftZ = 0, out = {}, hulls = null, hullCount = 0, maxSmokeScale = Infinity, serialCut = 0) {
  const o = slot * STRIDE;
  const age = time - data[o + 3];
  const life = data[o + 7];
  if (id === 'puff' && data[o + HIDDEN] > 0.5) return null;
  const stepped = id === 'streak' ? !(age < 0) : (age > 0 || (age === 0 && data[o + SERIAL] < serialCut));
  if (!stepped || age >= life) return null;
  const t = age / life;
  const drag = data[o + 11];
  dampedAxis(data[o], data[o + 4], data[o + 8], drag, age, _axis); out.x = _axis.p + shiftX;
  dampedAxis(data[o + 1], data[o + 5], data[o + 9], drag, age, _axis); out.y = _axis.p;
  dampedAxis(data[o + 2], data[o + 6], data[o + 10], drag, age, _axis); out.z = _axis.p + shiftZ;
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
    out.opacity = Math.max(0, trailStreakOpacity(data[o + 19], t));
  } else {
    const seed = data[o + 24];
    const scale = data[o + 12] + (data[o + 13] - data[o + 12]) * spritePuffGrowth(t, seed);
    const cap = smokeOpacityCapNear(hulls, hullCount, out.x, out.z, scale);
    out.size = scale;
    out.drawScale = Math.max(0.01, Math.min(scale * 1.3, maxSmokeScale));
    out.opacity = Math.max(0, (data[o + 19] + (data[o + 23] - data[o + 19]) * t) * cap);
  }
  return out;
}

export const GPU_PARTICLE_RECORD_STRIDE = STRIDE;
