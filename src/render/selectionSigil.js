// src/render/selectionSigil.js — the ORRERY selection sigil.
//
// The action-RPG "this one" marker, as a SpaceFace instrument. INF-045's flat ring said *where* the
// lock is, never what the game thought of it, and a thin torus at 1.18x hull radius reads as debug
// chrome the moment a fight gets busy. This is the successor: a ground-plane astrolabe deck, drawn
// entirely from light, that assembles itself onto a subject and then keeps working.
//
// WHY A SINGLE QUAD AND NOT GEOMETRY. Every element here is an analytic 2D shape in the flight
// plane: rings, arc segments, a graduated scale, radial hairlines, regular polygons, L-brackets.
// A tessellated version would need thousands of vertices to stay crisp at a chase camera and would
// still alias. An SDF fragment program is exact at every zoom, costs one draw call, and — because
// edges antialias against screen derivatives rather than a fixed pixel width — the hairline scale
// keeps its designed weight whether the target is a hull filling the screen or a distant speck.
// This is the same argument the force-surface language makes, applied to a flat object.
//
// WHY IT IS NOT A SOFT CARD. It is a world-space object lying in the flight plane, not a
// camera-facing quad, and it is not a card: there is no radial-alpha blob standing in for the
// object. The wash under the instrument is a designed pool with a crisp inner rim, and every other
// layer is a hard-edged analytic figure.
//
// LAYERING (outermost first). Brackets sit outside a graduated bezel rail; the rail carries a
// 96-division scale and a travelling index arm; two counter-rotating arc cages turn inside it; a
// 48/49 vernier pair beats against itself; the class emblem holds the centre. No two layers share a
// radius band, so nothing z-fights and the eye reads depth from the ordering alone.
//
// CLASS IS SHAPE FIRST, TINT SECOND. hostile/friendly/cargo are three different emblems, so the
// marker is legible in greyscale, under any colour-vision, and to a player who never looks at the
// HUD bracket. Tint reinforces; it never carries the information alone. The class reuses
// the selection rule, so the world circle and the target panel cannot disagree.
//
// ACCESSIBILITY. `motionReduce` pins every phase to zero and completes the assembly instantly: the
// fully-arranged instrument is strictly MORE information than the animated one, so reduced motion
// loses nothing but movement. `flashReduce` drops hot-core radiance and the travelling acquire
// ring while leaving every figure at full strength. Nothing here dims as an animation channel
// (VFX standard B17): arrival and departure are structural — the layers draw themselves outward
// from the centre and retract inward again.

import * as THREE from 'three';

import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { createTargetTruth, projectTargetTruth } from '../combat/targetTruth.js';
import { presentedXZ } from './frameView.js';
import { latchTargetWithinReach } from '../ui/line/model.js';
import { resolveVfxAccessibilityProfile } from './vfxAccessibility.js';


export const SELECTION_SIGIL_RENDER_ORDER = 18;
// The dark ink is its own early draw: it lands on the floor just after floorMarks (2.5) and before
// trails (4), the rope and the combat sprites (9-13), so nothing airborne is ever darkened by it.
// The lit paint stays plain additive at the old orders and adds on top.
export const SELECTION_SIGIL_INK_RENDER_ORDER = 2.6;

/**
 * Radius fit. The instrument is authored in normalized plane units and scaled to the body, so the
 * fit is a fixed multiple rather than slope+bias: that keeps the whole layout scale-invariant,
 * which is why one shader serves a cargo pod and a capital hull. The flat multiple is also what
 * the shader's uHull contract assumes — the marked hull's edge always lands at the same fraction of
 * the instrument, so the socket rim is always exactly on the silhouette.
 */
export const SIGIL_RADIUS_SCALE = 3.0;
export const SIGIL_RADIUS_MIN = 6;
// A circle wider than the screen cannot be read, so a capital hull's ring stops at 80 WU (about
// three quarters of the default frame's width across) and the hull fills more of it instead.
export const SIGIL_RADIUS_MAX = 80;

/** Departure is a structural reverse of the arrival order, not a dissolve. */
export const SIGIL_RETRACT_SECONDS = 0.34;

export const SIGIL_CLASS = Object.freeze({
  HOSTILE: 'hostile',
  FRIENDLY: 'friendly',
  CARGO: 'cargo',
});

const CLASS_CODE = Object.freeze({ hostile: 0, friendly: 1, cargo: 2 });

export const PALETTE = Object.freeze({
  // hostile = red; friendly = the game's own focus (blue: a lesson or objective pointing at it);
  // cargo = any other object (gray).
  hostile: Object.freeze({ primary: 0xff2a3d, secondary: 0xff9a80 }),
  // Blue leans cyan and gray leans cool so both stay in their colour family when the light-adding
  // blend lands on the orange Foundry floor (a plain blue went violet there, a plain gray peach).
  friendly: Object.freeze({ primary: 0x2eaaff, secondary: 0xb4e4ff }),
  // Lifted to about 0.9 luminance and edged in dark ink (SIGIL_FRAG's `ink`), so the gray reads as
  // plainly as the red on a light shaft or the tan floor.
  cargo: Object.freeze({ primary: 0xc6d6ea, secondary: 0xf0f6ff }),
});

