// ForceSheetField — pooled instanced 3D force geometry for the five powers (POWERS-LOOK-1).
//
// Complements the spark ring (particles/debris/dust/embers) with pooled instanced draws for sculpted,
// non-ring 3D force shapes:
//   - BOW_WALL      (0): curved open 3D pressure front / Plow bulldozer wall / directional shock crest
//   - FLANK_CURTAIN (1): silky tapered 3D intake stream / bow emitter horn / aerodynamic plasma wake
//   - TENSION_CABLE (2): continuous high-tension Pin stake cable / Plow rails and cargo grips
//   - CLAMP_VANE    (3): machined armored harpoon lance / Pin lock-claw / Pull lensing shear / glint
//   - HEAT_SHIMMER  (4): dark carbon surface scorch with fine magma veins / subtle rising thermal mist
//   - LENS_THROAT   (5): deep light-swallowing gravitational cavity throat / fractured ignition spike
//   - PLUME_SHEET   (6): wind-ripped deck dust/grit/smoke sheets (speed >= 0) or boiling fireball lobes (speed < 0)
//
// Architecture:
//   - Frame-immediate sheets submit the sustained prefix. A separate compact draw uses only
//     living entries of the GPU-timed transient ring, in its original slot order.
//   - Zero Sonic rings: BOW_WALL mathematically clamps half-span <= 1.25 rad (< 143 deg total arc).
//   - Zero per-frame allocations; partial dirty-range uploads; premultiplied blending carries additive
//     HDR energy and dark absorption/scorch in the same draw call; precompiled behind the loading veil.
import * as THREE from 'three';
import { VFX_COVER_LANE } from '../../../presentation/vfxAdmissionPriority.js';
import { CoverReservations, coverLedgerForScene } from '../vfxBudget.js';

export const SHEET_SUSTAINED_CAPACITY = 512;
export const SHEET_SUSTAINED_BUDGET = 512;
export const SHEET_TRANSIENT_CAPACITY = 160;
export const SHEET_TRANSIENT_BUDGET = 64;
export const SHEET_CAPACITY = SHEET_SUSTAINED_CAPACITY + SHEET_TRANSIENT_CAPACITY; // 672
export const SHEET_BUDGET_CAPACITY = SHEET_SUSTAINED_CAPACITY + SHEET_TRANSIENT_BUDGET; // 576

export const SHEET_KIND = Object.freeze({
  BOW_WALL: 0,
  FLANK_CURTAIN: 1,
  TENSION_CABLE: 2,
  CLAMP_VANE: 3,
  HEAT_SHIMMER: 4,
  LENS_THROAT: 5,
  PLUME_SHEET: 6,
  ACCRETION: 7,
  // A held, hairline arc at a field's true reach (additive light only, never charged to cover).
  // x0/y0/z0 centre, p1 arc start, p2 radius, p3 arc span, w0 half width.
  BOUNDARY_ARC: 8,
});

const U_SEGS = 32;
const V_SEGS = 6;
const NAMES = ['fA', 'fB', 'fC', 'fD', 'fE', 'fF'];
const STRIDE = 4;
const RECORD_FLOATS = NAMES.length * STRIDE;

