// src/render/selectionSigil.js — the ORRERY selection marker: a mechanism made of light.
//
// This is a procedural marker draw with no particle simulation (all motion is a pure function of uniforms in
// the vertex shader); it folds into a GPU particle pool family after the show.
//
// The mark under a Tab-locked enemy or a Shift-Tab object is NOT a model. It is a swarm of about 2.4k
// additive light particles that gather into a clockwork and keep working: an outer toothed gear ring,
// an inner toothed ring turning the other way, a chronometer bezel whose ticks step in escapement
// detents and light as they pass the fixed pointer, a ratchet wheel with spokes at the hub, small idler
// gears (hostile only) and loose dust that swirls between the rings and trades places. Bright packets
// race along the teeth and rails. The hue shimmers inside the class colour; the class always dominates.
//
// ALL MOTION IS IN THE VERTEX SHADER. One THREE.Points draw reads a STATIC attribute buffer (ring id,
// angular slot, radial slot, four seeds) written once in the constructor; every frame only a handful
// of uniforms change (clock, escapement angle, assembly age, retract, class colour). There is no CPU
// loop over particles, no buffer upload and no allocation per frame. Under it sits one faint dark
// pool (the early 'over' draw at SELECTION_SIGIL_INK_RENDER_ORDER) so the light reads on the Foundry's
// tan floors; it is a soft annulus, never an outline.
//
// CLASS IS FORM FIRST, TINT SECOND. hostile = 36-tooth gear, 24-tooth inner ring, three idlers and all
// 60 ticks; focus (blue) = 30 and 18 teeth, every second tick; object = 24 teeth, no inner ring, no
// idlers, only the 12 long ticks. So the marker reads in greyscale. Out of the Line's reach the same
// mechanism is sparse (gaps, half the particles), grey and dim, with its clock near-stalled.
//
// ARRIVAL / DEPARTURE are structural: on a new lock the particles stream in from a wide scatter and
// snap into the clockwork (staggered by seed); on release they unravel outward and fade over
// SIGIL_RETRACT_SECONDS.
//
// ACCESSIBILITY. `motionReduce` holds the arranged mechanism still (clock frozen, so no drift or hue
// cycling) and assembles instantly. `flashReduce` (uCalm) removes the travelling bright packets, the
// lit tick, the lock ripple and the twinkle; every figure stays at full strength.

import * as THREE from 'three';

import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { contactHailAvailability } from '../data/contactHail.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { createTargetTruth, projectTargetTruth } from '../combat/targetTruth.js';
import { presentedXZ } from './frameView.js';
import { latchTargetWithinReach, lineAcquisition } from '../ui/line/model.js';
import { taughtLatchKey } from '../onboarding/verbSpeech.js';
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
  // Lifted to about 0.9 luminance and lit as particles, so the gray reads as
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
  if (r) {
    // A hostile lock is the aim, never the rope's pick (F ropes something else and throws it there).
    r.reach = (r.klass === SIGIL_CLASS.CARGO || r.hailGlyph === true) ? selectionReach(state, r.id) : null;
    // Keep the selection ring on its own target. Its F stencil is a Line prompt,
    // so it must agree with the separate bracket when a pointer owns the latch.
    const pick = lineAcquisition(state)?.selected;
    r.fKey = (!pick?.pointerPick || (r.id === pick.targetId && pick.status === 'ready')) && ropeKeyIsF(state);
  }
  return r;
}

// Is the Line's taught key literally F on the device in the player's hands? The glyph is only drawn
// when it is, so the circle never shows a key the player cannot press. Resolved when the settings or
// the prompt device change (and re-read every two seconds of calls), never per frame.
const _fKey = { settings: null, controls: null, device: null, n: 0, val: false };
function ropeKeyIsF(state) {
  const settings = state && state.settings;
  const controls = settings && settings.controls;
  const device = (state && state.input && state.input.promptDevice) || null;
  if (_fKey.settings !== settings || _fKey.controls !== controls || _fKey.device !== device || ++_fKey.n > 120) {
    _fKey.settings = settings; _fKey.controls = controls; _fKey.device = device; _fKey.n = 0;
    let key = '';
    try { key = taughtLatchKey(state, device || undefined); } catch (e) { key = ''; }
    _fKey.val = String(key).toUpperCase() === 'F';
  }
  return _fKey.val;
}

/**
 * The one drop rule for "is this lock still drawn": the sigil subject without the reach read. The
 * camera pull uses this so it releases on the same frame the mark does. Returns {id,x,z,radius,klass}
 * at the drawn pose, or null.
 */
export function selectionSigilDrawn(state) {
  return resolveSelectionSigilSubject(state);
}