// A hitch must not teleport the instrument through its own assembly.
const MAX_STEP_SECONDS = 0.1;
const TINT_TAU_SECONDS = 0.09;
// The vernier pointer's mechanism: hold at the mark, snap past it, rock back, hold again.
const VERNIER_DETENTS = 30; // 12 degrees = two ticks of the 60-tick chronometer bezel
const VERNIER_HOLD_SECONDS = 0.40;
const VERNIER_MOVE_SECONDS = 0.22;

const _primaryTo = new THREE.Color();
const _secondaryTo = new THREE.Color();

/**
 * Classify a subject for the sigil. Shares the HUD's shape policy verbatim.
 * @returns {string} one of SIGIL_CLASS.
 */
export function classifySelectionSubject(entity, hostile, focus = false) {
  if (!entity) return SIGIL_CLASS.CARGO;
  if (focus) return SIGIL_CLASS.FRIENDLY;
  return hostile ? SIGIL_CLASS.HOSTILE : SIGIL_CLASS.CARGO;
}

/** Object circles are smaller than a hostile's: one graduated ring at about 0.8x. */
export const SIGIL_OBJECT_SCALE = 0.8;
/**
 * Layer heights. The circle lies UNDER the hull, never through it: a presented hull's lowest point is
 * about SIGIL_HULL_BASE_RADII of its radius below its origin, the floating bezel layer hangs 0.4 to 1.2
 * WU below that point (a bigger hull hangs it lower), and the deck layer (the gear rings
 * posts) lies a few WU lower still, so the chase camera gets parallax between the two without either
 * layer cutting the body.
 */
export const SIGIL_HULL_BASE_RADII = 0.24;
export const SIGIL_RUNE_GAP_MIN = 0.4;
export const SIGIL_RUNE_GAP_MAX = 1.2;
export const SIGIL_PARALLAX_MIN = 1.5;
export const SIGIL_PARALLAX_MAX = 5;

/** {deck, rune, parallax}: local y of the deck layer and the rune layer for a presented body radius. */
export function sigilLayerHeights(bodyRadius) {
  const raw = Number(bodyRadius);
  const body = Number.isFinite(raw) && raw > 0 ? raw : 6;
  const base = -SIGIL_HULL_BASE_RADII * body;
  const gap = Math.min(SIGIL_RUNE_GAP_MAX, Math.max(SIGIL_RUNE_GAP_MIN, SIGIL_RUNE_GAP_MIN + body * 0.02));
  const parallax = Math.min(SIGIL_PARALLAX_MAX, Math.max(SIGIL_PARALLAX_MIN, body * 0.1));
  const rune = base - gap;
  return { deck: rune - parallax, rune, parallax };
}
/** The hostile circle's outer ring breathes on this period (seconds). */
export const SIGIL_BREATH_SECONDS = 1.2;
/** An object pick past the Line's reach: the clockwork runs at this fraction of its speed (near-stalled). */
export const SIGIL_OUT_CLOCK = 0.2;
/** Object circles are the same marker at low intensity. */
export const SIGIL_OBJECT_ALPHA = 0.55;

const _truth = createTargetTruth();
const _drawn = { x: 0, z: 0 };

/**
 * The live subject entity, or null. The live SELECTION wins, and the engaged gun target only
 * subjects when there is no live selection, so the guns never fire at a ship with no mark anywhere.
 * Both answers come from the ONE target-truth projection (generation-safe, sensor-true: a
 * cloak-hidden hull gets no mark).
 */
function resolveSubjectEntity(state) {
  const player = (state && state.player) || null;
  const entities = state && state.entities;
  if (!player || !entities || typeof entities.get !== 'function') return null;
  const truth = projectTargetTruth(state, _truth);
  const selId = truth.selectedId;
  const selection = selId != null ? resolveWorldPresentationEntity(state, selId) : null;
  if (selection && selection.alive && selection.pos) return selection;
  const gunId = truth.effectiveGunTargetId != null && truth.effectiveGunTargetId !== selId
    ? truth.effectiveGunTargetId : null;
  const engaged = gunId != null ? entities.get(gunId) : null;
  return engaged && engaged.alive && engaged.pos ? engaged : null;
}

/**
 * Who is marked, and where the hull is DRAWN this frame (the frame record's presented pose, never
 * the sim position). A body that is not drawn gets no mark. An active swarm fight returns null.
 *
 * @returns {{id, x, z, radius, klass}|null} world-space subject, or null when unmarked.
 */
export function resolveSelectionSigil(state) {
  const r = resolveSelectionSigilSubject(state);
  if (r) r.reach = r.klass === SIGIL_CLASS.CARGO ? selectionReach(state, r.id) : null;
  return r;
}

/**
 * The one drop rule for "is this lock still drawn": the sigil subject without the reach read. The
 * camera pull uses this so it releases on the same frame the mark does. Returns {id,x,z,radius,klass}
 * at the drawn pose, or null.
 */