const VERTEX = /* glsl */`
attribute vec4 fA; // origin xyz (scene-local), birth
attribute vec4 fB; // kind-specific target/heading/radii (3 floats), life (< -0.5 = sustained)
attribute vec4 fC; // w0, w1, height/jitter, bow/span/aspect
attribute vec4 fD; // birth HDR rgb, kind (0..5)
attribute vec4 fE; // death HDR rgb, matter (0 additive .. 1 premultiplied dark/opaque)
attribute vec4 fF; // alpha, seed, speed/style, ease/strain (ease < -0.1 => ease-in)

uniform float uTime;
uniform float uMotion;
uniform float uRasterHeight;

varying vec2 vUv;
varying vec4 vColor;
varying vec4 vMeta;    // kind, t (life 0..1), seed, matter
varying vec4 vExtra;   // speed/style, ease/strain, alpha, heightRatio
varying vec3 vWorldPos;

const float PI = 3.14159265359;

float hash1(float p) { return fract(sin(p * 127.1 + 311.7) * 43758.5453); }

float easeCurve(float t, float easeParam) {
  if (easeParam < -0.1) return pow(max(1e-4, t), -easeParam);
  float p = easeParam > 0.1 ? easeParam : 2.4;
  return 1.0 - pow(max(1e-4, 1.0 - t), p);
}

void main() {
  float rawLife = fB.w;
  bool isSustained = rawLife < -0.5;
  if ((!isSustained && rawLife <= 1e-4) || fF.x <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vUv = vec2(0.0);
    vColor = vec4(0.0);
    vMeta = vec4(0.0);
    vExtra = vec4(0.0);
    vWorldPos = vec3(0.0);
    return;
  }
  float age = isSustained ? 0.0 : (uTime - fA.w);
  float life = isSustained ? 1.0 : rawLife;
  float t = isSustained ? 0.0 : (age / life);
  if (!isSustained && (age < 0.0 || t >= 1.0)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vUv = vec2(0.0);
    vColor = vec4(0.0);
    vMeta = vec4(0.0);
    vExtra = vec4(0.0);
    vWorldPos = vec3(0.0);
    return;
  }

  float u = position.x; // 0..1 along length / arc
  float v = position.y; // -1..1 across width / skirt
  float kind = fD.w;
  float seed = fF.y;
  float motionT = uMotion > 0.5 ? age : 0.14;
  float clockT = uMotion > 0.5 ? uTime : 0.25;
  vec3 world = fA.xyz;
  float heightRatio = 0.0;

  if (kind == 2.0 && fF.z < 0.0) {
    // Plow. Clip the centreline first, retaining the original phase at
    // the cut. A point behind the eye cannot flare or invert the ribbon.
    vec3 a = (modelViewMatrix * vec4(fA.xyz, 1.0)).xyz;
    vec3 b = (modelViewMatrix * vec4(fB.xyz, 1.0)).xyz;
    bool perspective = projectionMatrix[2][3] < -0.5;
    if (perspective && mix(a.z, b.z, u) > -0.1 && min(a.z, b.z) <= -0.1) {
      u = (-0.1 - a.z) / (b.z - a.z);
    }
    vec3 p = mix(a, b, u);
    // Offset perpendicular to the projected segment at its true depth.
    // No screen divide and no rotation singularity when looking along it.
    vec2 dir = perspective ? a.xy * b.z - b.xy * a.z : b.xy - a.xy;
    vec2 normal = vec2(-dir.y, dir.x) / max(length(dir), 0.0001);
    float px = 2.0 * (perspective ? max(-p.z, 0.1) : 1.0)
      / max(0.001, uRasterHeight * projectionMatrix[1][1]);
    float cap = fF.z < -4.5 ? 3.2 : 5.0;
    float halfW = clamp(0.5 * fC.x, 2.15 * px, cap * px);
    p.xy += normal * (v * halfW);
    gl_Position = projectionMatrix * vec4(p, 1.0);
    vUv = vec2(u, v);
    vColor = vec4(fD.rgb, 1.0);
    vMeta = vec4(kind, 0.0, seed, 0.0);
    vExtra = vec4(fF.z, fF.w, fF.x, -p.z);
    vWorldPos = mix(fA.xyz, fB.xyz, u);
    return;
  }

  if (kind < 0.5) {
    // BOW_WALL (0): open curved 3D pressure front / bulldozer wall. Never a closed ring.
    float heading = fB.x;
    float e = isSustained ? 0.0 : easeCurve(t, fF.w);
    float radius = mix(fB.y, fB.z, e);
    float rawDepth = mix(fC.x, fC.y, t);
    float depth = min(rawDepth, max(2.0, radius * 0.84));
    float halfSpan = clamp(abs(fC.w), 0.08, 1.25); // hard cap < 143 deg total arc (never a ring)
    float angle = heading + (u * 2.0 - 1.0) * halfSpan;
    float arch = sin(u * PI);
    float ripple = sin(u * 12.0 - clockT * 6.8 * max(0.3, abs(fF.z)) + seed * 19.0) * 0.55
      + sin(u * 23.0 + clockT * 4.5 + seed * 7.0) * 0.45;
    float v01 = clamp(v * 0.5 + 0.5, 0.0, 1.0);
    float rLocal = radius + (v01 - 1.0) * depth + ripple * depth * 0.045 * arch * uMotion;
    if (isSustained && fF.w < 0.0) {
      // Shove: a hard outer limit, full depth at the nose, torn thin flanks.
      rLocal = radius - (1.0-v01)*depth*(0.32+0.68*arch)*(0.88+0.12*ripple);
    }
    float yCrest = fC.z * arch * (0.14 + 0.86 * pow(max(1e-4, v01), 1.4));
    yCrest += ripple * fC.z * 0.07 * arch * uMotion;
    world = vec3(fA.x + cos(angle) * rLocal, fA.y + yCrest, fA.z + sin(angle) * rLocal);
    heightRatio = v01 * arch;
  } else if (kind < 1.5) {
    // FLANK_CURTAIN (1): smooth bowed 3D gravitational intake stream / bow horn / aerodynamic wake.
    vec3 p0 = fA.xyz;
    vec3 p1 = fB.xyz;
    vec2 d = p1.xz - p0.xz;
    float len = max(length(d), 1e-3);
    vec2 fwd = d / len;
    vec2 right = vec2(-fwd.y, fwd.x);
    float arch = sin(u * PI);
    float bow = fC.w * arch;
    vec2 tangent = normalize(d + right * (fC.w * PI * cos(u * PI)));
    vec2 side = vec2(-tangent.y, tangent.x);
    float halfW = mix(fC.x, fC.y, u) * 0.5;
    float wave = sin(u * 7.0 - clockT * fF.z * 3.4 + seed * 23.0) * uMotion;
    vec2 centerXZ = mix(p0.xz, p1.xz, u) + right * (bow + wave * halfW * 0.14 * arch);
    float foldY = fC.z * arch * (1.0 - v * v * 0.78);
    vec2 xz = centerXZ + side * (v * halfW);
    world = vec3(xz.x, mix(p0.y, p1.y, u) + foldY, xz.y);
    heightRatio = (1.0 - abs(v)) * arch;
  } else if (kind < 2.5) {
    // TENSION_CABLE (2): continuous taut glowing cable / crackling tractor arc.
    vec3 p0 = fA.xyz;
    vec3 p1 = fB.xyz;
    vec2 d = p1.xz - p0.xz;
    float len = max(length(d), 1e-3);
    vec2 fwd = d / len;
    vec2 side = vec2(-fwd.y, fwd.x);
    float env = sin(u * PI);
    float strain = clamp(fF.w, 0.0, 2.0);
    float crackle = 0.0;
    if (fC.z > 1e-4) {
      float quant = floor(clockT * 26.0) * uMotion;
      float k1 = sin(u * 17.0 + seed * 31.0 + quant * 2.13);
      float k2 = sin(u * 37.0 - seed * 17.0 - clockT * 44.0 * uMotion);
      float k3 = (hash1(floor(u * 10.0) + seed * 53.0 + quant * 0.37) - 0.5) * 2.0;
      crackle = (k1 * 0.45 + k2 * 0.25 + k3 * 0.50) * fC.z * env * (1.0 + strain * 0.45);
    }
    float bow = fC.w * env;
    float halfW = mix(fC.x, fC.y, u) * 0.5 * (1.0 + strain * 0.22);
    vec2 centerXZ = mix(p0.xz, p1.xz, u) + side * (bow + crackle);
    float liftY = fC.z > 1e-4 ? (1.2 + fC.z * 0.24) * env : 0.0;
    world = vec3(centerXZ.x + side.x * v * halfW, mix(p0.y, p1.y, u) + liftY, centerXZ.y + side.y * v * halfW);
    heightRatio = 1.0 - abs(v);
  } else if (kind < 3.5) {
    // CLAMP_VANE (3): sharp machined armored harpoon lance / lock-claw / Pull shear / glint blade.
    float heading = fB.x;
    float e = isSustained ? 0.0 : easeCurve(t, fF.w);
    float dist = mix(fB.y, fB.z, e);
    float bladeLen = mix(fC.x, fC.y, t);
    float armor = smoothstep(0.35, 0.85, fE.w);
    // Machined chisel/spear profile when armored (flat parallel flanks + crisp pointed tip), diamond glint otherwise.
    float taper = mix(sin(u * PI), smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.72, 1.0, u)), armor);
    float bladeHalfW = fC.z * 0.5 * taper;
    vec2 fwd = vec2(cos(heading), sin(heading));
    vec2 side = vec2(-fwd.y, fwd.x);
    float along = (u - 0.5) * bladeLen;
    // Negative style packs -1/range for a Pin in flight. A vertical bolt still has a full-length blade.
    vec2 path = fF.z < 0.0 ? fB.zy * (e - along * fF.z) : vec2(dist + along, 0.0);
    vec2 xz = fA.xz + fwd * path.x + side * (v * bladeHalfW);
    float bevelY = fC.w * (1.0 - abs(v)) * taper;
    world = vec3(xz.x, fA.y + path.y + bevelY, xz.y);
    heightRatio = 1.0 - abs(v);
  } else if (kind < 4.5) {
    // HEAT_SHIMMER (4): dark carbon surface scorch or subtle rising thermal mist afterglow.
    float heading = fB.x;
    float drift = fB.y * (1.0 - pow(max(1e-4, 1.0 - t), 1.8));
    float halfW = mix(fB.z, fC.z, t) * 0.5;
    float len = mix(fC.x, fC.y, t);
    vec2 fwd = vec2(cos(heading), sin(heading));
    vec2 side = vec2(-fwd.y, fwd.x);
    float along = (u - 0.5) * len;
    float swell = sin(u * PI);
    float sway = sin(u * 7.0 - motionT * 3.0 + seed * 17.0) * halfW * 0.14 * swell * uMotion;
    vec2 xz = fA.xz + fwd * (drift + along) + side * (v * halfW * (0.45 + 0.55 * swell) + sway);
    world = vec3(xz.x, fA.y + fC.w * t * swell, xz.y);
    heightRatio = swell * (1.0 - abs(v));
  } else if (kind < 5.5) {
    // LENS_THROAT (5): deep dark gravitational cavity or razor fractured ignition spike.
    float heading = fB.x + (isSustained ? clockT : motionT) * fC.y;
    float r = isSustained ? fB.y : mix(fB.y, fB.z, 1.0 - pow(max(1e-4, 1.0 - t), 2.2));
    float aspect = max(0.35, fC.x);
    vec2 local = vec2((u * 2.0 - 1.0) * r * aspect, v * r);
    float ch = cos(heading);
    float sh = sin(heading);
    vec2 xz = fA.xz + vec2(local.x * ch - local.y * sh, local.x * sh + local.y * ch);
    world = vec3(xz.x, fA.y, xz.y);
    heightRatio = 1.0;
  } else if (kind > 7.5) {
    float a = fB.x + u * fB.z;
    vec2 dir = vec2(cos(a), sin(a));
    world = fA.xyz + vec3(dir.x, 0.0, dir.y) * (fB.y + v * fC.x);
  } else if (kind > 6.5) {
    // Spiral in radius space. Cross sections follow the curve normal so the
    // stream stays continuous and does not fold over the aperture.
    float radius = mix(fB.y, fB.z, u);
    float turn = fC.y * u * (0.28 + 0.72 * u);
    float a = fB.x + turn;
    vec2 ray = vec2(cos(a), sin(a));
    vec2 tangent = vec2(-ray.y, ray.x);
    vec2 normal = normalize(ray * (radius * fC.y * (0.28 + 1.44*u)) + tangent * (fB.y-fB.z));
    float width = min(radius * 0.5, fC.x * (0.32 + 0.68*sin(PI*u)));
    // Roll the outer bank into the footprint and narrow the inner folds.
    width = min(width * (1.0 - 0.34*u*u), max(0.0, fB.y-radius));
    world.xz += ray * radius + normal * (width * v);
    world.y += fC.z * u + v * width * 0.11;
    heightRatio = fC.w; // load on this sector, from the actual contact
  } else {
    // PLUME_SHEET (6): wind-ripped deck dust/grit/smoke sheet (fF.z >= 0) or volumetric boiling fireball lobe (fF.z < 0).
    float heading = fB.x;
    float e = isSustained ? 0.0 : easeCurve(t, fF.w);
    float dist = mix(fB.y, fB.z, e);
    float halfW = mix(fC.x, fC.y, e) * 0.5;
    float len = mix(fC.z, fC.w, e);
    vec2 fwd = vec2(cos(heading), sin(heading));
    vec2 side = vec2(-fwd.y, fwd.x);
    float along = (u - 0.5) * len;
    float arch = sin(u * PI);
    float isFire = fF.z < 0.0 ? 1.0 : 0.0;
    float spread = mix(
      0.36 + 0.64 * pow(max(1e-4, u), 0.55) * (1.0 - smoothstep(0.84, 1.0, u) * 0.35),
      0.52 + 0.48 * pow(max(1e-4, arch), 0.65),
      isFire
    );
    float sway = sin(u * 6.5 - clockT * (3.2 + abs(fF.z)) + seed * 19.0) * halfW * 0.14 * arch * uMotion;
    vec2 xz = fA.xz + fwd * (dist + along) + side * (v * halfW * spread + sway);
    float domeY = min(10.0, halfW * mix(0.20, 0.34, isFire)) * arch * (1.0 - v * v * 0.72);
    world = vec3(xz.x, fA.y + domeY, xz.y);
    heightRatio = arch * (1.0 - abs(v));
  }

  vUv = vec2(u, v);
  float matter = fE.w;
  float cool = isSustained ? 1.0 : mix(pow(max(1e-4, 1.0 - t), 1.35), 1.0 - t * t, matter);
  float fadeIn = isSustained ? 1.0 : mix(0.72, 1.0, smoothstep(0.0, 0.04, t));
  vColor = vec4(mix(fD.rgb, fE.rgb, t) * fadeIn, cool);
  if (kind > 6.5 && kind < 7.5) {
    vec3 dye = mix(fD.rgb, vec3(0.48,0.65,2.25), smoothstep(0.24,0.90,u+seed*0.28-v*0.3));
    vColor.rgb = mix(dye, fE.rgb, smoothstep(0.62,1.0,u));
  }
  vMeta = vec4(kind, t, seed, matter);
  vExtra = vec4(fF.z, fF.w, fF.x, heightRatio);
  // The boundary arc's tick runs along its own length, so it needs the angle and radius.
  if (kind > 7.5) vExtra.xy = vec2(fB.x + u * fB.z, fB.y);
  vWorldPos = world;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
}`;

