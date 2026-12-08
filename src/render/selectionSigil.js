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
const VERNIER_DETENTS = 24;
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
 * about SIGIL_HULL_BASE_RADII of its radius below its origin, the floating rune ring hangs 0.4 to 1.2
 * WU below that point (a bigger hull hangs it lower), and the deck layer (pool, hexagram, tick band,
 * posts) lies a few WU lower still, so the chase camera gets parallax between the two without either
 * layer cutting the body.
 */
export const SIGIL_HULL_BASE_RADII = 0.24;
export const SIGIL_RUNE_GAP_MIN = 0.4;
export const SIGIL_RUNE_GAP_MAX = 1.2;
export const SIGIL_PARALLAX_MIN = 1.5;
export const SIGIL_PARALLAX_MAX = 5;
/** Runes are 12 stencil cells, one per 30 degrees, each held to its neighbours by a bridge. */
export const SIGIL_RUNE_CELLS = 12;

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
/** Ember motes rising from the hostile ring (one Points draw, no per-frame allocation). */
export const SIGIL_EMBERS = 40;
export const SIGIL_POST_HEIGHT_RADII = 0.42;
export const SIGIL_POST_HEIGHT_MIN = 7;
export const SIGIL_POST_HEIGHT_MAX = 30;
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

// Summoning circle. One analytic SDF figure per layer: the BASE layer lies on the deck (pool, rim,
// graduated tick band, hexagram, vertex nodes), the UPPER layer floats a few units above it (a rune
// ring that counter-rotates, and an inner triangle), so the eye gets parallax from two heights
// under the tilted chase camera. Short light posts rise from the hexagon vertices (a third mesh).
// Class is shape first: hostile = hexagram + runes + posts (red); object = ONE graduated ring,
// slow, 0.8x (gray); focus = rings + rotating brackets, no hexagram (blue, the game's own pointing).
// `uPhase` carries every angle pre-multiplied by motion, so reduced motion is one uniform at zero.
const SIGIL_FRAG = /* glsl */`
precision highp float;
const float SIGIL_OBJECT_ALPHA_GLSL = ${SIGIL_OBJECT_ALPHA.toFixed(2)};
varying vec2 vP;

uniform vec3  uPrimary;
uniform vec3  uSecondary;
uniform float uKlass;   // 0 hostile, 1 focus (blue), 2 object (gray)
uniform float uPhase;
uniform float uStepped; // unused (kept so older callers' uniform writes stay valid)
uniform float uAge;
uniform float uInstant;
uniform float uRetract;
uniform float uFlash;
uniform float uHull;
uniform float uGain;
uniform float uLayer;   // 0 deck, 1 upper
uniform float uBreath;  // 0..1, the outer ring's slow pulse
uniform float uOut;     // 1 = an object pick past the Line's reach: quiet, broken rim
uniform float uInkOnly; // 1 = the early dark-ink draw (over), 0 = the lit draw (additive)

const float TAU = 6.28318530718;
const float PI = 3.14159265359;
float gpx;

float gPixel(vec2 p) { return max(length(dFdx(p)), length(dFdy(p))) * 0.75 + 1e-6; }
float stroke(float d, float w) { return 1.0 - smoothstep(max(w - gpx, 0.0), w + gpx, d); }
float hash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

// Distance to the outline of a regular n-gon of circumradius R.
float polyOutline(vec2 p, float n, float R) {
  float seg = TAU / n;
  float k = floor(atan(p.y, p.x) / seg + 0.5) * seg;
  vec2 q = rot(p, -k);
  float ap = R * cos(seg * 0.5);
  float half_ = R * sin(seg * 0.5);
  return length(vec2(q.x - ap, max(abs(q.y) - half_, 0.0)));
}

// Distance to a {n/2} star polygon of circumradius R (n straight chords).
float starOutline(vec2 p, float n, float R) {
  float d = 1e9;
  for (int i = 0; i < 7; i++) {
    float a0 = float(i) * TAU / n + PI * 0.5;
    float a1 = float(i + 2) * TAU / n + PI * 0.5;
    vec2 A = vec2(cos(a0), sin(a0)) * R;
    vec2 B = vec2(cos(a1), sin(a1)) * R;
    vec2 ab = B - A;
    float t = clamp(dot(p - A, ab) / dot(ab, ab), 0.0, 1.0);
    d = min(d, length(p - A - ab * t));
  }
  return d;
}

float sg(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * t);
}

// Twelve stencil runes as SDF strokes, in a box about x +-1.9, y +-0.85 (units of the band's half height).
float runeD(float i, vec2 q) {
  float d = 1e9;
  if (i < 0.5) { d = min(sg(q, vec2(-1.2, -0.8), vec2(-1.2, 0.8)), min(sg(q, vec2(-1.2, 0.8), vec2(0.6, 0.0)), sg(q, vec2(0.6, 0.0), vec2(-1.2, -0.8)))); d = min(d, sg(q, vec2(1.2, -0.8), vec2(1.2, 0.8))); }
  else if (i < 1.5) { d = min(sg(q, vec2(-1.4, 0.0), vec2(1.4, 0.0)), min(sg(q, vec2(0.0, -0.8), vec2(0.0, 0.8)), sg(q, vec2(-1.4, -0.8), vec2(-0.7, -0.2)))); }
  else if (i < 2.5) { d = min(sg(q, vec2(-1.5, 0.8), vec2(0.0, -0.8)), min(sg(q, vec2(0.0, -0.8), vec2(1.5, 0.8)), sg(q, vec2(-0.75, 0.0), vec2(0.75, 0.0)))); }
  else if (i < 3.5) { d = min(sg(q, vec2(-1.3, -0.8), vec2(-1.3, 0.8)), min(sg(q, vec2(-1.3, 0.8), vec2(0.4, 0.8)), min(sg(q, vec2(0.4, 0.8), vec2(0.4, -0.1)), sg(q, vec2(0.4, -0.1), vec2(1.4, -0.8))))); }
  else if (i < 4.5) { d = min(abs(length(q) - 0.55), min(sg(q, vec2(0.55, 0.0), vec2(1.6, 0.0)), sg(q, vec2(-0.55, 0.0), vec2(-1.6, 0.0)))); }
  else if (i < 5.5) { d = min(sg(q, vec2(-1.5, -0.8), vec2(-0.5, 0.8)), min(sg(q, vec2(-0.5, 0.8), vec2(0.5, -0.8)), sg(q, vec2(0.5, -0.8), vec2(1.5, 0.8)))); }
  else if (i < 6.5) { d = min(sg(q, vec2(-1.0, -0.8), vec2(-1.0, 0.8)), min(sg(q, vec2(1.0, -0.8), vec2(1.0, 0.8)), sg(q, vec2(-1.0, 0.0), vec2(1.0, 0.0)))); }
  else if (i < 7.5) { d = min(sg(q, vec2(0.0, 0.85), vec2(-1.4, -0.8)), min(sg(q, vec2(0.0, 0.85), vec2(1.4, -0.8)), sg(q, vec2(-1.4, -0.8), vec2(1.4, -0.8)))); }
  else if (i < 8.5) { d = min(sg(q, vec2(-1.5, 0.0), vec2(-0.4, 0.8)), min(sg(q, vec2(-0.4, 0.8), vec2(0.7, -0.8)), sg(q, vec2(0.7, -0.8), vec2(1.5, 0.0)))); }
  else if (i < 9.5) { d = min(sg(q, vec2(-1.3, 0.8), vec2(1.3, -0.8)), sg(q, vec2(-1.3, -0.8), vec2(1.3, 0.8))); }
  else if (i < 10.5) { d = min(sg(q, vec2(-0.3, -0.85), vec2(-0.3, 0.85)), min(sg(q, vec2(-0.3, 0.1), vec2(1.4, 0.85)), sg(q, vec2(-0.3, -0.3), vec2(-1.5, 0.3)))); }
  else { d = min(sg(q, vec2(-1.5, -0.8), vec2(-1.5, 0.8)), min(sg(q, vec2(-1.5, 0.8), vec2(0.0, 0.8)), min(sg(q, vec2(0.0, 0.8), vec2(0.0, -0.8)), sg(q, vec2(0.0, -0.8), vec2(1.5, -0.8))))); }
  return d;
}

void main() {
  gpx = gPixel(vP);
  float r = length(vP);
  if (r > 0.995) discard;
  float ang = atan(vP.y, vP.x);
  float klass = uKlass;
  bool hostile = klass < 0.5;
  bool focus = klass > 0.5 && klass < 1.5;
  bool object = klass > 1.5;

  // Arrival draws outward from the centre; retraction runs it back in. Reduced motion is instant.
  float e = uInstant > 0.5 ? 1.0 : clamp(uAge / 0.30, 0.0, 1.0);
  float front = (1.0 - pow(1.0 - e, 2.4)) * 1.02 * uRetract;
  float shown = 1.0 - smoothstep(front - 0.05, front, r);
  if (shown <= 0.001) discard;

  vec3 L = vec3(0.0);
  float ph = uPhase;
  // The dark under-stroke: every main stroke is also painted as ink, 2 px wider on each side, so the
  // figure keeps its edge on any floor. Contrast comes from outline, not glow; nothing flips with the
  // background. Premultiplied into the same single draw (alpha = ink, rgb = ink colour).
  float ink = 0.0;
  float E = gpx * 2.6;

  if (uLayer < 0.5) {
    // pool + crisp rim
    float pool = (0.05 + 0.10 * smoothstep(0.45, 0.97, r)) * (1.0 - smoothstep(0.965, 0.985, r));
    L += uPrimary * pool * (object ? 0.6 : 1.0);
    float breathe = hostile ? 0.78 + 0.5 * uBreath : 1.0;
    L += uPrimary * stroke(abs(r - 0.965), 0.011 + (hostile ? 0.004 * uBreath : 0.0)) * 1.15 * breathe;
    ink = max(ink, stroke(abs(r - 0.965), 0.011 + 0.004 * uBreath + E));
    if (hostile) L += uPrimary * stroke(abs(r - 0.965), 0.05) * 0.16 * uBreath;
    if (object) {
      // faint heptagram, slow: the same marker, gray
      L += uPrimary * stroke(starOutline(rot(vP, -ph * 0.12), 7.0, 0.80), 0.006) * SIGIL_OBJECT_ALPHA_GLSL;
      // one graduated ring, slow
      L += uSecondary * stroke(abs(r - 0.86), 0.010) * 0.95;
      ink = max(ink, stroke(abs(r - 0.86), 0.010 + E));
      float t = fract((ang + ph * 0.18) / TAU * 48.0);
      float tick = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.14, 0.24, t));
      L += uPrimary * tick * smoothstep(0.88, 0.89, r) * (1.0 - smoothstep(0.945, 0.95, r)) * 0.9;
      // Symmetric around the tick's centre (t about 0.115, wrapped), so the outline is even on both flanks.
      float tc = fract(t + 0.385) - 0.5;
      ink = max(ink, (1.0 - smoothstep(0.035 + E * 6.0, 0.115 + E * 6.0, abs(tc))) * smoothstep(0.875, 0.885, r) * (1.0 - smoothstep(0.95, 0.96, r)));
    } else {
      L += uPrimary * stroke(abs(r - 0.885), 0.006) * 0.75;
      ink = max(ink, stroke(abs(r - 0.885), 0.006 + E));
      float t = fract((ang + ph * 0.35) / TAU * 72.0);
      float tick = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.12, 0.2, t));
      float longTick = step(fract((ang + ph * 0.35) / TAU * 12.0), 0.04);
      float band = smoothstep(0.905, 0.915, r) * (1.0 - smoothstep(0.945 + 0.012 * longTick, 0.955, r));
      L += uPrimary * tick * band * 0.9;
      if (hostile) {
        // hexagram, counter-rotating against the tick band
        vec2 q = rot(vP, -ph * 0.5);
        float d1 = polyOutline(q, 3.0, 0.80);
        float d2 = polyOutline(rot(q, PI / 3.0), 3.0, 0.80);
        L += uPrimary * stroke(min(d1, d2), 0.0075) * 1.1;
        ink = max(ink, stroke(min(d1, d2), 0.0075 + E));
        // vertex nodes
        for (int i = 0; i < 6; i++) {
          vec2 v = rot(vec2(0.80, 0.0), float(i) * PI / 3.0 - ph * 0.5 + PI * 0.5);
          L += uSecondary * (1.0 - smoothstep(0.024 - gpx, 0.024 + gpx, length(vP - v))) * 1.5;
        }
        L += uPrimary * stroke(abs(r - 0.46), 0.006) * 0.7;
      } else {
        // focus: rotating brackets
        float seg = fract((ang - ph * 0.6) / TAU * 4.0);
        float arc = step(seg, 0.22) * stroke(abs(r - 0.74), 0.014);
        L += uSecondary * arc * 1.2;
        ink = max(ink, step(seg, 0.22) * stroke(abs(r - 0.74), 0.014 + E));
        L += uPrimary * stroke(abs(r - 0.5), 0.006) * 0.8;
      }
    }
  } else {
    // Stencil rune ring, counter-rotating: 12 cells of 30 degrees, each rune a few SDF strokes cut
    // like a spray stencil. A bridge (the gap a real stencil needs to stay in one piece) separates
    // the cells, the edge is hard, and a thin grained overspray fringe sits just outside it.
    float cells = 12.0;
    float a = (ang - ph * (object ? 0.3 : 0.8)) / TAU * cells;
    float idx = mod(floor(a), cells);
    float u = fract(a);
    float rMid = 0.6625;
    float cellW = r * TAU / cells;
    vec2 q = vec2((u - 0.5) * cellW, r - rMid) / 0.055;
    float inBand = step(0.585, r) * step(r, 0.74);
    float bridge = smoothstep(0.022 - gpx, 0.022 + gpx, min(u, 1.0 - u) * cellW);
    float dRune = runeD(idx, q) * 0.055;
    float hard = stroke(dRune, 0.0085);
    float fringeBand = (1.0 - smoothstep(0.0085, 0.0085 + 0.0075, dRune)) * (1.0 - hard);
    float grain = step(0.5, hash(dot(floor(vP * 260.0), vec2(1.0, 57.0)) + idx * 3.0));
    float runes = (hard * 0.94 + fringeBand * grain * 0.06) * bridge * inBand;
    float rails = (stroke(abs(r - 0.585), 0.005) + stroke(abs(r - 0.74), 0.005)) * bridge;
    float lowK = object ? SIGIL_OBJECT_ALPHA_GLSL : 1.0;
    // Lit paint, never a glow ball: the runes are held at or under 1.0 radiance.
    L += uSecondary * runes * lowK;
    ink = max(ink, stroke(dRune, 0.0085 + E) * bridge * inBand);
    // No ink on the 0.74 rail for the focus class: the deck's blue focus brackets sit at that radius.
    ink = max(ink, (stroke(abs(r - 0.585), 0.005 + E) + stroke(abs(r - 0.74), 0.005 + E) * (focus ? 0.0 : 1.0)) * bridge);
    L += uPrimary * rails * 0.8 * lowK;
    if (object) {
      // no inner figure
    } else if (hostile) {
      vec2 q = rot(vP, ph * 1.1);
      L += uPrimary * stroke(polyOutline(q, 3.0, 0.40), 0.007) * 0.95;
    } else {
      L += uPrimary * stroke(abs(r - 0.30), 0.006) * 0.8;
    }
  }

  // Acquire flash: a travelling ring on arrival (off under reduced motion; softer under flashReduce).
  if (uInstant < 0.5 && uAge < 0.55 && uLayer < 0.5) {
    float f = clamp(uAge / 0.46, 0.0, 1.0);
    float rr = mix(0.10, 1.01, 1.0 - pow(1.0 - f, 2.4));
    L += uPrimary * stroke(abs(r - rr), 0.014) * sin(PI * f) * 1.0 * uFlash;
  }

  if (uOut > 0.5) {
    // Out of the Line's reach: the same figure, desaturated and dim, its rim broken into dashes.
    float grey = dot(L, vec3(0.2126, 0.7152, 0.0722));
    float rim = smoothstep(0.93, 0.945, r);
    float dash = mix(1.0, step(0.45, fract(ang / TAU * 24.0)), rim);
    L = vec3(grey) * 0.5 * dash;
    ink *= 0.5 * dash;
  }

  if (uInkOnly > 0.5) {
    // Ink draw: premultiplied over, only darkens.
    float inkA = clamp(ink, 0.0, 1.0) * 0.78 * shown;
    if (inkA <= 0.001) discard;
    gl_FragColor = vec4(vec3(8.0, 10.0, 16.0) / 255.0 * inkA, inkA);
  } else {
    // Lit draw: plain additive light (alpha 1 so AdditiveBlending's source-alpha factor is a no-op).
    gl_FragColor = vec4(L * shown * uGain, 1.0);
  }
}
`;