export function selectionSigilDrawn(state) {
  return resolveSelectionSigilSubject(state);
}

function resolveSelectionSigilSubject(state) {
  const player = (state && state.player) || null;
  // Blue: the game's own pointing. The one owner today is the authored onboarding trainer that the
  // flyby focus lease holds (player.flybyFocus {active, targetId}; the body carries
  // data.onboardingTraining and data.trainingFocusEligible). A Tab lock always wins over it.
  if (player && player.targetId == null) {
    const lease = player.flybyFocus;
    const body = lease && lease.active && lease.targetId != null
      ? resolveWorldPresentationEntity(state, lease.targetId) : null;
    if (body && body.alive !== false && body.pos
      && body.data && body.data.onboardingTraining === true && body.data.trainingFocusEligible === true
      && presentedXZ(state, body, _drawn)) {
      return {
        id: body.id, x: _drawn.x, z: _drawn.z,
        radius: Math.max(2, Number(body.radius) || 6),
        klass: SIGIL_CLASS.FRIENDLY,
      };
    }
  }
  const subject = resolveSubjectEntity(state);
  if (!subject || !subject.pos || !presentedXZ(state, subject, _drawn)) return null;
  return {
    id: subject.id,
    x: _drawn.x,
    z: _drawn.z,
    radius: Math.max(2, Number(subject.radius) || 6),
    // A Tab lock carries the sim's own verdict (player.targetKind: the same chooser that picked it),
    // so the colour never depends on a second hostility guess made here from partial mirror data.
    klass: player && subject.id === player.targetId && (player.targetKind === 'hostile' || player.targetKind === 'object')
      ? (player.targetKind === 'hostile' ? SIGIL_CLASS.HOSTILE : SIGIL_CLASS.CARGO)
      : classifySelectionSubject(subject, isHostileToPlayer(subject, player && player.team, state)),
  };
}

export const REACH_IN = 'in-reach';
export const REACH_OUT = 'out-of-reach';

/**
 * Is the Shift-Tab object pick inside the Line's reach? Only an object pick (player.targetKind
 * 'object') has an answer; a hostile (Tab) or any other mark returns null. Same reach read and
 * same test the sim's acquisition admission and the Line caption use (latchTargetWithinReach),
 * so the ring and the F refusal can never disagree, and it needs no F press or fresh receipt.
 */
export function selectionReach(state, targetId) {
  const player = state && state.player;
  if (!player || player.targetKind !== 'object' || targetId == null || player.targetId !== targetId) return null;
  const entities = state.entities;
  const target = entities && typeof entities.get === 'function' ? entities.get(targetId) : null;
  if (!target || !target.pos || !player.pos) return null;
  return latchTargetWithinReach(state, player, target) ? REACH_IN : REACH_OUT;
}

export function sigilRadius(entityRadius, scale = SIGIL_RADIUS_SCALE) {
  const raw = Number(entityRadius);
  const base = Number.isFinite(raw) && raw > 0 ? raw : 6;
  const mul = Number.isFinite(scale) && scale > 0 ? scale : SIGIL_RADIUS_SCALE;
  return Math.min(SIGIL_RADIUS_MAX, Math.max(SIGIL_RADIUS_MIN, base * mul));
}

const SIGIL_VERT = /* glsl */`
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Neon clockwork. A machined mechanism laid on the floor under the unit: dark worn-metal bodies (the
// soft ink draw) inlaid with neon (the additive draw). DECK layer: an outer gear ring with cog teeth,
// small idler gears around the rim (hostile only) and an inner toothed ring turning the other way.
// UPPER layer (lifted, so the chase camera gets parallax): a chronometer bezel with major and minor
// ticks that turns in discrete escapement steps (a tick lights as it passes the fixed pointer), and a
// ratchet escapement wheel with spokes at the hub that steps the opposite way. Bright points race along
// the tooth outlines and rails; the mechanism spins up from fast to its resting cadence as it engages and
// the neon lights as it locks. Out of reach: dashed neon, dim, the mechanism near-stalled (see setSubject).
// Everything is procedural from uniforms; there are no particles on the CPU and no per-frame allocation.
const SIGIL_FRAG = /* glsl */`
precision highp float;
varying vec2 vP;

uniform vec3  uPrimary;
uniform vec3  uSecondary;
uniform float uKlass;   // 0 hostile, 1 focus (blue), 2 object (gray)
uniform float uPhase;
uniform float uStepped; // the escapement angle: holds, snaps one detent, rocks back, holds
uniform float uAge;
uniform float uInstant;
uniform float uRetract;
uniform float uFlash;
uniform float uHull;
uniform float uGain;
uniform float uLayer;   // 0 deck, 1 upper
uniform float uBreath;  // 0..1, the outer gear's slow pulse
uniform float uOut;     // 1 = an object pick past the Line's reach: quiet, dashed neon
uniform float uInkOnly; // 1 = the early dark-metal draw (over), 0 = the lit neon draw (additive)

const float TAU = 6.28318530718;
const float PI = 3.14159265359;
float gpx;
vec3 L;
float ink;
float dashM;
float Q;
float T;