const FRAGMENT = /* glsl */`
uniform float uTime;
uniform float uMotion;
uniform float uFlash;
uniform vec4 uPlayer; // xz in scene space, y = nearby traffic, w = player radius

varying vec2 vUv;
varying vec4 vColor;
varying vec4 vMeta;
varying vec4 vExtra;
varying vec3 vWorldPos;

float hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
    mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  return noise2(p) * 0.62 + noise2(p * 2.17 + vec2(5.3, -3.1)) * 0.38;
}

float noise1(float x) {
  float i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(fract(sin(i * 127.1) * 43758.5453), fract(sin((i + 1.0) * 127.1) * 43758.5453), f);
}

float gauss(float x, float w) {
  float d = x / max(w, 1e-4);
  return exp(-d * d);
}

void main() {
  float u = vUv.x;
  float v = vUv.y;
  float kind = vMeta.x;
  float lifeT = vMeta.y;
  float seed = vMeta.z;
  float matter = vMeta.w;
  float speed = vExtra.x;
  float strain = vExtra.y;
  float baseAlpha = vExtra.z;
  float heightR = vExtra.w;
  float clock = uMotion > 0.5 ? uTime : 0.25;

  if (kind > 7.5) {
    // A crisp hairline with a slow travelling tick. Alpha 0 under premultiplied blending: pure light.
    float line = exp(-v * v * 18.0);
    float tick = 0.75 + 0.25 * noise1(speed * strain * 0.06 + clock * 0.7);
    float a = line * tick;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor.rgb * baseAlpha * a * (uFlash < 1.0 ? 0.55 : 1.0), 0.0);
    return;
  }

  float hot = 0.0;
  float darkBody = 0.0;
  float cool = vColor.a;
  float hdrCap = 3.4;
  float alphaCap = 0.76;
  vec3 pigmentCol = vColor.rgb * 0.015;
  bool protectPlayer = false;

  // Open negative space only around the threatened ship. The leading lip,
  // spiral seam and fine threads still carry the direction of the force.
  float detail = 1.0;
  if (uPlayer.y > 0.0 && (kind < 1.5 || kind > 6.5)) {
    vec2 d = vWorldPos.xz - uPlayer.xz;
    detail -= 0.76 * uPlayer.y * (1.0 - smoothstep(4.0, 49.0, dot(d,d) / (uPlayer.w*uPlayer.w)));
  }
  if (kind < 0.5) {
    // BOW_WALL: razor-crisp leading compression lip + dark pressure trough + turbulent swept wake.
    protectPlayer = true;
    float endSoft = smoothstep(0.0, 0.20, u) * (1.0 - smoothstep(0.80, 1.0, u));
    float n1 = fbm2(vec2(u * 8.5 + seed * 11.3, v * 2.6 + clock * speed * 3.0));
    float n2 = noise2(vec2(u * 22.0 - seed * 5.7, v * 5.6 + clock * speed * 5.2));
    float edgeWarp = (n1 - 0.5) * 0.24;
    // Razor bright leading compression lip near v = +0.87.
    float ridgeWidth = clamp(fwidth(v)*0.78, 0.085, 0.55);
    float lip = gauss(v - (0.87 + edgeWarp * 0.26), ridgeWidth);
    // Fine hot compression wisps immediately behind the lip.
    float subLip = gauss(v - (0.64 + edgeWarp * 0.40), 0.16) * 0.36 * (0.35 + 0.65 * n2);
    // Recessed dark trough behind the crest for genuine 3D physical thickness.
    float trough = gauss(v - (0.42 + edgeWarp * 0.45), 0.24);
    // Wispy swept turbulent pressure wake fading cleanly to v = -1 (zero hard back edge!).
    float wakeGrad = smoothstep(-0.98, 0.72, v + edgeWarp * 0.8) * (1.0 - smoothstep(0.86, 1.0, v));
    float wisps = pow(clamp(n1 * 0.68 + n2 * 0.32, 1e-4, 1.0), 1.45);
    float breakup = smoothstep(0.05 + lifeT * 0.42, 0.90, n1 * 0.70 + n2 * 0.30 + 0.40);
    float edgeCut = smoothstep(0.0, 0.22, u + (n1 - 0.5) * 0.16) * (1.0 - smoothstep(0.78, 1.0, u + (n1 - 0.5) * 0.16));
    float crestLift = 0.80 + 0.38 * heightR;
    if (strain < 0.0) crestLift *= 0.52 + 0.68 * sin(3.14159265*u);
    hot = (lip * (1.18 + 0.65 * n2) + detail * (subLip + wakeGrad * wisps * 0.34)) * crestLift * edgeCut * (0.45 + 0.55 * breakup);
    darkBody = (wakeGrad * wisps * 0.60 + trough * 0.78) * breakup * endSoft * matter * 0.64 * detail;
    hdrCap = 3.6;
  } else if (kind < 1.5) {
    protectPlayer = true;
    // FLANK_CURTAIN: single silky, tapered turbulent energy/gravity stream (NO 3-rail toothpaste!).
    float ends = smoothstep(0.0, 0.18, u) * (1.0 - smoothstep(0.84, 1.0, u));
    float advect = u * 9.0 - clock * speed * 4.0 + seed * 13.7;
    float n1 = fbm2(vec2(advect, v * 2.4 + seed * 5.1));
    float n2 = noise2(vec2(advect * 2.6, v * 5.5 - seed * 3.3));
    float warp = (n1 - 0.5) * 0.42;
    // Delicate warped core filament + wispy feathered outer shear veil.
    // Preserve integrated light when a strand is narrower than a pixel.
    float pixel = min(1.0, fwidth(v));
    float bodyWidth = sqrt(0.0289 + 0.34 * pixel * pixel);
    float threadWidth = sqrt(0.0064 + 0.34 * pixel * pixel);
    float filament = gauss(v - warp * 0.52, bodyWidth) * (0.17 / bodyWidth);
    float fineThread = gauss(v + warp * 0.38 - 0.12, threadWidth) * (0.044 / threadWidth) * n2;
    float veil = exp(-v * v * 3.2) * (1.0 - smoothstep(0.75, 1.0, abs(v))) * (0.18 + 0.52 * n1);
    float flowPulse = 0.45 + 0.55 * pow(clamp(0.5 + 0.5 * sin(advect * 2.1 + n1 * 3.6), 1e-4, 1.0), 2.0);
    // Stream intensifies naturally toward destination (u -> 1) or tapers cleanly.
    float focus = 0.55 + 0.55 * smoothstep(0.15, 0.85, u);
    hot = ((filament * 0.78 + fineThread) * flowPulse + veil * 0.28 * detail) * focus * ends;
    darkBody = veil * (1.0 - filament * 0.5) * ends * matter * 0.52 * detail;
    hdrCap = 2.6;
  } else if (kind < 2.5 && speed < 0.0) {
    // Two shared rails carry a quiet pulse outwards. Each four-span grip
    // peaks behind its own load. Taper at the free tips, never at a joint.
    bool rail = speed < -4.5;
    float phase = rail ? (u - speed - 5.0) * 0.5 : (u - speed - 1.0) * 0.25;
    float tip = smoothstep(0.0, rail ? 0.11 : 0.24, min(phase, 1.0 - phase));
    float core = mix(0.09, rail ? 0.21 : 0.28, tip);
    float filterW = sqrt(core * core + 0.34 * pow(fwidth(v), 2.0));
    float wire = gauss(v, filterW) * core / filterW;
    float glow = gauss(v, 0.51) * (1.0 - smoothstep(0.62, 1.0, abs(v)));
    float pulse = 0.5 + 0.5 * cos(phase * 8.0 - clock * 4.5);
    float gain = rail ? 0.54 + 0.52 * pulse * pulse : 0.82 + 0.22 * seed;
    hot = (wire + 0.14 * glow) * gain * tip * smoothstep(4.0, 30.0, heightR);
    protectPlayer = true;
    hdrCap = 1.12;
  } else if (kind < 2.5) {
    // TENSION_CABLE: high-contrast braided armored cable or crackling arc.
    alphaCap = 0.94;
    float ends = smoothstep(0.0, 0.02, u) * (1.0 - smoothstep(.98, 1.0, u));
    float av = abs(v);
    float mAmt = clamp(matter, 0.0, 1.0);
    // Armored Pin cable: solid dark steel outer casing + crisp flat-topped inner energy braid (NO bloom blob!).
    float crispCore = 1.0 - smoothstep(0.18, 0.44, av);
    float arcCore = exp(-v * v * 22.0);
    float core = mix(arcCore, crispCore, mAmt);
    // Three crests on the held Pin. Even at full strain they advance less
    // than a third of a cycle per 20 Hz frame. Release and Plow keep their pitch.
    bool armored = mAmt > 0.5;
    float braid = 0.5 + 0.5 * sin(u * (armored ? 18.849556 : 26.0) - clock * max(6.0, speed * 9.0) + seed * 19.0);
    float braidPulse = mix(
      0.68 + 0.62 * pow(clamp(braid, 1e-4, 1.0), 3.0),
      0.72 + 0.42 * smoothstep(0.25, 0.85, braid),
      mAmt
    );
    if (armored) braidPulse += 0.28 * smoothstep(0.92, 1.0, braid) * uMotion;
    float jacket = (1.0 - smoothstep(0.80, 0.98, av)) * ends;
    float rimLine = gauss(av - 0.72, 0.08) * mAmt * 0.28;
    float sheath = exp(-v * v * 4.5) * (1.0 - smoothstep(0.84, 1.0, av));
    float flicker = uFlash < 1.0 ? 0.98 : 0.90 + 0.16 * noise2(vec2(u * 14.0 - clock * 14.0, seed * 9.0));
    hot = (core * mix(1.32 + strain * 0.62, 1.15 + strain * 0.32, mAmt) + rimLine + sheath * 0.22 * (1.0 - mAmt)) * braidPulse * flicker * ends;
    darkBody = jacket * (1.0 - core * 0.30) * mAmt * 0.96;
    pigmentCol = vec3(0.025, 0.045, 0.075);
    hdrCap = mix(3.6, 2.35, mAmt);
  } else if (kind < 3.5) {
    // CLAMP_VANE: crisp machined armored harpoon lance / lock-claw / Pull shear / glint blade.
    alphaCap = 0.94;
    float dAlong = abs(u * 2.0 - 1.0);
    float dAcross = abs(v);
    float armor = smoothstep(0.35, 0.85, matter);
    float diamond = 1.0 - smoothstep(0.76, 1.0, dAlong * 0.56 + dAcross * 0.78);
    float bodyMask = mix(diamond, 1.0 - smoothstep(0.84, 1.0, dAcross), armor);
    // Armored mode: dark machined steel plate with crisp inlaid cyan spine & hairline rim (NO bloom blob!).
    float crispSpine = (1.0 - smoothstep(0.16, 0.38, dAcross)) * (1.0 - smoothstep(0.14, 0.96, dAlong));
    float glintSpine = exp(-v * v * 24.0) * (1.0 - smoothstep(0.14, 1.0, dAlong));
    float razorSpine = mix(glintSpine, crispSpine, armor);
    float edgeRail = gauss(dAcross - 0.72, 0.09) * (1.0 - smoothstep(0.18, 0.92, dAlong)) * armor;
    float bevel = (1.0 - smoothstep(0.12, 1.0, dAcross)) * (1.0 - smoothstep(0.08, 1.0, dAlong));
    hot = (razorSpine * mix(1.38, 1.12, armor) + edgeRail * 0.48 + bevel * 0.24 * (1.0 - armor)) * bodyMask;
    darkBody = bodyMask * (1.0 - razorSpine * 0.28) * matter * 0.96;
    pigmentCol = vec3(0.03, 0.055, 0.09);
    hdrCap = mix(3.6, 2.35, armor);
  } else if (kind < 4.5) {
    // HEAT_SHIMMER: dark charred carbon scorch with razor-fine magma cracks (strain < 0.5)
    // OR subtle translucent settling thermal mist (strain >= 0.5).
    protectPlayer = true;
    vec2 p = vec2(u * 2.0 - 1.0, v);
    float r = length(vec2(p.x * 0.94, p.y * 1.06));
    float n1 = fbm2(vec2(u * 6.0 + seed * 11.1, v * 4.5 + seed * 7.3 - clock * 0.45 * uMotion));
    float n2 = noise2(vec2(u * 16.0 - seed * 4.2, v * 14.0 + seed * 9.7));
    float shape = (1.0 - smoothstep(0.26, 0.95, r + (n1 - 0.5) * 0.48));
    float erode = smoothstep(lifeT * 0.86 - 0.12, lifeT * 0.86 + 0.30, n1 * 0.72 + (1.0 - r) * 0.45);
    if (strain < 0.5) {
      // Dark charred carbon blast mark + razor-thin cooling fracture veins (NEVER a yellow blotch!).
      float n3 = noise2(vec2(u * 28.0 + seed * 8.1, v * 24.0 - seed * 3.7));
      float ridgeA = 1.0 - abs(n2 * 2.0 - 1.0);
      float ridgeB = 1.0 - abs(n3 * 2.0 - 1.0);
      float cracks = (pow(clamp(ridgeA, 1e-4, 1.0), 8.0) + pow(clamp(ridgeB, 1e-4, 1.0), 10.0) * 0.7);
      float emberCool = pow(max(1e-4, 1.0 - lifeT * 1.75), 1.8);
      float coreZone = (1.0 - smoothstep(0.08, 0.68, r));
      darkBody = shape * erode * matter * 0.84;
      hot = cracks * coreZone * emberCool * speed * 0.95;
      hdrCap = 2.0;
    } else {
      // Subtle translucent thermal vapor/heat shimmer — never an opaque white cone!
      float wisp = shape * erode * (0.28 + 0.72 * n2) * (1.0 - smoothstep(0.15, 0.95, abs(v)));
      hot = wisp * 0.34;
      darkBody = wisp * matter * 0.38;
      hdrCap = 1.6;
    }
  } else if (kind < 5.5) {
    // LENS_THROAT: deep dark gravitational cavity (speed < 0.5) OR razor fractured ignition spike.
    protectPlayer = true;
    vec2 p = vec2(u * 2.0 - 1.0, v);
    float r = length(p);
    // Calculate the filter width before dropping lanes in the edge quad.
    float aa = max(fwidth(r), 0.006);
    if (r > 1.0) discard;
    if (speed < 0.5) {
      // Occluding iris, two broken escapement tracks and a hot inner lip.
      float ang = atan(p.y, p.x);
      float turn = ang + clock * 0.42;
      float blade = sin(3.0*turn + 8.0*r + seed*9.0) * 0.74 + sin(8.0*turn + seed*21.0) * 0.26;
      float rim = 0.318 + 0.054*blade;
      float lip = 1.0-smoothstep(0.009,0.026+aa,abs(r-rim));
      float corona = exp(-abs(r-rim)*9.0);
      float cut = smoothstep(-0.36,0.12,sin(5.0*turn+r*5.0));
      float fold = 0.48 + 0.09*blade;
      float track = (1.0-smoothstep(0.01,0.02+aa,abs(r-0.68))) * cut;
      float skirt = (1.0-smoothstep(0.02,0.095+aa,abs(r-fold))) * cut;
      darkBody = (1.0-smoothstep(0.28,0.71,r))*matter;
      pigmentCol = vec3(0.007,0.002,0.025);
      float caustic = smoothstep(-0.51,0.92,cos(turn*2.0 + 3.0*r) + blade*0.28);
      hot = lip*(0.19+caustic*1.23) + corona*(0.06+0.055*blade) + track*0.19 + skirt*0.24;
      pigmentCol += vec3(0.13,0.006,0.29)*corona;
      hdrCap = 2.6;
    } else {
      // Fractured ignition nucleus: razor cross-flares + tight pinpoint (NEVER a soft round halo).
      float flareA = exp(-abs(p.y) * 16.0) * exp(-abs(p.x) * 3.2);
      float flareB = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 3.6) * 0.72;
      float diag = exp(-abs(p.x - p.y) * 18.0) * exp(-r * 4.0) * 0.42;
      float nucleus = exp(-r * r * 28.0) * 1.4;
      float n = noise2(p * 6.0 + seed * 13.0);
      hot = (nucleus + (flareA + flareB + diag) * (0.75 + 0.45 * n)) * (1.0 - smoothstep(0.76, 1.0, r));
      darkBody = 0.0;
      hdrCap = 4.2;
    }
  } else if (kind > 6.5) {
    protectPlayer = true;
    // The material coordinate advances faster as radius falls.
    float flow = u*(1.64-0.64*u) - clock*speed*0.68 + seed*7.0;
    float eddy = noise2(vec2(flow*6.0, v*1.7 + seed*17.0));
    float q = v + (eddy-0.5)*0.43 + 0.14*sin(12.0*u+seed*32.0);
    float filament = abs(q + 0.115*sin(flow*15.0+seed));
    float thread = abs(q - 0.35 + 0.16*sin(flow*11.0+2.0));
    float aa = clamp(fwidth(q)*0.78, 0.012, 0.48);
    float seam = 1.0-smoothstep(0.012,0.049+aa,filament);
    float lace = 1.0-smoothstep(0.006,0.025+aa,thread);
    float bank = (1.0-smoothstep(0.11,0.38+aa,abs(q+0.36))) * (0.3+0.7*eddy);
    float silk = noise2(vec2(flow*11.0, q*11.0+seed*31.0));
    float veil = max(0.0,1.0-q*q);
    float fade = smoothstep(0.0,0.24,u)*(1.0-smoothstep(0.91,1.0,u))*(1.0-smoothstep(0.68,1.0,abs(v)));
    float glow = veil*veil*(0.05+silk*silk*0.4);
    // Gaps travel with the material. A caught body opens a hot
    // shoulder at the outer end while the rest of the field stays thin.
    float clump = smoothstep(0.34,0.68,eddy*0.69+silk*0.31);
    float bite = heightR * (1.0-smoothstep(0.0,0.27,abs(u-0.15)));
    float glint = clamp(clump*clump + bite, 0.0, 1.0);
    hot = fade * (seam*(0.13+1.17*glint) + detail*(lace*(0.05+0.59*clump)
      + bank*glint*0.48 + glow*(0.22+0.72*glint))) * (0.62+0.52*u+bite);
    darkBody = fade * veil * matter * (0.19+0.54*glint) * detail;
    pigmentCol = vec3(0.017,0.006,0.045);
  } else {
    // PLUME_SHEET (6): wind-ripped deck dust/grit/smoke (speed >= 0) OR volumetric boiling fireball (speed < 0).
    protectPlayer = true;
    alphaCap = 0.84;
    vec2 p = vec2(u * 2.0 - 1.0, v);
    if (speed < 0.0) {
      // Volumetric boiling fireball lobe: incandescent white-yellow heart -> fierce orange flame -> dark soot curls.
      alphaCap = 0.88;
      float bSpd = abs(speed);
      float r = length(vec2(p.x * 0.90, p.y * 1.00));
      float adv = clock * bSpd * 1.6 * uMotion;
      float n1 = fbm2(vec2(u * 4.2 - adv + seed * 11.7, v * 3.4 + seed * 7.3));
      float n2 = fbm2(vec2(u * 8.6 + n1 * 1.4 + seed * 5.3, v * 7.4 - adv * 1.3 + n1 * 1.1 - seed * 9.1));
      float n3 = noise2(vec2(u * 16.0 - adv * 2.0 + seed * 3.1, v * 14.0 + seed * 13.7));
      float turb = n1 * 0.50 + n2 * 0.36 + n3 * 0.14;
      float warpR = r + (turb - 0.5) * 0.52;
      float bodyMask = (1.0 - smoothstep(0.22, 0.98, warpR))
        * smoothstep(lifeT * 0.88 - 0.22, lifeT * 0.88 + 0.32, turb * 0.78 + (1.0 - r) * 0.46);
      if (bodyMask <= 0.0) discard;
      float heatCurve = pow(max(0.0, 1.0 - lifeT * 1.04), 1.12);
      float coreZone = (1.0 - smoothstep(0.08, 0.92, warpR));
      float flameCells = pow(clamp(turb * 1.32, 1e-4, 1.0), 1.55);
      float hotSeams = pow(clamp(1.0 - abs(n2 * 2.0 - 1.0), 1e-4, 1.0), 2.6) * coreZone;
      hot = (coreZone * (0.42 + flameCells * 1.45) + hotSeams * 0.95) * bodyMask * heatCurve * (0.72 + 0.42 * bSpd);
      float sootMask = bodyMask * clamp(0.42 + lifeT * 0.72 + (1.0 - coreZone) * 0.52 - hot * 0.24, 0.16, 1.0);
      darkBody = sootMask * matter * 0.92;
      pigmentCol = mix(vec3(0.11, 0.06, 0.042), vec3(0.05, 0.046, 0.044), clamp(lifeT * 1.25, 0.0, 1.0));
      hdrCap = 4.4;
    } else {
      // Wind-ripped deck dust / rock grit / billowing detonation smoke sheet.
      // Domain-warped fluid fbm turbulence + fine grit flecks (NO combed hair stripes, NO solid opaque rugs!).
      alphaCap = 0.58;
      float wSpd = max(0.3, speed);
      float adv = clock * wSpd * 1.35 * uMotion;
      vec2 baseUv = vec2(u * 2.9 - adv * 0.55 + seed * 13.1, v * 2.4 + seed * 6.7);
      float w1 = fbm2(baseUv);
      float w2 = fbm2(baseUv * 1.9 + vec2(w1 * 1.65 - adv * 0.6, w1 * 1.35 + seed * 4.1));
      float wisps = fbm2(vec2(u * 5.2 - adv * 1.1 + w2 * 1.1, v * 4.4 - w1 * 1.2 + seed * 8.3));
      // Soft ragged cloud envelope: feathered tail, turbulent rolling front, eroded irregular sides.
      float cloudNoise = w1 * 0.45 + w2 * 0.35 + wisps * 0.20;
      float alongMask = smoothstep(0.0, 0.34, u + (w1 - 0.5) * 0.36)
        * (1.0 - smoothstep(0.68, 1.0, u + (w2 - 0.5) * 0.32));
      float acrossMask = 1.0 - smoothstep(0.24, 0.94, abs(v) + (cloudNoise - 0.5) * 0.58);
      float dissolve = smoothstep(lifeT * 0.84 - 0.20, lifeT * 0.84 + 0.38, cloudNoise * 0.82 + 0.20);
      float billow = alongMask * acrossMask * dissolve * smoothstep(0.18, 0.84, cloudNoise);
      if (billow <= 0.0) discard;
      float grit = pow(clamp(noise2(vec2(u * 26.0 - adv * 2.6 + seed * 17.0, v * 20.0 + seed * 11.0)), 1e-4, 1.0), 4.5);
      // Warm directional light catch on leading turbulent curls + airborne grit glints.
      float frontCurl = smoothstep(0.32, 0.78, u) * (1.0 - smoothstep(0.80, 0.98, u));
      float curlRim = frontCurl * pow(clamp(w2 * 0.65 + wisps * 0.35, 1e-4, 1.0), 1.9) * 0.72;
      darkBody = billow * matter * 0.78;
      hot = billow * (curlRim + grit * 0.95) * pow(max(0.0, 1.0 - lifeT * 0.85), 1.2);
      pigmentCol = vColor.rgb * (0.48 + 0.42 * w2 + 0.22 * wisps);
      hdrCap = 2.4;
    }
  }

  float totalAlpha = clamp(darkBody * baseAlpha * cool, 0.0, alphaCap);
  vec3 hdrLight = vColor.rgb * hot * baseAlpha * cool * uFlash;
  float over = max(0.0, hot - 0.88);
  vec3 whiteLift = vec3(1.0, 0.96, 0.92) * (over * over) * baseAlpha * cool * uFlash * 0.34;
  vec3 col = min(hdrLight + whiteLift, vec3(hdrCap));
  col += pigmentCol * totalAlpha;

  if (protectPlayer && uPlayer.w > 0.0) {
    float dPlayer = length(vWorldPos.xz - uPlayer.xz);
    float keepClear = mix(0.16 - 0.13 * uPlayer.y, 1.0,
      smoothstep(uPlayer.w * (0.75 + 0.45 * uPlayer.y), uPlayer.w * (2.1 + 0.8 * uPlayer.y), dPlayer));
    if (kind > 0.5 && kind < 1.5) keepClear = mix(1.0, keepClear, uPlayer.y);
    col *= keepClear;
    totalAlpha *= keepClear;
  }

  if (max(max(col.r, max(col.g, col.b)), totalAlpha) < 0.003) discard;
  gl_FragColor = vec4(col, totalAlpha);
}`;