// The hail glyph's one verdict: the LOCKED contact answers a hail (contactHail.js owns that
// call, through player.targetId) and is not hostile to the player. Hostile contacts keep the red
// class glyph-free even when a toll/parley channel answers; a lock nobody answers stays cargo.
// The verdict is read once per sim tick per state: resolveSelectionSigil and the camera both ask
// every frame, and contactHailAvailability walks contact classifications. Fail-closed: any throw
// or missing live route reads as "nobody answers", never as a glyph over the wrong hull.
const _hailVerdict = { state: null, tick: null, targetId: null, glyph: false };
export function lockedHailGlyph(state, subject) {
  const player = state && state.player;
  if (!player || !subject || subject.id == null || subject.id !== player.targetId) return false;
  const tick = Number.isInteger(state.tick) ? state.tick
    : Number.isFinite(state.simTime) ? Math.floor(state.simTime * 60) : 0;
  if (_hailVerdict.state === state && _hailVerdict.tick === tick
    && _hailVerdict.targetId === subject.id) return _hailVerdict.glyph;
  let glyph = false;
  try {
    const hostile = player.targetKind === 'hostile'
      || isHostileToPlayer(subject, player.team, state);
    if (!hostile) {
      const availability = contactHailAvailability(state);
      glyph = !!(availability && availability.enabled === true
        && availability.targetId === subject.id);
    }
  } catch (e) { glyph = false; }
  _hailVerdict.state = state; _hailVerdict.tick = tick;
  _hailVerdict.targetId = subject.id; _hailVerdict.glyph = glyph;
  return glyph;
}