float gPixel(vec2 p) { return max(length(dFdx(p)), length(dFdy(p))) * 0.75 + 1e-6; }
float stroke(float d, float w) { return 1.0 - smoothstep(max(w - gpx, 0.0), w + gpx, d); }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
float sg(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * t);
}

// Tooth profile, 0..1 over one pitch. kind 0 = cog (flat top, flat root, ramped flanks), 1 = ratchet.
float prof(float x, float kind) {
  float f = fract(x);
  float cog = smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.38, 0.5, f));
  float saw = min(f / 0.85, (1.0 - f) / 0.15);
  return kind < 0.5 ? cog : saw;
}
// Signed distance to a toothed disc (negative inside). N must be a whole number so the seam closes.
float gearSD(float r, float ang, float a, float N, float base, float h, float kind) {
  float rg = base + h * prof((ang - a) / TAU * N, kind);
  float f = r - rg;
  float s = gpx / 0.75;
  float g = length(vec2(dFdx(f), dFdy(f)));
  // The slope correction is only trustworthy next to the edge; far from it the estimate fans into rays.
  g = mix(s, max(g, s), 1.0 - smoothstep(0.012, 0.04, abs(f)));
  return f * s / g;
}

// Dark worn metal: a solid body with a soft shadow beyond it, never a crisp black drawing.
void metal(float sd, float halo) {
  float inside = 1.0 - smoothstep(-gpx * 1.5, gpx * 1.5, sd);
  float soft = (1.0 - smoothstep(0.0, halo, sd)) * 0.5;
  ink = max(ink, max(inside * 0.9, soft));
}

// A light packet running along a path: a hot head, a short fading tail. th is the 0..1 path parameter,
// n whole packets per path, lap laps per second, dir +-1, seg the path length per packet in plane units.
float pk(float th, float n, float lap, float dir, float seg) {
  float p = fract(n * (th - dir * T * lap));
  float t = dir > 0.0 ? 1.0 - p : p;
  float tail = exp(-t * 5.0) * (1.0 - smoothstep(0.7, 1.0, t));
  float dt = t * seg / 0.032;
  return tail * 0.8 + exp(-dt * dt) * 2.2;
}

// A thin neon tube: hot near-white core, coloured body and glow.
void neonX(float d, float w, float lvl, float dash) {
  if (d > w * 9.0) return;
  float core = stroke(d, w * 0.36);
  float body = stroke(d, w);
  float glow = exp(-d / (w * 2.2)) * 0.26;
  L += (uPrimary * (body * 0.8 + glow) * lvl + mix(uSecondary, vec3(1.0), 0.72) * core * (0.45 + 0.55 * lvl)) * (mix(1.0, dashM, dash) * Q);
}
// Rails and rings dash when out of reach; machined outlines (teeth, ticks, spokes) stay whole so they never break into odd marks.
void neon(float d, float w, float lvl) { neonX(d, w, lvl, 1.0); }
void neonF(float d, float w, float lvl) { neonX(d, w, lvl, 0.0); }
void neonP(float d, float w, float base, float th, float n, float lap, float dir, float seg) {
  neonX(d, w, base + pk(th, n, lap, dir, seg), 1.0);
}
void neonPF(float d, float w, float base, float th, float n, float lap, float dir, float seg) {
  neonX(d, w, base + pk(th, n, lap, dir, seg), 0.0);
}