/**
 * Field edges, cables, claws, throats and the hot core of a blast are the readable picture: they
 * are charged but never refused. Outer flame, dust, smoke, scorch and haze give way.
 */
function sheetLane(s) {
  if (s.kind === SHEET_KIND.HEAT_SHIMMER) return VFX_COVER_LANE.RESIDUAL;
  if (s.kind !== SHEET_KIND.PLUME_SHEET) return VFX_COVER_LANE.FORCE;
  if (!(s.speed < 0)) return VFX_COVER_LANE.RESIDUAL;
  return s.p3 === 0 ? VFX_COVER_LANE.FORCE : VFX_COVER_LANE.MATERIAL;
}

/** Project the bounds a sheet sweeps over its life, from the same numbers its vertex stage reads. */
function projectSheet(ledger, kind, x, y, z, p1, p2, p3, w0, w1, height, bow, speed, ease) {
  if (kind === SHEET_KIND.FLANK_CURTAIN || kind === SHEET_KIND.TENSION_CABLE) {
    const ax = (p1 - x) / 2, ay = (p2 - y) / 2, az = (p3 - z) / 2;
    let mean = (Math.abs(w0) + Math.abs(w1)) / 2, widest = Math.max(Math.abs(w0), Math.abs(w1));
    if (kind === SHEET_KIND.TENSION_CABLE) {
      const strain = 1 + Math.max(0, Math.min(2, ease)) * 0.22;
      const hairline = speed < 0 ? 3.5 * ledger.pixelSize(x + ax, y + ay, z + az) : 0;
      mean = Math.max(mean * strain, hairline); widest = Math.max(widest * strain, hairline);
    }
    const reach = Math.abs(bow) + Math.abs(height);
    return ledger.project(x + ax, y + ay, z + az, ax, ay, az, widest / 2 + reach,
      (2 * Math.hypot(ax, az) + Math.abs(bow)) * mean);
  }
  if (kind === SHEET_KIND.LENS_THROAT) {
    const r = Math.max(p2, p3), aspect = Math.max(0.35, w0);
    return ledger.project(x, y, z, 0, 0, 0, r * Math.max(1, aspect), Math.PI * r * r * aspect);
  }
  if (kind === SHEET_KIND.ACCRETION) {
    const r = Math.max(p2, p3);
    const length = Math.hypot(p2 - p3, Math.abs(w1) * (p2 + p3) / 2);
    // 0.753 is the mean of the taper 0.32 + 0.68 sin(pi u).
    return ledger.project(x, y, z, 0, 0, 0, r, length * 2 * Math.min(r / 2, w0) * 0.753);
  }
  const hx = Math.cos(p1), hz = Math.sin(p1);
  if (kind === SHEET_KIND.BOW_WALL) {
    const span = Math.max(0.08, Math.min(1.25, Math.abs(bow)));
    const outer = Math.max(p2, p3);
    const depth = Math.min(Math.max(w0, w1), Math.max(2, outer * 0.84));
    const inner = Math.min(p2, p3) * Math.cos(span) - depth;
    const mid = (inner + outer) / 2, side = outer * Math.sin(span);
    return ledger.project(x + hx * mid, y, z + hz * mid, -hz * side, 0, hx * side,
      Math.max((outer - inner) / 2, Math.abs(height)), 2 * span * outer * depth);
  }
  // Vane, shimmer and plume: a strip travelling along its heading.
  let from = p2, to = p3, length = Math.max(w0, w1), width = Math.abs(height);
  if (kind === SHEET_KIND.CLAMP_VANE && speed < 0) {
    const half = 0.5 * (1 - length * speed);
    return ledger.project(x + hx * p3 / 2, y + p2 / 2, z + hz * p3 / 2, hx * p3 * half, p2 * half, hz * p3 * half,
      width / 2, length * width);
  }
  if (kind === SHEET_KIND.HEAT_SHIMMER) { from = 0; to = p2; width = Math.max(p3, height); }
  else if (kind === SHEET_KIND.PLUME_SHEET) { length = Math.max(height, bow); width = Math.max(w0, w1); }
  const mid = (from + to) / 2, half = (Math.abs(to - from) + length) / 2;
  return ledger.project(x + hx * mid, y, z + hz * mid, hx * half, 0, hz * half, width / 2, length * width);
}