function resolveSelectionSigilSubject(state) {
  const player = (state && state.player) || null;
  // A hailed ship with no lock held wears the same blue circle and hail glyph as the locked
  // hailable above: the scanner's published mirror (player.hailTargetId, job 32) names the
  // contact while the offer is live, and the glyph verdict rides the identical uHail path.
  // A real lock keeps priority (this branch only runs with no lock), and a hostile hailed
  // hull keeps its red verdict — fail-closed, like lockedHailGlyph, when hostility is unsure.
  if (player && player.targetId == null && player.hailTargetId != null
    && player.hailTargetId !== (state && state.playerId)) {
    const hailBody = resolveWorldPresentationEntity(state, player.hailTargetId);
    if (hailBody && hailBody.alive !== false && hailBody.pos && presentedXZ(state, hailBody, _drawn)) {
      let hostile = true;
      try { hostile = isHostileToPlayer(hailBody, player.team, state); } catch (e) { hostile = true; }
      if (!hostile) {
        return {
          id: hailBody.id, x: _drawn.x, z: _drawn.z,
          radius: Math.max(2, Number(hailBody.radius) || 6),
          klass: SIGIL_CLASS.FRIENDLY,
          hailGlyph: true,
        };
      }
    }
  }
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
        hailGlyph: false,
      };
    }
  }
  const subject = resolveSubjectEntity(state);
  if (!subject || !subject.pos || !presentedXZ(state, subject, _drawn)) return null;
  // A locked hailable contact wears the blue friendly class and its hail glyph: the Tab/Shift-Tab
  // chooser only ever stamps hostile/object, so without this the first-dock cutter — a friendly
  // ship somebody can talk to — wore the grey cargo circle and said nothing about the channel.
  const hailGlyph = lockedHailGlyph(state, subject);
  const locked = !!(player && subject.id === player.targetId);
  return {
    id: subject.id,
    x: _drawn.x,
    z: _drawn.z,
    radius: Math.max(2, Number(subject.radius) || 6),
    hailGlyph,
    // A Tab lock carries the sim's own verdict (player.targetKind: the same chooser that picked it),
    // so the colour never depends on a second hostility guess made here from partial mirror data.
    klass: locked && player.targetKind === 'hostile' ? SIGIL_CLASS.HOSTILE
      : hailGlyph ? SIGIL_CLASS.FRIENDLY
      : locked && player.targetKind === 'object' ? SIGIL_CLASS.CARGO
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


// ---------------------------------------------------------------------------------------------------
// The dark pool: one soft annulus under the light, so red and grey never sit straight on a light floor.
const POOL_VERT = /* glsl */`
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const POOL_FRAG = /* glsl */`
precision highp float;
varying vec2 vP;
uniform float uAge;
uniform float uInstant;
uniform float uRetract;
uniform float uOut;
uniform float uKlass;
uniform vec3 uPrimary;
uniform float uPhase;
uniform float uFade;
void main() {
  float r = length(vP);
  if (r > 0.995) discard;
  float e = uInstant > 0.5 ? 1.0 : clamp(uAge / 0.3, 0.0, 1.0);
  float band = smoothstep(0.40, 0.58, r) * (1.0 - smoothstep(0.86, 0.985, r));
  float a = band * (uKlass < 0.5 ? 0.62 : 0.5) * e * clamp(uRetract, 0.0, 1.0) * (uOut > 0.5 ? 0.5 : 1.0);
  // The faint modeled guide: a low neon line under each ring path; the particles shimmer along it.
  float w = max(length(vec2(dFdx(r), dFdy(r))), 1e-4);
  float g = 0.0;
  g += 1.0 - smoothstep(0.0, 1.6 * w, abs(r - 0.885));
  g += 1.0 - smoothstep(0.0, 1.6 * w, abs(r - 0.935));
  g += (uKlass > 1.5 ? 0.0 : 1.0) * (1.0 - smoothstep(0.0, 1.6 * w, abs(r - 0.515)));
  g += 0.7 * (1.0 - smoothstep(0.0, 1.6 * w, abs(r - 0.83)));
  float ang = atan(vP.y, vP.x);
  g *= 0.55 + 0.45 * sin(ang * 6.0 - uPhase * 2.0);
  float lit = g * 0.38 * e * clamp(uRetract, 0.0, 1.0) * (uOut > 0.5 ? 0.3 : 1.0);
  float aa = clamp(a, 0.0, 1.0);
  // The card-screen hide: both the pool body and its guide line leave together with the light.
  aa *= uFade;
  lit *= uFade;
  if (aa <= 0.002 && lit <= 0.002) discard;
  gl_FragColor = vec4(vec3(12.0, 15.0, 22.0) / 255.0 * aa + uPrimary * lit, aa);
}
`;

// ---------------------------------------------------------------------------------------------------
// The particles. position = (ring, u, v); aSeed = four fixed random numbers. Everything else is time.
//   ring 0 outer gear outline   1 outer rail   2 inner gear outline   3 inner rail
//        4 bezel ticks (u = tick, v = along the tick)   5 bezel rails   6 hub ratchet + hub ring
//        7 hub spokes   8 idler gears   9 loose dust   10 the stencilled F (the rope prompt)
//        11 the hail broadcast glyph (dot + three arcs) inside the blue friendly circle
const RING_COUNTS = Object.freeze([1100, 360, 420, 240, 400, 360, 170, 36, 150, 50, 110, 96]);
export const SIGIL_PARTICLE_COUNT = RING_COUNTS.reduce((a, b) => a + b, 0);

const PARTICLE_VERT = /* glsl */`
precision highp float;
attribute vec4 aSeed;
uniform vec3  uPrimary;
uniform vec3  uSecondary;
uniform float uKlass;    // 0 hostile, 1 focus (blue), 2 object (gray)
uniform float uPhase;    // the mechanism clock (frozen under reduced motion, crawling out of reach)
uniform float uStepped;  // the escapement angle: holds, snaps one detent, rocks back, holds
uniform float uAge;
uniform float uInstant;
uniform float uRetract;
uniform float uCalm;     // 1 = reduced flash: no travelling packets, lit tick, ripple or twinkle
uniform float uOut;      // 1 = an object pick past the Line's reach: sparse, grey, dim
uniform float uRope;     // the rope prompt: 1 = the Line can latch this pick (stencilled F), 2 = past reach (dashed rim)
uniform float uHail;     // 1 = the locked contact answers a hail: the broadcast glyph stands inside the blue circle
uniform float uScale;    // marker radius in world units
uniform float uParallax; // height of the bezel layer above the deck layer
uniform float uViewH;    // render-target height in px (point sizes are screen-consistent)
uniform float uBreath;
uniform float uGain;
varying vec3  vCol;
varying float vHot;

const float TAU = 6.28318530718;
const float PI = 3.14159265359;

vec2 rot2(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
// Tooth profile over one pitch. kind 0 = cog (flat top, flat root, ramped flanks), 1 = ratchet.
float prof(float x, float kind) {
  float f = fract(x);
  float cog = smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.38, 0.5, f));
  float saw = min(f / 0.85, (1.0 - f) / 0.15);
  return kind < 0.5 ? cog : saw;
}
float gearR(float th, float n, float base, float h, float kind) { return base + h * prof(th / TAU * n, kind); }
// A bright packet running along a path parameter u: hot head, fading tail.
float pk(float u, float n, float lap, float dir, float T) {
  float p = fract(n * (u - dir * T * lap));
  float t = dir > 0.0 ? 1.0 - p : p;
  float tail = exp(-t * 5.0) * (1.0 - smoothstep(0.7, 1.0, t));
  float tu = t / n;
  return tail * 0.8 + exp(-pow(tu / 0.016, 2.0)) * 2.2;
}
vec3 hueRot(vec3 c, float a) {
  float s = sin(a), co = cos(a);
  vec3 k = vec3(0.57735027);
  return c * co + cross(k, c) * s + k * dot(k, c) * (1.0 - co);
}