const POST_VERT = /* glsl */`
attribute float aU;
varying float vH;
varying float vU;
void main() {
  vH = position.y;
  vU = aU;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
// Short light posts rising from the hexagon vertices: hot at the base, fading to nothing at the tip.
const POST_FRAG = /* glsl */`
precision highp float;
varying float vH;
varying float vU;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform float uAge;
uniform float uInstant;
uniform float uRetract;
uniform float uGain;
void main() {
  float e = uInstant > 0.5 ? 1.0 : clamp((uAge - 0.12) / 0.26, 0.0, 1.0);
  float h = clamp(vH, 0.0, 1.0);
  // A hot thin core and a wide soft additive column around it, both fading to nothing at the tip.
  float across = 1.0 - abs(vU);
  float core = pow(across, 6.0);
  float column = pow(across, 1.3) * 0.62;
  float a = pow(1.0 - h, 1.5) * e * uRetract * (core + column);
  vec3 c = mix(uPrimary, uSecondary, pow(1.0 - h, 3.0) * (0.35 + core));
  gl_FragColor = vec4(c * a * 1.7 * uGain, 1.0);
}
`;

// Ember motes: a few dozen points rise from the hostile ring and fade. Positions are computed in the
// vertex shader from a per-mote seed and the circle's clock, so the draw has no per-frame CPU work.
const EMBER_VERT = /* glsl */`
attribute vec4 aSeed; // angle, rise rate, phase, size px
uniform float uTime;
uniform float uHeight;
uniform float uDpr;
uniform float uAge;
uniform float uInstant;
uniform float uRetract;
varying float vA;
varying float vC;
void main() {
  float life = fract(uTime * aSeed.y + aSeed.z);
  float ang = aSeed.x + life * 0.5 * (aSeed.z > 0.5 ? 1.0 : -1.0);
  float r = 0.955 + 0.03 * sin(life * 5.0 + aSeed.x * 3.0);
  vec3 p = vec3(cos(ang) * r, life * uHeight, sin(ang) * r);
  float e = uInstant > 0.5 ? 1.0 : clamp((uAge - 0.2) / 0.3, 0.0, 1.0);
  vA = sin(3.14159265 * life) * (1.0 - life * 0.6) * e * uRetract;
  vC = 1.0 - life;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = aSeed.w * uDpr * (1.0 - 0.55 * life);
}
`;
const EMBER_FRAG = /* glsl */`
precision highp float;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform float uGain;
varying float vA;
varying float vC;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0 || vA <= 0.003) discard;
  float g = exp(-d * d * 3.0);
  vec3 c = mix(uPrimary, uSecondary, vC * vC) * g + vec3(1.0, 0.9, 0.8) * exp(-d * d * 16.0) * 0.5 * vC;
  gl_FragColor = vec4(c * vA * 2.2 * uGain, 1.0);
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
    // rune ring parallaxes against the deck under the tilted camera. One extra draw, no extra state.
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
    // Light posts at the six hexagon vertices (hostile only): two crossed quads each, y 0..1.
    const postGeometry = new THREE.BufferGeometry();
    {
      const pos = [];
      const idx = [];
      const us = [];
      const w = 0.075;
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + Math.PI / 2;
        const cx = Math.cos(a) * 0.80; const cz = Math.sin(a) * 0.80;
        for (let k = 0; k < 2; k++) {
          const dx = k === 0 ? w : 0; const dz = k === 0 ? 0 : w;
          const base = pos.length / 3;
          pos.push(cx - dx, 0, cz - dz, cx + dx, 0, cz + dz, cx + dx, 1, cz + dz, cx - dx, 1, cz - dz);
          us.push(-1, 1, 1, -1);
          idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
      postGeometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      postGeometry.setAttribute('aU', new THREE.Float32BufferAttribute(us, 1));
      postGeometry.setIndex(idx);
    }
    const postMaterial = new THREE.ShaderMaterial({
      name: 'sf-selection-sigil-posts',
      uniforms: {
        uPrimary: material.uniforms.uPrimary, uSecondary: material.uniforms.uSecondary,
        uAge: material.uniforms.uAge, uInstant: material.uniforms.uInstant,
        uRetract: material.uniforms.uRetract, uGain: material.uniforms.uGain,
      },
      vertexShader: POST_VERT, fragmentShader: POST_FRAG,
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    postMaterial.forceSinglePass = true;
    const posts = new THREE.Mesh(postGeometry, postMaterial);
    posts.name = 'sf-selection-sigil-posts';
    posts.frustumCulled = false;
    posts.renderOrder = SELECTION_SIGIL_RENDER_ORDER + 2;
    posts.visible = false;
    mesh.add(posts);
    // Ember motes (hostile only), one extra draw.
    const seeds = new Float32Array(SIGIL_EMBERS * 4);
    for (let i = 0; i < SIGIL_EMBERS; i++) {
      const f = (n) => { const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
      seeds[i * 4] = f(1) * Math.PI * 2;
      seeds[i * 4 + 1] = 0.16 + f(2) * 0.22;
      seeds[i * 4 + 2] = f(3);
      seeds[i * 4 + 3] = 4.5 + f(4) * 4;
    }
    const emberGeometry = new THREE.BufferGeometry();
    emberGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SIGIL_EMBERS * 3), 3));
    emberGeometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    emberGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    const emberMaterial = new THREE.ShaderMaterial({
      name: 'sf-selection-sigil-embers',
      uniforms: {
        uPrimary: material.uniforms.uPrimary, uSecondary: material.uniforms.uSecondary,
        uAge: material.uniforms.uAge, uInstant: material.uniforms.uInstant,
        uRetract: material.uniforms.uRetract, uGain: material.uniforms.uGain,
        uTime: { value: 0 }, uHeight: { value: 10 }, uDpr: { value: 1 },
      },
      vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG,
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const embers = new THREE.Points(emberGeometry, emberMaterial);
    embers.name = 'sf-selection-sigil-embers';
    embers.frustumCulled = false;
    embers.renderOrder = SELECTION_SIGIL_RENDER_ORDER + 3;
    embers.visible = false;
    mesh.add(embers);
    this._embers = embers;
    this._posts = posts;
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
    if (!this._motionReduce) this._clock += step;
    this._age += step;

    const fit = SIGIL_RADIUS_SCALE * (klass === SIGIL_CLASS.CARGO ? SIGIL_OBJECT_SCALE : 1);
    const radius = sigilRadius(subject && subject.radius, fit);
    this._id = subject ? subject.id : null;
    this._x = x;
    this._z = z;
    this._radius = radius;
    // The circle lies under the hull: deck layer on the ground under it, rune ring just below its base.
    const heights = sigilLayerHeights(subject && subject.radius);
    this._parallax = heights.parallax;
    this.mesh.position.set(x, heights.deck, z);
    this.mesh.scale.set(radius, 1, radius);
    const base = Number(subject && subject.radius);
    this._u.uHull.value = radius >= SIGIL_RADIUS_MAX - 1e-6 && base > 0
      ? Math.min(0.8, Math.max(1 / SIGIL_RADIUS_SCALE, base / radius)) : 1 / SIGIL_RADIUS_SCALE;
    this._u.uGain.value = 1.0;
    this._u.uOut.value = klass === SIGIL_CLASS.CARGO && subject && subject.reach === REACH_OUT ? 1 : 0;
    this._tint(klass, step);

    this._u.uPhase.value = this._clock * 0.62;
    this._u.uAge.value = this._age;
    this._u.uRetract.value = 1;
    this._stepVernier(step);
    this._syncPosts(radius, klass === SIGIL_CLASS.HOSTILE);
    this.mesh.visible = true;
    return true;
  }

  _syncPosts(radius, show) {
    const posts = this._posts;
    if (!posts) return;
    posts.visible = show;
    const height = Math.min(SIGIL_POST_HEIGHT_MAX, Math.max(SIGIL_POST_HEIGHT_MIN, radius * SIGIL_POST_HEIGHT_RADII));
    // The rune layer floats a few WU above the deck layer, still under the hull: parallax from the chase camera.
    if (this._upper) this._upper.position.y = this._parallax;
    if (this._inkUpper) this._inkUpper.position.y = this._parallax;
    // The outer ring breathes (reduced motion holds it at half).
    this._u.uBreath.value = this._motionReduce ? 0.5 : 0.5 + 0.5 * Math.sin(this._clock * Math.PI * 2 / SIGIL_BREATH_SECONDS);
    const embers = this._embers;
    if (embers) {
      embers.visible = show && !this._motionReduce;
      const eu = embers.material.uniforms;
      eu.uTime.value = this._clock;
      eu.uHeight.value = height * 1.1;
      eu.uDpr.value = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    }
    // The hexagon turns with the deck layer (shader: -phase * 0.5); a Y rotation of +a is a plane rotation of -a.
    posts.rotation.y = this._u.uPhase.value * 0.5;
    posts.scale.y = height;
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
    this._syncPosts(this._radius, this._klass === SIGIL_CLASS.HOSTILE);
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
      if (this._posts) { this._posts.geometry.dispose(); this._posts.material.dispose(); }
      if (this._embers) { this._embers.geometry.dispose(); this._embers.material.dispose(); }
      this.mesh = null;
    }
    this._u = null;
  }
}