void main() {
  gpx = gPixel(vP);
  float r = length(vP);
  if (r > 0.995) discard;
  float ang = atan(vP.y, vP.x);
  float th = ang / TAU + 0.5;
  bool hostile = uKlass < 0.5;
  bool focus = uKlass > 0.5 && uKlass < 1.5;
  bool object = uKlass > 1.5;

  // Retraction folds the mechanism back inward; arrival is the spin-up below, so the reveal is quick.
  float e = uInstant > 0.5 ? 1.0 : clamp(uAge / 0.24, 0.0, 1.0);
  float front = (1.0 - pow(1.0 - e, 2.4)) * 1.02 * uRetract;
  float shown = 1.0 - smoothstep(front - 0.05, front, r);
  if (shown <= 0.001) discard;

  T = uPhase * 1.6;
  float ph = uPhase;
  float lockK = uInstant > 0.5 ? 1.0 : smoothstep(0.08, 0.30, uAge);
  // Engaging: every ring starts well ahead of its cadence and decelerates onto it (angle offset, zero at rest).
  float spin = uInstant > 0.5 ? 0.0 : 7.0 * pow(1.0 - clamp(uAge / 0.28, 0.0, 1.0), 2.0);
  Q = (object ? 0.72 : 1.0) * mix(0.3, 1.0, lockK);
  dashM = uOut > 0.5 ? step(0.4, fract(th * 16.0)) : 1.0;
  L = vec3(0.0);
  ink = 0.0;
  float breathe = hostile ? 0.9 + 0.2 * uBreath : 1.0;

  if (uLayer < 0.5) {
    // A faint plate under the whole mechanism so the neon never sits straight on a light floor.
    ink = max(ink, (1.0 - smoothstep(0.78, 0.80, r)) * 0.2);

    // Outer gear ring: cog teeth, turning slowly one way.
    float nO = object ? 24.0 : (focus ? 30.0 : 36.0);
    float sdO = gearSD(r, ang, ph * 0.32 + spin, nO, 0.935, 0.05, 0.0);
    metal(max(sdO, 0.885 - r), 0.05);
    neonPF(abs(sdO), 0.0115, 0.6 * breathe, th, object ? 2.0 : 3.0, 0.31, 1.0, TAU * 0.96 / (object ? 2.0 : 3.0));
    neonP(abs(r - 0.91), 0.0058, 0.45, th, 2.0, 0.22, -1.0, TAU * 0.91 * 0.5);
    neon(abs(r - 0.885), 0.0045, 0.4);

    if (!object) {
      // Inner toothed ring turning the other way.
      float nI = hostile ? 24.0 : 18.0;
      float sdI = gearSD(r, ang, -(ph * 0.5 + spin * 1.4), nI, 0.595, 0.04, 0.0);
      metal(max(sdI, 0.515 - r), 0.04);
      neonPF(abs(sdI), 0.0095, 0.6, th, 2.0, 0.4, -1.0, TAU * 0.62 * 0.5);
      neon(abs(r - 0.515), 0.0045, 0.35);
    }
    if (hostile) {
      // Three small idler gears around the rim, each turning against its neighbours.
      float sec = TAU / 3.0;
      float k = floor((ang - PI * 0.5) / sec + 0.5);
      float ca = PI * 0.5 + k * sec;
      vec2 pq = vP - vec2(cos(ca), sin(ca)) * 0.715;
      float rr = length(pq);
      float aa = atan(pq.y, pq.x);
      float sdS = gearSD(rr, aa, ph * 0.9 + spin * 1.3, 12.0, 0.062, 0.026, 0.0);
      float inS = 1.0 - step(0.14, rr);
      sdS = mix(1.0, sdS, inS);
      metal(sdS, 0.03);
      neonPF(abs(sdS), 0.0075, 0.55 * inS, aa / TAU + 0.5, 1.0, 0.5, 1.0, TAU * 0.07);
      neon(abs(rr - 0.026) + (1.0 - inS), 0.006, 0.7);
    }
  } else {
    // Chronometer bezel: 60 ticks, every fifth a long one. The ring steps in escapement detents.
    float rail1 = 0.795;
    float rail2 = 0.865;
    metal(abs(r - 0.83) - 0.035, 0.045);
    neonP(abs(r - rail1), 0.0045, 0.4, th, 3.0, 0.16, -1.0, TAU * 0.8 / 3.0);
    neonP(abs(r - rail2), 0.0045, 0.4, th, 3.0, 0.2, 1.0, TAU * 0.865 / 3.0);
    float aB = uStepped;
    float x = (ang - aB) / TAU * 60.0;
    float idx = floor(x + 0.5);
    float df = abs(fract(x + 0.5) - 0.5);
    float major = mod(idx, 5.0) < 0.5 ? 1.0 : 0.0;
    float len = mix(0.03, 0.062, major);
    float dT = df * TAU * r / 60.0;
    float dR = max(abs(r - (rail2 - len * 0.5)) - len * 0.5, 0.0);
    float dTick = length(vec2(dT, dR));
    // The tick that sits at the fixed pointer (screen top) lights; as the ring snaps, each passing tick lights.
    float ptr = -PI * 0.5;
    float world = idx * TAU / 60.0 + aB;
    float diff = abs(mod(world - ptr + PI, TAU) - PI);
    float hit = exp(-pow(diff / (TAU / 60.0 * 0.8), 2.0));
    float runs = pk(th, 2.0, 0.18, 1.0, TAU * 0.83 * 0.5) * 0.45;
    neonF(dTick, 0.0046, mix(0.42, 0.7, major) + hit * 1.7 + runs);
    // Fixed pointer chevron.
    vec2 qp = rot(vP, -ptr);
    float dPtr = min(sg(qp, vec2(0.915, -0.03), vec2(0.868, 0.0)), sg(qp, vec2(0.915, 0.03), vec2(0.868, 0.0)));
    neonF(dPtr, 0.0055, 1.15);

    // Hub: a ratchet escapement wheel on three spokes, stepping the opposite way to the bezel.
    float aW = -uStepped * (5.0 / 3.0); // one 20 degree tooth per 12 degree detent
    float sdW = gearSD(r, ang, aW, 18.0, 0.19, 0.06, 1.0);
    metal(sdW, 0.035);
    neonPF(abs(sdW), 0.0085, 0.65, th, 1.0, 0.6, 1.0, TAU * 0.24);
    neon(abs(r - 0.06), 0.005, 0.8);
    float sec = TAU / 3.0;
    float a0 = aW + PI * 0.5;
    float kk = floor((ang - a0) / sec + 0.5);
    vec2 qs = rot(vP, -(a0 + kk * sec));
    neonF(sg(qs, vec2(0.06, 0.0), vec2(0.20, 0.0)), 0.0045, 0.6);
    if (!object) neonP(abs(r - 0.42), 0.0045, 0.32, th, 2.0, 0.27, 1.0, TAU * 0.42 * 0.5);
  }

  if (uOut > 0.5) {
    // Out of the Line's reach: the same mechanism, desaturated and dim, its neon dashed, near-stalled.
    float grey = dot(L, vec3(0.2126, 0.7152, 0.0722));
    L = vec3(grey) * 0.5;
    ink *= 0.5;
  }

  if (uInkOnly > 0.5) {
    // Metal draw: premultiplied over, only darkens.
    float inkA = clamp(ink, 0.0, 1.0) * 0.78 * shown;
    if (inkA <= 0.001) discard;
    gl_FragColor = vec4(vec3(12.0, 15.0, 22.0) / 255.0 * inkA, inkA);
  } else {
    // Neon draw: plain additive light (alpha 1 so AdditiveBlending's source-alpha factor is a no-op).
    gl_FragColor = vec4(L * shown * uGain, 1.0);
  }
}
`;

export class SelectionSigil {
  constructor(scene = null) {
    const geometry = new THREE.PlaneGeometry(2, 2, 1, 1);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.ShaderMaterial({
      name: 'sf-selection-sigil',
      uniforms: {
        uPrimary: { value: new THREE.Color(PALETTE.friendly.primary) },
        uSecondary: { value: new THREE.Color(PALETTE.friendly.secondary) },
        uKlass: { value: CLASS_CODE.friendly },
        uPhase: { value: 0 },
        uStepped: { value: 0 },
        uAge: { value: 1 },
        uInstant: { value: 0 },
        uRetract: { value: 1 },
        uFlash: { value: 1 },
        uBreath: { value: 0.5 },
        uOut: { value: 0 },
        uInkOnly: { value: 0 },
        // Explicit: all four draws share one GL program, so an unset uLayer would inherit the last draw's value.
        uLayer: { value: 0 },
        uHull: { value: 1 / SIGIL_RADIUS_SCALE },
        // The selected body is the combat subject. Keep the instrument below the
        // radiance of a weapon contact so chips, shield hits and attached tools
        // remain readable inside it at the gameplay camera.
        uGain: { value: 1.0 },
      },
      vertexShader: SIGIL_VERT,
      fragmentShader: SIGIL_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      // The lit paint only adds light, so these two layers stay commutative with the other additive
      // effects. The dark ink is separate early draws (inkDeck / inkUpper below), premultiplied over.
      blending: THREE.AdditiveBlending,
      // rtScene is linear HDR and a raw ShaderMaterial never receives three's tonemapping chunk,
      // so this program writes linear radiance deliberately: the rails sit near 1.0 and the hot
      // figures run past 2.0, which is what the selective bright-pass feeds on. Nothing is clamped
      // flat, and nothing is authored as a flat bright sticker either.
      toneMapped: false,
    });
    // A planar additive surface cannot contribute from a back-face pass. See planarAdditivePolicy.
    material.forceSinglePass = true;

    const mesh = new THREE.Mesh(geometry, material);
    // Upper layer: the same plane lifted a little, sharing every uniform cell but its layer id, so the
    // bezel layer parallaxes against the deck under the tilted camera. One extra draw, no extra state.
    const upperMaterial = material.clone();
    upperMaterial.uniforms = { ...material.uniforms, uLayer: { value: 1 } };
    upperMaterial.forceSinglePass = true;
    const upper = new THREE.Mesh(geometry, upperMaterial);
    upper.name = 'sf-selection-sigil-upper';
    upper.position.y = SIGIL_PARALLAX_MIN;
    upper.frustumCulled = false;
    upper.renderOrder = SELECTION_SIGIL_RENDER_ORDER + 1;
    mesh.add(upper);
    // The ink-only twins of both layers: same geometry and shared uniforms, drawn early (2.6) so the dark
    // edge sits on the floor beneath trails, rope and combat sprites. Premultiplied "over".
    const makeInk = (layer) => {
      const m = material.clone();
      m.uniforms = { ...material.uniforms, uLayer: { value: layer }, uInkOnly: { value: 1 } };
      m.name = 'sf-selection-sigil-ink';
      m.forceSinglePass = true;
      m.blending = THREE.CustomBlending;
      m.blendEquation = THREE.AddEquation;
      m.blendSrc = THREE.OneFactor;
      m.blendDst = THREE.OneMinusSrcAlphaFactor;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
      const o = new THREE.Mesh(geometry, m);
      o.name = 'sf-selection-sigil-ink';
      o.frustumCulled = false;
      o.renderOrder = SELECTION_SIGIL_INK_RENDER_ORDER + layer * 0.01;
      return o;
    };
    const inkDeck = makeInk(0);
    const inkUpper = makeInk(1);
    inkUpper.position.y = SIGIL_PARALLAX_MIN;
    mesh.add(inkDeck);
    mesh.add(inkUpper);
    this._inkUpper = inkUpper;
    this._inks = [inkDeck, inkUpper];
    this._upper = upper;
    mesh.name = 'sf-selection-sigil';
    mesh.userData.presentationRole = 'target-instrument';
    // A selection must answer immediately; prepare this live material before flight handoff.
    mesh.userData.spacefaceOpeningImmediateFirstUse = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = SELECTION_SIGIL_RENDER_ORDER;
    mesh.visible = false;
    if (scene && typeof scene.add === 'function') scene.add(mesh);

    this.mesh = mesh;
    this._u = material.uniforms;
    this._x = 0;
    this._z = 0;
    this._radius = 0;
    this._id = null;
    this._klass = SIGIL_CLASS.FRIENDLY;
    this._tintTarget = null;
    this._tintSettled = false;
    this._clock = 0;
    // Reduced motion freezes the clock itself rather than only the arrival: uPhase is the only
    // driver of the rotating cages and the travelling index arm, so advancing it would keep the
    // instrument moving under a preference that asked it not to.
    this._motionReduce = false;
    this._age = 0;
    this._retract = 1;
    this._parallax = SIGIL_PARALLAX_MIN;
    this._vernierHold = 0;
    this._vernierMove = 1;
    this._vernierIndex = 0;
    this._accessibilityId = '';
    this._disposed = false;
  }

  _applyAccessibility(settings) {
    const profile = resolveVfxAccessibilityProfile(settings);
    if (profile.id === this._accessibilityId) return;
    this._accessibilityId = profile.id;
    const reducedMotion = profile.id === 'reduced-motion' || profile.id === 'reduced-motion-and-flash';
    this._u.uInstant.value = reducedMotion ? 1 : 0;
    this._motionReduce = reducedMotion;
    // flashOpacityScale is the shared authored answer for "this much less radiance". Identity —
    // every figure, every graduation, the whole emblem — is untouched by it.
    this._u.uFlash.value = profile.flashOpacityScale;
  }

  _tint(klass, dt) {
    const palette = PALETTE[klass] || PALETTE[SIGIL_CLASS.FRIENDLY];
    this._u.uKlass.value = CLASS_CODE[klass] != null ? CLASS_CODE[klass] : CLASS_CODE.friendly;
    // The authored class is true the moment it is handed over; only the PALETTE eases. Diagnostics
    // and the emblem branch must never lag a frame behind what the player is actually locked on.
    this._klass = klass;
    if (this._tintTarget === klass && this._tintSettled) return;
    _primaryTo.set(palette.primary);
    _secondaryTo.set(palette.secondary);
    this._tintTarget = klass;
    if (dt <= 0) {
      this._u.uPrimary.value.copy(_primaryTo);
      this._u.uSecondary.value.copy(_secondaryTo);
      this._tintSettled = true;
      return;
    }
    // Exponential ease ONTO the palette, with k derived from dt so the move takes the same wall
    // time at 30 fps and 144 fps. Interpolating from a one-time snapshot instead is the trap: with
    // a fixed from, a fixed to and a fixed k, lerp returns one constant intermediate colour every
    // frame and the tint stalls one step from the target forever.
    const k = 1 - Math.exp(-dt / TINT_TAU_SECONDS);
    this._u.uPrimary.value.lerp(_primaryTo, k);
    this._u.uSecondary.value.lerp(_secondaryTo, k);
    this._tintSettled = Math.max(
      Math.abs(this._u.uPrimary.value.r - _primaryTo.r),
      Math.abs(this._u.uSecondary.value.g - _secondaryTo.g),
    ) < 1 / 255;
  }

  // The vernier pointer's mechanism. It holds at a mark, snaps one detent past it with a mechanical
  // overshoot, rocks back, and holds again — the instrument has a moving part, not only rotors.
  _stepVernier(dt) {
    const detent = (Math.PI * 2) / VERNIER_DETENTS;
    if (this._u.uInstant.value > 0.5) {
      this._u.uStepped.value = this._vernierIndex * detent;
      return;
    }
    this._vernierHold += dt;
    if (this._vernierHold >= VERNIER_HOLD_SECONDS) {
      this._vernierHold -= VERNIER_HOLD_SECONDS;
      this._vernierIndex = (this._vernierIndex + 1) % VERNIER_DETENTS;
      this._vernierMove = 0;
    }
    if (this._vernierMove < 1) {
      this._vernierMove = Math.min(1, this._vernierMove + dt / VERNIER_MOVE_SECONDS);
      const x = this._vernierMove - 1;
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const eased = 1 + c3 * x * x * x + c1 * x * x;
      this._u.uStepped.value = (this._vernierIndex - 1) * detent + eased * detent;
    }
  }


  /**
   * Track a subject. Called every frame it exists, so it also advances the instrument's clock.
   * @param {{id:*, radius:number, klass:string}} subject resolved by resolveSelectionSigil.
   * @param {number} x local-frame X (the caller keeps its own rebase scratch).
   * @param {number} z local-frame Z.
   * @param {number} dt presentation-frame seconds.
   * @param {object|null} settings game settings, for the shared accessibility profile.
   * @returns {boolean} false when the mark is refused (bad fix, or disposed).
   */
  setSubject(subject, x, z, dt = 0, settings = null) {
    if (this._disposed || !this.mesh) return false;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const step = Math.min(Math.max(Number(dt) || 0, 0), MAX_STEP_SECONDS);
    const klass = subject && (subject.klass === SIGIL_CLASS.HOSTILE || subject.klass === SIGIL_CLASS.CARGO)
      ? subject.klass
      : SIGIL_CLASS.FRIENDLY;

    this._applyAccessibility(settings);
    // A new subject re-runs the whole arrival. The instrument is born on the new body rather than
    // sliding across the sector, so a retarget reads as a fresh acquisition, not a teleport.
    if (!subject || subject.id !== this._id) {
      this._age = 0;
      this._vernierHold = 0;
      this._vernierMove = 1;
    }
    this._retract = 1;
    const out = klass === SIGIL_CLASS.CARGO && subject && subject.reach === REACH_OUT;
    const run = out ? step * SIGIL_OUT_CLOCK : step;
    if (!this._motionReduce) this._clock += run;
    this._age += step;

    const fit = SIGIL_RADIUS_SCALE * (klass === SIGIL_CLASS.CARGO ? SIGIL_OBJECT_SCALE : 1);
    const radius = sigilRadius(subject && subject.radius, fit);
    this._id = subject ? subject.id : null;
    this._x = x;
    this._z = z;
    this._radius = radius;
    // The circle lies under the hull: deck layer on the ground under it, bezel layer just below its base.
    const heights = sigilLayerHeights(subject && subject.radius);
    this._parallax = heights.parallax;
    this.mesh.position.set(x, heights.deck, z);
    this.mesh.scale.set(radius, 1, radius);
    const base = Number(subject && subject.radius);
    this._u.uHull.value = radius >= SIGIL_RADIUS_MAX - 1e-6 && base > 0
      ? Math.min(0.8, Math.max(1 / SIGIL_RADIUS_SCALE, base / radius)) : 1 / SIGIL_RADIUS_SCALE;
    this._u.uGain.value = 1.0;
    this._u.uOut.value = out ? 1 : 0;
    this._tint(klass, step);

    this._u.uPhase.value = this._clock * 0.62;
    this._u.uAge.value = this._age;
    this._u.uRetract.value = 1;
    this._stepVernier(run);
    this._syncLayers();
    this.mesh.visible = true;
    return true;
  }

  _syncLayers() {
    // The bezel layer floats a few WU above the deck layer, still under the hull: parallax from the chase camera.
    if (this._upper) this._upper.position.y = this._parallax;
    if (this._inkUpper) this._inkUpper.position.y = this._parallax;
    // The outer gear breathes (reduced motion holds it at half).
    this._u.uBreath.value = this._motionReduce ? 0.5 : 0.5 + 0.5 * Math.sin(this._clock * Math.PI * 2 / SIGIL_BREATH_SECONDS);
  }

  /**
   * Begin (or continue) folding the instrument away. Structural, not a dissolve: each layer's
   * front runs back inward in the reverse of its arrival, then the mesh is hidden outright.
   */
  clear(dt = 0, settings = null) {
    if (this._disposed || !this.mesh || !this.mesh.visible) return;
    this._applyAccessibility(settings);
    const step = Math.min(Math.max(Number(dt) || 0, 0), MAX_STEP_SECONDS);
    // Reduced motion reaches every state instantly. A fold nothing can see is just a delayed
    // disappearance, so the mark goes now.
    if (this._u.uInstant.value > 0.5 || step <= 0) {
      this._retract = 1;
      this._id = null;
      this._age = 0;
      this.mesh.visible = false;
      return;
    }
    this._retract -= step / SIGIL_RETRACT_SECONDS;
    if (this._retract <= 0) {
      this._retract = 1;
      this._id = null;
      this._age = 0;
      this.mesh.visible = false;
      return;
    }
    if (!this._motionReduce) this._clock += step;
    this._u.uPhase.value = this._clock * 0.62;
    this._u.uAge.value = this._age;
    this._u.uRetract.value = this._retract;
    this._stepVernier(step);
    this._syncLayers();
  }

  /** World rebase: the local frame moved under the marker; keep it on the same body. */
  reproject(dx, dz) {
    if (this._disposed || !this.mesh) return;
    if (!dx && !dz) return;
    this._x += dx;
    this._z += dz;
    this.mesh.position.x = this._x;
    this.mesh.position.z = this._z;
  }

  inspect() {
    return {
      schema: 'spaceface.selection-sigil.v1',
      visible: !!(this.mesh && this.mesh.visible),
      renderOrder: this.mesh ? this.mesh.renderOrder : null,
      klass: this._klass,
      radius: this._radius,
      x: this._x,
      z: this._z,
    };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this.mesh) {
      this.mesh.removeFromParent();
      if (this.mesh.geometry) this.mesh.geometry.dispose();
      if (this.mesh.material) this.mesh.material.dispose();
      if (this._upper && this._upper.material) this._upper.material.dispose();
      if (this._inks) for (const o of this._inks) o.material.dispose();
      this.mesh = null;
    }
    this._u = null;
  }
}