void main() {
  float ring = floor(position.x + 0.5);
  float u = position.y;
  float v = position.z;
  float s1 = aSeed.x, s2 = aSeed.y, s3 = aSeed.z, s4 = aSeed.w;
  bool hostile = uKlass < 0.5;
  bool focus = uKlass > 0.5 && uKlass < 1.5;
  bool object = uKlass > 1.5;
  float T = uPhase * 1.6;
  float spin = uInstant > 0.5 ? 0.0 : 7.0 * pow(1.0 - clamp(uAge / 0.5, 0.0, 1.0), 2.0);
  float slide = 0.0035 * sin(uPhase * 1.3 + s1 * TAU);   // particles trade places along their ring

  vec2 p = vec2(0.0);
  float lay = 0.0;
  float bright = 0.6;
  float sz = 0.0125;
  float alive = 1.0;
  float th, r, a;

  if (ring < 0.5) {
    float N = object ? 24.0 : (focus ? 30.0 : 36.0);
    th = (u + slide) * TAU;
    r = gearR(th, N, 0.935, 0.05, 0.0) * (1.0 + (hostile ? 0.012 * (uBreath - 0.5) : 0.0)) + (s2 - 0.5) * 0.007;
    a = th + uPhase * 0.32 + spin;
    p = r * vec2(cos(a), sin(a));
    bright = 0.62 + (1.0 - uCalm) * pk(u, object ? 2.0 : 4.0, 0.42, 1.0, T);
    sz = 0.0135;
  } else if (ring < 1.5) {
    th = (u + slide) * TAU;
    a = th - uPhase * 0.22 - spin * 0.6;
    r = 0.885 + (s2 - 0.5) * 0.006;
    p = r * vec2(cos(a), sin(a));
    bright = 0.45 + (1.0 - uCalm) * 0.7 * pk(u, 2.0, 0.22, -1.0, T);
    sz = 0.010;
  } else if (ring < 2.5) {
    alive = object ? 0.0 : 1.0;
    float N = hostile ? 24.0 : 18.0;
    th = (u + slide) * TAU;
    r = gearR(th, N, 0.595, 0.04, 0.0) + (s2 - 0.5) * 0.006;
    a = th - (uPhase * 0.5 + spin * 1.4);
    p = r * vec2(cos(a), sin(a));
    bright = 0.62 + (1.0 - uCalm) * pk(u, 2.0, 0.4, -1.0, T);
    sz = 0.0125;
  } else if (ring < 3.5) {
    alive = object ? 0.0 : 1.0;
    th = (u + slide) * TAU;
    a = th + uPhase * 0.3 + spin * 0.8;
    r = 0.515 + (s2 - 0.5) * 0.008;
    p = r * vec2(cos(a), sin(a));
    bright = 0.4;
    sz = 0.009;
  } else if (ring < 4.5) {
    // Chronometer ticks: the whole bezel steps with uStepped; the tick at the fixed pointer lights.
    float i = floor(u * 60.0);
    float major = mod(i, 5.0) < 0.5 ? 1.0 : 0.0;
    alive = object ? major : (focus ? (mod(i, 2.0) < 0.5 ? 1.0 : 0.0) : 1.0);
    float len = mix(0.030, 0.062, major) * (object ? 1.3 : 1.0);
    r = 0.865 - len * v;
    a = i * TAU / 60.0 + uStepped + (s2 - 0.5) * 0.010 / r;
    p = r * vec2(cos(a), sin(a));
    float diff = abs(mod(a + PI * 0.5 + PI, TAU) - PI);
    float hit = exp(-pow(diff / (TAU / 60.0 * 0.8), 2.0));
    bright = mix(0.85, 1.3, major) + (1.0 - uCalm) * hit * 2.4;
    lay = 1.0;
    sz = 0.0115;
  } else if (ring < 5.5) {
    th = (u + slide) * TAU;
    float outer = v < 0.5 ? 0.0 : 1.0;
    a = th + (outer > 0.5 ? 1.0 : -1.0) * uPhase * 0.16;
    r = mix(0.795, 0.865, outer) + (s2 - 0.5) * 0.008;
    p = r * vec2(cos(a), sin(a));
    bright = 0.4 + (1.0 - uCalm) * 0.7 * pk(u, 3.0, 0.18, outer > 0.5 ? 1.0 : -1.0, T);
    lay = 1.0;
    sz = 0.0095;
  } else if (ring < 6.5) {
    float aW = -uStepped * (5.0 / 3.0);
    th = u * TAU;
    r = v < 0.7 ? gearR(th, 18.0, 0.19, 0.06, 1.0) : 0.06;
    a = th + aW;
    p = (r + (s2 - 0.5) * 0.008) * vec2(cos(a), sin(a));
    bright = 0.7 + (1.0 - uCalm) * 0.9 * pk(u, 1.0, 0.6, 1.0, T);
    lay = 1.0;
    sz = 0.0125;
  } else if (ring < 7.5) {
    float aW = -uStepped * (5.0 / 3.0);
    float k = floor(u * 3.0);
    a = aW + PI * 0.5 + k * TAU / 3.0 + (s2 - 0.5) * 0.03;
    r = 0.06 + 0.14 * v;
    p = r * vec2(cos(a), sin(a));
    bright = 0.65;
    lay = 1.0;
    sz = 0.011;
  } else if (ring < 8.5) {
    alive = hostile ? 1.0 : 0.0;
    float k = floor(u * 3.0);
    float u2 = fract(u * 3.0);
    float ca = PI * 0.5 + k * TAU / 3.0;
    th = u2 * TAU;
    float dirk = mod(k, 2.0) < 0.5 ? 1.0 : -1.0;
    float gr = th + dirk * uPhase * 0.9 + spin * 1.3;
    float rr = v < 0.75 ? gearR(th, 12.0, 0.062, 0.026, 0.0) : 0.026;
    p = 0.715 * vec2(cos(ca), sin(ca)) + rr * vec2(cos(gr), sin(gr));
    bright = 0.75;
    sz = 0.0105;
  } else if (ring < 9.5) {
    // Loose dust: orbits between the rings in both directions, drifting in and out.
    alive = object ? step(0.5, fract(s4 * 7.3)) : 1.0;
    float dir = s4 > 0.5 ? 1.0 : -1.0;
    r = 0.12 + 0.84 * pow(s1, 0.8) + 0.03 * sin(uPhase * 0.8 + s3 * TAU);
    a = s2 * TAU + dir * uPhase * (0.18 + 0.5 * s3) + spin * (0.5 + s3);
    p = r * vec2(cos(a), sin(a));
    bright = 0.22 + 0.3 * s3;
    sz = 0.0085;
  } else if (ring < 10.5) {
    // The rope prompt: a stencilled F, upright on screen, standing at the circle's screen-bottom (6 o'clock) edge as the chase camera sees it (screen right = world -x,
    // screen up = world +z). It
    // exists only while the Line can latch this pick (uRope 1); the verb word lives in text, not here.
    alive = (uRope > 0.5 && uRope < 1.5) ? 1.0 : 0.0;
    const float GH = 0.30;
    const float GW = 0.21;
    float L = GH + 1.75 * GW;
    float sL = u * L;
    vec2 g;   // glyph space: x right, y up, origin at the glyph centre
    if (sL < GH) g = vec2(-0.5 * GW, -0.5 * GH + sL);
    else if (sL < GH + GW) g = vec2(-0.5 * GW + (sL - GH), 0.5 * GH);
    else g = vec2(-0.5 * GW + (sL - GH - GW), 0.08 * GH);
    g += (s2 - 0.5) * 0.006;
    p = vec2(-g.x, g.y - 1.17);
    bright = 1.05;
    sz = 0.0105;
  } else {
    // The hail glyph: a broadcast dot throwing three arcs screen-up, standing inside the blue
    // circle above its hub (screen right = world -x, screen up = world +z, as the F reads).
    // It exists only on the friendly class while the locked contact answers (uHail 1); the
    // verb word (HAIL) lives in text, not here.
    alive = (uHail > 0.5 && focus) ? 1.0 : 0.0;
    float seg = floor(u * 4.0);
    float t = fract(u * 4.0);
    vec2 g;
    if (seg < 0.5) {
      g = vec2((s2 - 0.5) * 0.04, (s3 - 0.5) * 0.04);
    } else {
      float R = seg < 1.5 ? 0.055 : (seg < 2.5 ? 0.095 : 0.135);
      float a = (t * 2.0 - 1.0) * 1.05;
      g = vec2(R * sin(a), R * cos(a)) + (s2 - 0.5) * 0.005;
    }
    p = vec2(-g.x, g.y + 0.30);
    bright = 1.15;
    sz = 0.011;
  }

  // Out of the Line's reach: half the particles gone and the rest in dashes (sparse, broken, quiet).
  if (uOut > 0.5) {
    alive *= step(0.5, fract(s3 * 13.7 + s1 * 3.1));
    alive *= step(0.3, fract(u * 16.0));
    bright *= 0.55;
  }
  // Past reach the rim itself is the hint: ten clean dashes instead of the sparse scatter.
  if (ring < 0.5 && uRope > 1.5) alive = step(fract(u * 10.0), 0.58);

  // Wander: every particle jitters on its own phases (frozen under reduced motion, where the clock is 0).
  p += 0.0030 * (0.6 + s3) * vec2(sin(uPhase * 3.1 + s1 * 37.0), cos(uPhase * 2.7 + s2 * 29.0));

  // Assembly: staggered by seed, streaming in from a wide scatter and snapping onto the mechanism.
  float e = uInstant > 0.5 ? 1.0 : clamp(uAge / 0.5 * 1.7 - s3 * 0.7, 0.0, 1.0);
  float snap = 1.0 - pow(1.0 - e, 3.0);
  vec2 scat = rot2(p * (1.5 + 1.6 * s4), (s1 - 0.5) * 3.2);
  vec2 pos = mix(scat, p, snap);
  // Release: unravel outward and fade (structural, over SIGIL_RETRACT_SECONDS).
  float rel = 1.0 - clamp(uRetract, 0.0, 1.0);
  float d = clamp(rel * 1.4 - s2 * 0.4, 0.0, 1.0);
  pos = mix(pos, rot2(p * (1.8 + 1.4 * s4), (s2 - 0.5) * 2.4), d * d);
  float vis = alive * (1.0 - d) * smoothstep(0.0, 0.2, e + 0.15);

  // Lock ripple: a brief hot flash as each particle snaps home (none in reduced flash / reduced motion).
  float lt = max(uAge - (0.2 + 0.3 * s3), 0.0);
  float ripple = (1.0 - uCalm) * (uInstant > 0.5 ? 0.0 : 1.6 * min(lt * 14.0, 1.0) * exp(-lt * 7.0));
  float twinkle = 1.0 + (1.0 - uCalm) * 0.18 * sin(uPhase * 5.0 + s1 * 50.0);
  bright = (bright + ripple) * twinkle;

  // Colour: the class colour with the hue drifting inside it; grey (object, out of reach) barely tints.
  float wave = 0.5 + 0.5 * sin(s1 * TAU + atan(pos.y, pos.x) * 2.0 + uPhase * 1.1);
  // Hostile hue drifts red -> magenta -> hot pink (a negative turn); the others drift a little either way.
  float hue = object ? 0.25 * (wave - 0.5) * 2.0 : -0.38 * wave * wave;
  vec3 col = hueRot(mix(uPrimary, uSecondary, 0.18 * s2), hue);
  if (uOut > 0.5) col = vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))) * 0.8;
  vCol = col * bright * uGain * (object ? 1.0 : 2.0) * vis;
  vHot = clamp((bright - 0.9) * 0.45, 0.0, 1.0);

  vec4 mv = modelViewMatrix * vec4(pos.x, lay * uParallax, pos.y, 1.0);
  float depth = projectionMatrix[3][3] > 0.5 ? 1.0 : max(-mv.z, 0.01);
  float sizePx = 2.5 * sz * (0.85 + 0.3 * s4) * uScale * projectionMatrix[1][1] * uViewH * 0.5 / depth;
  // Distant markers keep a readable dot rather than vanishing; the extra size is paid for in brightness.
  vCol *= clamp(sizePx / 3.0, 0.4, 1.0);
  gl_PointSize = clamp(sizePx, 3.0, 40.0);
  gl_Position = vis > 0.003 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const PARTICLE_FRAG = /* glsl */`
precision highp float;
varying vec3  vCol;
varying float vHot;
uniform float uFade;     // 1 = on; fades to 0 with the card screens (multiplies the white specular too)
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(c, c);
  if (d2 > 1.0) discard;
  float body = exp(-d2 * 2.6) * 0.62;
  float core = exp(-d2 * 14.0);
  vec3 col = vCol * body + mix(vCol, vec3(1.0), 0.55) * core * (0.5 + vHot * 1.6);
  gl_FragColor = vec4(col * uFade, 1.0);
}
`;