function sheetGridGeometry(uSegments = U_SEGS, vSegments = V_SEGS) {
  const g = new THREE.InstancedBufferGeometry();
  const cols = uSegments + 1;
  const rows = vSegments + 1;
  const pos = new Float32Array(cols * rows * 3);
  const idx = new Uint16Array(uSegments * vSegments * 6);
  let p = 0;
  for (let iu = 0; iu <= uSegments; iu++) {
    const u = iu / uSegments;
    for (let iv = 0; iv <= vSegments; iv++) {
      const v = (iv / vSegments) * 2 - 1;
      pos[p++] = u;
      pos[p++] = v;
      pos[p++] = 0;
    }
  }
  let k = 0;
  for (let iu = 0; iu < uSegments; iu++) {
    for (let iv = 0; iv < vSegments; iv++) {
      const a = iu * rows + iv;
      const b = a + rows;
      idx[k++] = a; idx[k++] = b; idx[k++] = a + 1;
      idx[k++] = b; idx[k++] = b + 1; idx[k++] = a + 1;
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

function makeSheetBatch(root, material, name, capacity, { geometry = sheetGridGeometry(), transient = false } = {}) {
  // A sustained sheet changes as one record. Transients keep independent dirty
  // spans, so moving a lingering sheet need not re-upload its colors.
  const arrays = transient ? sheetArrays(capacity) : null;
  const stream = transient ? null : new THREE.InstancedInterleavedBuffer(
    new Float32Array(capacity * RECORD_FLOATS), RECORD_FLOATS,
  ).setUsage(THREE.DynamicDrawUsage);
  const attrs = NAMES.map((attribute, i) => {
    const attr = stream ? new THREE.InterleavedBufferAttribute(stream, STRIDE, i * STRIDE)
      : new THREE.InstancedBufferAttribute(arrays[i], STRIDE).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(attribute, attr);
    return attr;
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 17;
  mesh.visible = false;
  geometry.instanceCount = 0;
  root.add(mesh);
  return { mesh, geometry, arrays, attrs, stream, span: { start: 0, count: 0 }, first: 0 };
}

function setSheetCount(batch, count) {
  batch.geometry.instanceCount = count;
  batch.mesh.visible = count > 0;
}

function addSheetUpdate(attr, start, count) {
  if (count === 0) return;
  // Keep an earlier update if a frame was prepared and the renderer skipped its draw.
  const pending = attr.updateRanges[0];
  const end = pending ? Math.max(start + count, pending.start + pending.count) : start + count;
  if (pending) start = Math.min(start, pending.start);
  attr.clearUpdateRanges();
  attr.addUpdateRange(start, end - start);
  attr.needsUpdate = true;
}

function sheetArrays(capacity) {
  return NAMES.map(() => new Float32Array(capacity * STRIDE));
}

export function createForceSheetMaterial() {
  return new THREE.ShaderMaterial({
    name: 'SF_Kit_ForceSheets',
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uMotion: { value: 1 },
      uFlash: { value: 1 },
      uPlayer: { value: new THREE.Vector4(0, 0, 0, 0) },
      uRasterHeight: { value: 720 },
    },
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
  });
}

/** Reusable emit record — fill and pass to `emit` or `emitSustained` with zero per-call allocations. */
export function sheetSpec() {
  return {
    x0: 0, y0: 1.0, z0: 0, birth: 0,
    p1: 0, p2: 0, p3: 0, life: 0.3,
    w0: 4, w1: 4, height: 2, bow: 0,
    r0: 1, g0: 1, b0: 1, kind: SHEET_KIND.BOW_WALL,
    r1: 0.2, g1: 0.2, b1: 0.2, matter: 0,
    alpha: 1, seed: 0, speed: 1, ease: 2.4,
  };
}

export class ForceSheetField {
  constructor(scene, { capacity = SHEET_CAPACITY, sustainedCapacity = SHEET_SUSTAINED_CAPACITY, name = 'SF_Kit_ForceSheets' } = {}) {
    this.capacity = Math.max(4, capacity);
    this.sustainedCapacity = Math.min(sustainedCapacity, this.capacity - 1);
    this.transientBase = this.sustainedCapacity;
    this.transientCapacity = this.capacity - this.transientBase;

    this.arrays = sheetArrays(this.capacity);
    this.material = createForceSheetMaterial();
    this.root = new THREE.Object3D();
    this.root.name = `${name}_Root`;
    this.sustained = makeSheetBatch(this.root, this.material, name, this.sustainedCapacity);
    // Sibling draw order preserves the original premultiplied blend order.
    this.straight = makeSheetBatch(this.root, this.material, `${name}_Straight`, this.sustainedCapacity,
      { geometry: sheetGridGeometry(1, 2) });
    const viewport = new THREE.Vector4();
    this.straight.mesh.onBeforeRender = renderer => {
      renderer.getCurrentViewport(viewport);
      this.material.uniforms.uRasterHeight.value = Math.max(1, viewport.w);
      this.material.uniformsNeedUpdate = true;
    };
    this.trailing = makeSheetBatch(this.root, this.material, `${name}_Trailing`, this.sustainedCapacity);
    this.transient = makeSheetBatch(this.root, this.material, `${name}_Transient`, this.transientCapacity,
      { transient: true });
    this.batches = [this.sustained, this.straight, this.trailing, this.transient];
    this.mesh = this.sustained.mesh;
    this.geometry = this.sustained.geometry;
    this.attrs = this.sustained.attrs;

    this.sustainedCursor = 0;
    this.prevSustainedCount = 0;
    this.straightCount = 0;
    this.trailingCount = 0;
    this.cursor = 0;
    this.highWater = 0;
    this.time = 0;
    this.transientDirty = false;
    this.nextTransientChange = Infinity;
    this.transientDirtyStarts = new Int32Array(NAMES.length);
    this.transientDirtyEnds = new Int32Array(NAMES.length);
    this.emitted = 0;
    this.endTimes = new Float32Array(this.transientCapacity);
    this.lanes = new Uint8Array(this.transientCapacity);
    // Sheets share the view's cover ledger with the particle pool and the sprite buckets.
    this.ledger = coverLedgerForScene(scene);
    this.cover = new CoverReservations(this.ledger, this.transientCapacity);
    this._coverView = this.ledger.viewSerial;
    this._budgetActive = false;
    if (scene && typeof scene.add === 'function') scene.add(this.root);
  }

  setBudgetActive(active) {
    this._budgetActive = !!active;
  }

  get sustainedRemaining() {
    const cap = this._budgetActive ? Math.min(this.sustainedCapacity, SHEET_SUSTAINED_BUDGET) : this.sustainedCapacity;
    return Math.max(0, cap - this.sustainedCursor);
  }

  setPlayer(x, z, radius) {
    const u = this.material.uniforms.uPlayer.value;
    if (Number.isFinite(x) && Number.isFinite(z) && radius > 0) u.set(x, 0, z, radius);
    else u.set(0, 0, 0, 0);
  }

  setTraffic(pressure) {
    const u = this.material.uniforms.uPlayer.value;
    u.y = u.w > 0 ? Math.min(1, Math.max(0, pressure)) : 0;
  }

  /** Reset frame-immediate sustained slice before running per-frame sustain emitters. */
  beginSustained() {
    this.sustainedCursor = 0;
    this.straightCount = 0;
    this.trailingCount = 0;
    this.ledger.sheets.begin();
    if (this._coverView !== this.ledger.viewSerial) this._reseatCover();
  }

  /** The view moved: place every held sheet again from its stored record. */
  _reseatCover() {
    this._coverView = this.ledger.viewSerial;
    const { heads, next } = this.cover;
    const [A, B, C, D, , F] = this.arrays;
    for (let b = 0; b < heads.length; b++) {
      for (let id = heads[b]; id >= 0; id = next[id]) {
        const o = (this.transientBase + id) * STRIDE;
        projectSheet(this.ledger, D[o + 3], A[o], A[o + 1], A[o + 2], B[o], B[o + 1], B[o + 2],
          C[o], C[o + 1], C[o + 2], C[o + 3], F[o + 2], F[o + 3]);
        this.cover.reseat(id);
      }
    }
  }

  _writeSlot(arrays, slotIdx, s, lifeOverride) {
    const o = slotIdx * STRIDE;
    const [A, B, C, D, E, F] = arrays;
    A[o] = s.x0; A[o + 1] = s.y0; A[o + 2] = s.z0; A[o + 3] = s.birth;
    B[o] = s.p1; B[o + 1] = s.p2; B[o + 2] = s.p3; B[o + 3] = lifeOverride;
    C[o] = s.w0; C[o + 1] = s.w1; C[o + 2] = s.height; C[o + 3] = s.bow;
    D[o] = s.r0; D[o + 1] = s.g0; D[o + 2] = s.b0; D[o + 3] = s.kind;
    E[o] = s.r1; E[o + 1] = s.g1; E[o + 2] = s.b1; E[o + 3] = s.matter;
    F[o] = s.alpha; F[o + 1] = s.seed; F[o + 2] = s.speed; F[o + 3] = s.ease;
  }

  /** Emit a frame-immediate sustained sheet (valid only for this frame — zero lag/ghosting). */
  emitSustained(s) {
    return this._emitSustained(s, false);
  }

  /** An equal-width cable with zero bow and lift can use the straight ribbon. */
  emitStraightSustained(s) {
    const straight = s.kind === SHEET_KIND.TENSION_CABLE && s.w0 === s.w1 && s.height === 0 && s.bow === 0;
    return this._emitSustained(s, straight);
  }

  _emitSustained(s, straight) {
    if (this.sustainedRemaining === 0) return -1;
    const i = this.sustainedCursor++;
    this._writeSlot(this.arrays, i, s, -1.0);
    // Plow emits one contiguous ribbon run. Preserve ordering if a caller emits another run.
    if (straight && this.trailingCount === 0) this.straightCount++;
    else if (this.straightCount > 0) this.trailingCount++;
    // A held power is the readable picture: always drawn, charged to this frame only.
    // A hairline boundary covers next to nothing and is not charged.
    if (s.kind !== SHEET_KIND.BOUNDARY_ARC) {
      this._project(s);
      this.ledger.chargeFrame(this.ledger.sheets);
    }
    this.emitted++;
    return i;
  }

  _project(s) {
    projectSheet(this.ledger, s.kind, s.x0, s.y0, s.z0, s.p1, s.p2, s.p3,
      s.w0, s.w1, s.height, s.bow, s.speed, s.ease);
  }

  // A blast admission reads only this fixed-size ring. The maximum sheet
  // width approximates the footprint over its life, including delayed births.
  plumeAreaNear(x, z, radius, time) {
    const [origin, path, shape, material, , style] = this.arrays;
    this.recentBlastCount = 0;
    let area = 0;
    for (let i = 0; i < this.highWater; i++) {
      if (this.endTimes[i] <= time) continue;
      const o = (this.transientBase + i) * STRIDE;
      if (material[o + 3] !== SHEET_KIND.PLUME_SHEET) continue;
      const r = Math.max(shape[o], shape[o + 1]);
      if ((origin[o] - x) ** 2 + (origin[o + 2] - z) ** 2 >= (r + radius) ** 2) continue;
      area += Math.PI * r * r;
      // Keep scheduled smoke in the area budget, but count just one hot
      // centre per detonation for the much shorter flash and debris budget.
      const age = time - origin[o + 3];
      if (style[o + 2] < 0 && path[o + 2] === 0 && age >= -0.0001 && age < 0.22) this.recentBlastCount++;
    }
    return area;
  }

  /**
   * Emit a GPU-timed one-shot sheet into the transient ring buffer. Returns -1 when a decorative
   * sheet is refused: too many layers already overlap there, or only live contact sheets are left
   * to overwrite. A contact sheet is never refused, and replaces another live one only when the
   * whole ring is live contact sheets.
   */
  emit(s) {
    const ringCap = this._budgetActive
      ? Math.min(this.transientCapacity, SHEET_TRANSIENT_BUDGET)
      : this.transientCapacity;
    if (ringCap <= 0) return -1;
    const lane = sheetLane(s);
    let rel = this.cursor % ringCap;
    this.cover.expire(this.time);
    this._project(s);
    const decorative = lane < VFX_COVER_LANE.FORCE;
    if (decorative && !this.ledger.admits(lane)) return -1;
    let tries = ringCap;
    while (tries > 0 && this.lanes[rel] >= VFX_COVER_LANE.FORCE && this.endTimes[rel] > this.time) {
      rel = (rel + 1) % ringCap;
      tries--;
    }
    // A full lap leaves rel back on the cursor slot, which a contact sheet may take.
    if (tries === 0 && decorative) return -1;
    this.cursor = (rel + 1) % ringCap;
    if (rel + 1 > this.highWater) this.highWater = rel + 1;
    const slotIdx = this.transientBase + rel;
    this._writeSlot(this.arrays, slotIdx, s, s.life);
    this.endTimes[rel] = s.birth + s.life;
    this.lanes[rel] = lane;
    this.cover.reserve(rel, s.birth + s.life, this.time);
    this.transientDirty = true;
    this.emitted++;
    return slotIdx;
  }

  update(time, { reducedMotion = false, reducedFlash = false, budgetActive = null } = {}) {
    const previousTime = this.time;
    this.time = time;
    if (typeof budgetActive === 'boolean') this._budgetActive = budgetActive;
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uMotion.value = reducedMotion ? 0 : 1;
    u.uFlash.value = reducedFlash ? 0.56 : 1;

    const B = this.arrays[1];
    if (this.sustainedCursor < this.prevSustainedCount) {
      for (let i = this.sustainedCursor; i < this.prevSustainedCount; i++) {
        B[i * STRIDE + 3] = 0;
      }
    }
    this.prevSustainedCount = this.sustainedCursor;
    const leading = this.sustainedCursor - this.straightCount - this.trailingCount;
    this._publishSustained(this.sustained, 0, leading);
    this._publishSustained(this.straight, leading, this.straightCount);
    this._publishSustained(this.trailing, leading + this.straightCount, this.trailingCount);
    const sheetTime = Math.fround(time);
    if (this.transientDirty || sheetTime >= this.nextTransientChange || time < previousTime) {
      this._publishTransients(sheetTime);
    }
    this.cover.expire(time);
    if (this.nextTransientChange === Infinity) this.cover.clear(); // nothing live and nothing due
    return this.sustainedCursor > 0 || this.transient.geometry.instanceCount > 0;
  }

  _publishSustained(batch, first, count) {
    setSheetCount(batch, count);
    if (!count) return;
    batch.first = first;
    const { stream, span } = batch;
    const dst = stream.array;
    let out = 0;
    for (let row = first * STRIDE, end = (first + count) * STRIDE; row < end; row += STRIDE) {
      for (let i = 0; i < NAMES.length; i++) {
        const src = this.arrays[i];
        dst[out++] = src[row]; dst[out++] = src[row + 1];
        dst[out++] = src[row + 2]; dst[out++] = src[row + 3];
      }
    }
    // Always replace the full visible prefix, including after a skipped draw.
    // The next growth rewrites the newly exposed rows before drawing them.
    span.count = out;
    stream.updateRanges[0] = span;
    stream.needsUpdate = true;
  }

  _publishTransients(time) {
    const batch = this.transient;
    let count = 0;
    let next = Infinity;
    const starts = this.transientDirtyStarts.fill(this.transientCapacity * STRIDE);
    const ends = this.transientDirtyEnds.fill(0);
    for (let slot = 0; slot < this.highWater; slot++) {
      const input = (this.transientBase + slot) * STRIDE;
      const birth = this.arrays[0][input + 3];
      const end = this.endTimes[slot];
      if (!(end > time && this.arrays[1][input + 3] > 0) || !Number.isFinite(birth)) continue;
      if (birth > time) {
        next = Math.min(next, birth);
        continue;
      }
      next = Math.min(next, end);
      const output = count++ * STRIDE;
      for (let a = 0; a < batch.arrays.length; a++) {
        const from = this.arrays[a];
        const to = batch.arrays[a];
        for (let c = 0; c < STRIDE; c++) {
          const offset = output + c;
          if (to[offset] === from[input + c]) continue;
          to[offset] = from[input + c];
          starts[a] = Math.min(starts[a], offset);
          ends[a] = offset + 1;
        }
      }
    }
    for (let a = 0; a < batch.attrs.length; a++) {
      if (ends[a] > starts[a]) addSheetUpdate(batch.attrs[a], starts[a], ends[a] - starts[a]);
    }
    setSheetCount(batch, count);
    this.transientDirty = false;
    this.nextTransientChange = next;
  }

  /** Floating-origin rebase: shift every active sustained and transient anchor. */
  reproject(dx, dz) {
    if (!dx && !dz) return;
    const shiftRange = (arrays, start, count) => {
      const [A, B, , D] = arrays;
      for (let i = start; i < start + count; i++) {
        const o = i * STRIDE;
        A[o] += dx;
        A[o + 2] += dz;
        const kind = D[o + 3];
        if (kind === SHEET_KIND.FLANK_CURTAIN || kind === SHEET_KIND.TENSION_CABLE) {
          B[o] += dx;
          B[o + 2] += dz;
        }
      }
    };
    const sCount = Math.max(this.sustainedCursor, this.prevSustainedCount);
    shiftRange(this.arrays, 0, sCount);
    shiftRange(this.arrays, this.transientBase, this.highWater);
    for (const batch of this.batches) {
      const count = batch.geometry.instanceCount;
      if (!count) continue;
      if (batch.stream) {
        this._publishSustained(batch, batch.first, count);
      } else {
        shiftRange(batch.arrays, 0, count);
        addSheetUpdate(batch.attrs[0], 0, count * STRIDE);
        addSheetUpdate(batch.attrs[1], 0, count * STRIDE);
      }
    }
    if (this.highWater > 0) {
      this.transientDirty = true;
    }
  }

  clear() {
    this.beginSustained();
    this.time = 0;
    this.prevSustainedCount = 0;
    this.cursor = 0;
    this.highWater = 0;
    this.transientDirty = false;
    this.nextTransientChange = Infinity;
    this.endTimes.fill(0);
    this.cover.clear();
    const B = this.arrays[1];
    for (let i = 3; i < B.length; i += STRIDE) B[i] = 0;
    for (const batch of this.batches) setSheetCount(batch, 0);
  }

  dispose() {
    this.cover.clear();
    this.ledger.sheets.begin();
    this.root.removeFromParent();
    for (const batch of this.batches) batch.geometry.dispose();
    this.material.dispose();
  }
}