// Static particle layout, written once. Deterministic: the same marker on every launch.
function buildParticleGeometry() {
  const n = SIGIL_PARTICLE_COUNT;
  const slot = new Float32Array(n * 3);
  const seed = new Float32Array(n * 4);
  let st = 0x9e3779b1;
  const rnd = () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 4294967296; };
  let i = 0;
  const put = (ring, u, v) => {
    slot[i * 3] = ring; slot[i * 3 + 1] = u; slot[i * 3 + 2] = v;
    seed[i * 4] = rnd(); seed[i * 4 + 1] = rnd(); seed[i * 4 + 2] = rnd(); seed[i * 4 + 3] = rnd();
    i++;
  };
  for (let ring = 0; ring < RING_COUNTS.length; ring++) {
    const c = RING_COUNTS[ring];
    for (let k = 0; k < c; k++) {
      if (ring === 4) {
        const per = c / 60;
        const tick = Math.floor(k / per);
        const j = k % per;
        put(4, (tick + 0.5) / 60, (j + rnd() * 0.8) / per);
      } else if (ring === 7) {
        const per = c / 3;
        put(7, (Math.floor(k / per) + 0.5) / 3, ((k % per) + rnd() * 0.8) / per);
      } else if (ring === 8) {
        const per = c / 3;
        put(8, (Math.floor(k / per) + ((k % per) + rnd() * 0.8) / per) / 3, rnd());
      } else {
        put(ring, (k + rnd() * 0.8) / c, rnd());
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(slot, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  // The unit-disc layout never leaves a radius of about 3 (the scatter), so cull with a fixed sphere.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 4);
  return geometry;
}

const _viewSize = new THREE.Vector2();

export class SelectionSigil {
  constructor(scene = null) {
    const uniforms = {
      uPrimary: { value: new THREE.Color(PALETTE.friendly.primary) },
      uSecondary: { value: new THREE.Color(PALETTE.friendly.secondary) },
      uKlass: { value: CLASS_CODE.friendly },
      uPhase: { value: 0 },
      uStepped: { value: 0 },
      uAge: { value: 1 },
      uInstant: { value: 0 },
      uRetract: { value: 1 },
      uFlash: { value: 1 },
      uCalm: { value: 0 },
      uBreath: { value: 0.5 },
      uOut: { value: 0 },
      uRope: { value: 0 },
      uHail: { value: 0 },
      uScale: { value: 1 },
      uParallax: { value: SIGIL_PARALLAX_MIN },
      uViewH: { value: 800 },
      uHull: { value: 1 / SIGIL_RADIUS_SCALE },
      // The card-screen hide: a persistent multiplier both shaders honour (uGain is reset every
      // setSubject and the ink shader ignores it, so the hide needs its own uniform).
      uFade: { value: 1 },
      // The selected body is the combat subject. Keep the light below the radiance of a weapon
      // contact so chips, shield hits and attached tools stay readable inside it.
      uGain: { value: 1.0 },
    };

    // The dark pool: the early 'over' draw (premultiplied), the root of the marker.
    const geometry = new THREE.PlaneGeometry(2, 2, 1, 1);
    geometry.rotateX(-Math.PI / 2);
    const poolMaterial = new THREE.ShaderMaterial({
      name: 'sf-selection-sigil-ink',
      uniforms,
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      toneMapped: false,
    });
    poolMaterial.forceSinglePass = true;
    const mesh = new THREE.Mesh(geometry, poolMaterial);
    mesh.name = 'sf-selection-sigil';
    mesh.userData.presentationRole = 'target-instrument';
    // A selection must answer immediately; prepare this live material before flight handoff.
    mesh.userData.spacefaceOpeningImmediateFirstUse = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = SELECTION_SIGIL_INK_RENDER_ORDER;
    mesh.visible = false;

    // The light: one Points draw, plain additive. rtScene is linear HDR and a raw ShaderMaterial never
    // receives three's tonemapping chunk, so this writes linear radiance deliberately; the hot cores run
    // past 1.0 so the selective bright-pass blooms them.
    const pointsMaterial = new THREE.ShaderMaterial({
      name: 'sf-selection-sigil-particles',
      uniforms,
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    pointsMaterial.forceSinglePass = true;
    const pointsGeometry = buildParticleGeometry();
    const points = new THREE.Points(pointsGeometry, pointsMaterial);
    points.name = 'sf-selection-sigil-particles';
    points.frustumCulled = false;
    points.renderOrder = SELECTION_SIGIL_RENDER_ORDER;
    // Point sizes are screen-consistent: tell the shader the height of whatever is being drawn into.
    points.onBeforeRender = (renderer) => {
      const rt = renderer.getRenderTarget();
      uniforms.uViewH.value = rt ? rt.height : renderer.getDrawingBufferSize(_viewSize).y;
    };
    mesh.add(points);
    if (scene && typeof scene.add === 'function') scene.add(mesh);

    this.mesh = mesh;
    this._points = points;
    this._u = uniforms;
    this._x = 0;
    this._z = 0;
    this._radius = 0;
    this._id = null;
    this._klass = SIGIL_CLASS.FRIENDLY;
    this._hailGlyph = false;
    this._tintTarget = null;
    this._tintSettled = false;
    this._clock = 0;
    // Reduced motion freezes the clock itself rather than only the arrival: uPhase drives every
    // rotor, drift and hue cycle, so advancing it would keep the marker moving under a preference
    // that asked it not to.
    this._motionReduce = false;
    this._age = 0;
    this._retract = 1;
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
    const reducedFlash = profile.id === 'reduced-flash' || profile.id === 'reduced-motion-and-flash';
    this._u.uInstant.value = reducedMotion ? 1 : 0;
    this._motionReduce = reducedMotion;
    // Reduced flash: no travelling bright packets, lit tick, lock ripple or twinkle (uCalm); every
    // figure stays at full strength. uFlash keeps the shared profile's authored scale for diagnostics.
    this._u.uCalm.value = reducedFlash ? 1 : 0;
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
   * Track a subject. Called every frame it exists, so it also advances the marker's clock.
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
    // A new subject re-runs the whole arrival: the particles stream in onto the new body rather than
    // sliding across the sector, so a retarget reads as a fresh acquisition, not a teleport.
    if (!subject || subject.id !== this._id) {
      this._age = 0;
      this._vernierHold = 0;
      this._vernierMove = 1;
    }
    this._retract = 1;
    const out = klass === SIGIL_CLASS.CARGO && subject && subject.reach === REACH_OUT;
    // The rope prompt rides on the same verdict for every pick the Line could take.
    const rope = subject && subject.reach === REACH_OUT ? 2 : subject && subject.reach === REACH_IN && subject.fKey === true ? 1 : 0;
    // The hail glyph rides only on the blue class: a hostile or cargo subject handed a stray
    // hailGlyph flag by a caller still draws no broadcast mark.
    this._hailGlyph = klass === SIGIL_CLASS.FRIENDLY && !!subject && subject.hailGlyph === true;
    const run = out ? step * SIGIL_OUT_CLOCK : step;
    if (!this._motionReduce) this._clock += run;
    this._age += step;

    const fit = SIGIL_RADIUS_SCALE * (klass === SIGIL_CLASS.CARGO ? SIGIL_OBJECT_SCALE : 1);
    const radius = sigilRadius(subject && subject.radius, fit);
    this._id = subject ? subject.id : null;
    this._x = x;
    this._z = z;
    this._radius = radius;
    // The marker lies under the hull: deck layer on the ground under it, bezel layer just below its base.
    const heights = sigilLayerHeights(subject && subject.radius);
    this.mesh.position.set(x, heights.deck, z);
    this.mesh.scale.set(radius, 1, radius);
    const base = Number(subject && subject.radius);
    this._u.uHull.value = radius >= SIGIL_RADIUS_MAX - 1e-6 && base > 0
      ? Math.min(0.8, Math.max(1 / SIGIL_RADIUS_SCALE, base / radius)) : 1 / SIGIL_RADIUS_SCALE;
    this._u.uScale.value = radius;
    this._u.uParallax.value = heights.parallax;
    this._u.uGain.value = 1.0;
    this._u.uOut.value = out ? 1 : 0;
    this._u.uRope.value = rope;
    this._u.uHail.value = this._hailGlyph ? 1 : 0;
    this._tint(klass, step);

    this._u.uPhase.value = this._clock * 0.62;
    this._u.uAge.value = this._age;
    this._u.uRetract.value = 1;
    this._stepVernier(run);
    this._syncBreath();
    this.mesh.visible = true;
    return true;
  }

  /**
   * The card-screen hide multiplier (frameMarks.js). 1 = fully on, 0 = gone. Kept out of setSubject so
   * a subject refresh does not pop the fade back on mid-hand; the reticle writes it once per frame.
   */
  setFade(a) {
    if (this._disposed || !this._u) return;
    const v = Number(a);
    this._u.uFade.value = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  }

  _syncBreath() {
    // The outer gear breathes (reduced motion holds it at half).
    this._u.uBreath.value = this._motionReduce ? 0.5 : 0.5 + 0.5 * Math.sin(this._clock * Math.PI * 2 / SIGIL_BREATH_SECONDS);
  }

  /**
   * Begin (or continue) unravelling the marker. Structural, not a dissolve: the particles stream
   * outward and thin out over SIGIL_RETRACT_SECONDS, then the mesh is hidden outright.
   */
  clear(dt = 0, settings = null) {
    if (this._disposed || !this.mesh || !this.mesh.visible) return;
    this._applyAccessibility(settings);
    const step = Math.min(Math.max(Number(dt) || 0, 0), MAX_STEP_SECONDS);
    // Reduced motion reaches every state instantly. An unravel nothing can see is just a delayed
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
    this._syncBreath();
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
      renderOrder: this._points ? this._points.renderOrder : null,
      klass: this._klass,
      hailGlyph: this._hailGlyph === true,
      fade: this._u ? this._u.uFade.value : 1,
      radius: this._radius,
      x: this._x,
      z: this._z,
      particles: SIGIL_PARTICLE_COUNT,
    };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this.mesh) {
      this.mesh.removeFromParent();
      if (this.mesh.geometry) this.mesh.geometry.dispose();
      if (this.mesh.material) this.mesh.material.dispose();
      if (this._points) {
        this._points.geometry.dispose();
        this._points.material.dispose();
      }
      this.mesh = null;
    }
    this._points = null;
    this._u = null;
  }
}
