// Selection is an instrument under the displayed hull. The deck takes a
// soft keyline before combat renders. A second depth-tested additive layer
// carries the clockwork, reach dashes and action marks. Only uniforms move.
// The free pointer transports light into this mechanism on acquisition: the
// carry stroke lands on the rim at `entry`, and the existing gear teeth
// assemble outward from that point behind one short capture wave. The vernier
// ticks on the free pointer's escapement beat and the bright edge sits on the
// same screen side, so the two marks read as one mechanism.

import * as THREE from 'three';

import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { contactHailAvailability } from '../data/contactHail.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { createTargetTruth, projectTargetTruth } from '../combat/targetTruth.js';
import { presentedXZ } from './frameView.js';
import { latchTargetWithinReach, lineAcquisition } from '../ui/line/model.js';
import { taughtLatchKey } from '../onboarding/verbSpeech.js';
import { resolveVfxAccessibilityProfile } from './vfxAccessibility.js';
import { escapementTicks } from './freePointer.js';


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

/** Departure is a structural reverse of the arrival order, not a dissolve. Short: the old mark
 * must be out of the way of the live aim at once (FX-50 clamps decorative travel to ~120 ms). */
export const SIGIL_RETRACT_SECONDS = 0.12;
/** The capture wave: from the carry stroke's landing point round the rim and closed. */
export const SIGIL_CAPTURE_SECONDS = 0.16;
/** Where the teeth assemble from when no stroke carried the selection in (pad, lab, warm-up):
 * the top of the screen (world +z faces away from the chase camera). */
export const SIGIL_DEFAULT_ENTRY = Math.PI / 2;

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
  // Lifted to about 0.9 luminance so the gray reads as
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
  float e = uInstant > 0.5 ? 1.0 : clamp(uAge / ${SIGIL_CAPTURE_SECONDS.toFixed(3)}, 0.0, 1.0);
  float band = smoothstep(0.40, 0.58, r) * (1.0 - smoothstep(0.86, 0.985, r));
  float a = band * (uKlass < 0.5 ? 0.62 : 0.5) * e * clamp(uRetract, 0.0, 1.0) * (uOut > 0.5 ? 0.5 : 1.0);
  // The faint modeled guide: a low neon line under each ring path; the current travels along it.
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
// The light is evaluated in polar coordinates. A moving head and its
// afterglow share each machined path. No point grid or per-frame uploads.
const LIGHT_FRAG = /* glsl */`
precision highp float;
varying vec2 vP;
uniform vec3 uPrimary, uSecondary;
uniform float uKlass, uPhase, uStepped, uInstant, uCalm, uAge, uBreath;
uniform float uOut, uRope, uHail, uHull, uRetract, uFade, uEntry;
const float TAU = 6.283185307;
const float CAPTURE_S = ${SIGIL_CAPTURE_SECONDS.toFixed(3)};
// Up-left on screen in plane space: the chase camera looks along +z with world +x to screen left.
// The free pointer's highlight uses the same screen direction.
const vec2 HIGHLIGHT = vec2(.70710678, .70710678);
float stroke(float d, float halfWidth, float px) {
  float w = max(halfWidth, .46*px);
  return 1.0-smoothstep(w-.56*px,w+.56*px,abs(d));
}
float pitch(float a, float count) {
  return abs(fract(a*count+.5)-.5);
}
// Distances to the crown, root and sloping flank of the nearest tooth.
// Both radial and angular distance matter along a nearly vertical gear edge.
float gearDistance(float a,float q,float count,float base,float height) {
  float span=TAU*base/count;
  vec2 p=vec2(pitch(a,count)*span,q-base);
  vec2 crown=vec2(.14*span,height),root=vec2(.31*span,0.0);
  vec2 edge=root-crown;
  float h=clamp(dot(p-crown,edge)/dot(edge,edge),0.0,1.0);
  float flank=length(p-crown-edge*h);
  float face=p.x<crown.x?abs(p.y-height):p.x>root.x?abs(p.y):flank;
  return min(face,flank);
}
float current(float a) {
  float d = fract(a);
  return exp(-7.0*d) * smoothstep(0.0,.025,d);
}
float segment(vec2 p,vec2 a,vec2 b) {
  vec2 ab=b-a;
  return length(p-a-ab*clamp(dot(p-a,ab)/dot(ab,ab),0.0,1.0));
}
void main() {
  float r=length(vP);
  float px=max(.0001,length(vec2(dFdx(r),dFdy(r))));
  // The capture runs once from the stroke's landing point. Only a fold changes the figure's size.
  float cap=uInstant>.5?1.0:clamp(uAge/CAPTURE_S,0.0,1.0);
  float t=cap;
  float live=uFade*uRetract;
  float gate=uRetract;
  float energy=0.0, white=0.0;
  if(r>1.02){
    if(uRope<.5 || uRope>1.5 || vP.y>-.99 || abs(vP.x)>.17)discard;
    vec2 p=vec2(-vP.x,vP.y+1.19);
    float d=min(segment(p,vec2(-.09,-.135),vec2(-.09,.135)),
      min(segment(p,vec2(-.09,.135),vec2(.105,.135)),segment(p,vec2(-.09,.017),vec2(.057,.017))));
    white=stroke(d,.019,px)*t;
    energy=white;
  }else if(uHail>.5 && uKlass>.5 && uKlass<1.5 && abs(vP.x)<.17 && vP.y>.23 && vP.y<.51){
    vec2 p=vP-vec2(0.0,.30);
    float h=length(p);
    float d=min(abs(h-.067),min(abs(h-.115),abs(h-.163)));
    white=t*max(stroke(h,.022,px),step(h*.45,p.y)*stroke(d,.009,px));
    energy=white;
  }else{
    float scale=.42+.58*gate;
    float distanceToRim=r/scale;
    if(distanceToRim>1.02 || distanceToRim<.44)discard;
    float q=distanceToRim;
    float pixel=px/scale;
    float a=atan(vP.y,vP.x)/TAU;
    float spin=(1.0-gate)*(1.0-gate)*.22;
    float rotor=a-.049*uPhase-spin;
    float reverse=a+.083*uPhase+spin;
    float calm=1.0-max(uInstant,uCalm);
    bool cargo=uKlass>1.5;
    float n=cargo?24.0:(uKlass<.5?36.0:30.0);
    // The outer gear is a contour with short bevels, never a row of points.
    float detail=smoothstep(3.0,7.0,TAU/(n*pixel));
    float profile=gearDistance(rotor,q,n,.926,.05*detail);
    float lip=stroke(profile,.0085,pixel);
    float rail=stroke(q-.886,.005,pixel);
    float stepAngle=a-uStepped/TAU;
    float major=stroke(pitch(stepAngle,12.0)*TAU*.84/12.0,.012,pixel);
    float minor=stroke(pitch(stepAngle,60.0)*TAU*.84/60.0,.005,pixel);
    float ticks=major*stroke(q-.821,.036,pixel);
    if(!cargo)ticks=max(ticks,minor*stroke(q-.84,.015,pixel)*.61*detail);
    float shoulder=stroke(q-.762,.004,pixel)*smoothstep(.035,.075,pitch(reverse,4.0));
    float c=calm*current(4.0*rotor-uPhase*1.65);
    float bank=smoothstep(.025,.075,pitch(rotor,4.0));
    float gear=(lip*(.83+.95*c)+.43*rail)*bank;
    float inner=0.0;
    if(!cargo && uHull<.61){
      float face=gearDistance(reverse,q,18.0,.565,.036*detail);
      inner=(stroke(face,.007,pixel)*.78+.35*stroke(q-.51,.005,pixel))
          *smoothstep(.08,.14,pitch(reverse,3.0));
    }
    // Assembly: the existing teeth light outward both ways round the rim from where the stroke
    // landed, behind one wave front that meets itself opposite and is gone.
    float fromEntry=abs(fract(a-uEntry/TAU+.5)-.5);
    float front=cap*.54;
    float built=cap>=1.0?1.0:1.0-smoothstep(front-.04,front,fromEntry);
    float wave=cap>=1.0?0.0:exp(-pow((fromEntry-front)/.028,2.0))*(1.0-cap*.6);
    float build=built*smoothstep(.0,.38,gate-pitch(rotor,4.0)*.91);
    float sun=.72+.28*max(dot(vP/max(r,1e-4),HIGHLIGHT),0.0);
    energy=build*(gear+ticks*.74+shoulder*.45)+inner*built*smoothstep(.12,.82,gate);
    white=build*sun*((.13+c)*lip*bank+.42*major*ticks+.35*inner*calm*current(3.0*reverse+uPhase*1.9));
    // Reduced flash keeps the front as plain figure light, never a white flash.
    float crest=wave*(lip+.6*rail+.5*ticks);
    energy+=crest*.7;
    white+=crest*1.3*(1.0-uCalm);
    energy+=.18*exp(-profile/max(pixel*1.7,.022))*build*bank;
    if(uRope>1.5){
      float dash=1.0-smoothstep(.265,.30,pitch(a,10.0));
      energy=(lip+.46*rail)*dash*gate;
      white=0.0;
    }
  }
  vec3 base=uOut>.5?vec3(.55):uPrimary;
  vec3 rgb=base*energy*(.92+.12*uBreath)+uSecondary*white;
  gl_FragColor=vec4(rgb*live,1.0);
}
`;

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
      uHull: { value: 1 / SIGIL_RADIUS_SCALE },
      uFade: { value: 1 },
      uEntry: { value: SIGIL_DEFAULT_ENTRY },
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

    const lightMaterial = new THREE.ShaderMaterial({
      name: 'sf-selection-sigil-light', uniforms,
      vertexShader: POOL_VERT, fragmentShader: LIGHT_FRAG,
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, toneMapped: false, forceSinglePass: true,
    });
    // The bezel extends below the dial only far enough for the latch hint.
    const lightGeometry = new THREE.PlaneGeometry(2.08, 2.40);
    lightGeometry.rotateX(-Math.PI / 2);
    lightGeometry.translate(0, 0, -.16);
    const light = new THREE.Mesh(lightGeometry, lightMaterial);
    light.name = 'sf-selection-sigil-light';
    light.userData.spacefaceOpeningImmediateFirstUse = true;
    light.frustumCulled = false;
    light.renderOrder = SELECTION_SIGIL_RENDER_ORDER;
    mesh.add(light);
    if (scene && typeof scene.add === 'function') scene.add(mesh);

    this.mesh = mesh;
    this._light = light;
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
    this._beat = null;
    this._out = false;
    this._disposed = false;
  }

  /**
   * Share the free pointer's escapement beat (wall seconds on the same frame clock). Once set, the
   * vernier snaps on the pointer's beat instead of its own hold timer, so both marks tick together.
   */
  setBeat(clock) {
    const v = Number(clock);
    this._beat = Number.isFinite(v) ? v : null;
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
    // On the pointer's beat (a pick past reach keeps its own near-stalled clock).
    if (this._beat != null && !this._out) {
      const ticks = escapementTicks(this._beat);
      const whole = Math.floor(ticks);
      this._vernierIndex = whole % VERNIER_DETENTS;
      this._u.uStepped.value = (this._vernierIndex + (ticks - whole)) * detent;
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
    // A new subject re-runs the whole arrival: the mechanism winds onto the new body instead of
    // sliding across the sector, so a retarget reads as a fresh acquisition, not a teleport.
    if (!subject || subject.id !== this._id) {
      this._age = 0;
      this._vernierHold = 0;
      this._vernierMove = 1;
      // Where the carry stroke landed: the teeth assemble from that point of the rim.
      const entry = Number(subject && subject.entry);
      this._u.uEntry.value = subject && subject.entry != null && Number.isFinite(entry) ? entry : SIGIL_DEFAULT_ENTRY;
    }
    this._retract = 1;
    const out = klass === SIGIL_CLASS.CARGO && subject && subject.reach === REACH_OUT;
    this._out = !!out;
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
    this._light.position.y = heights.parallax;
    this._u.uOut.value = out ? 1 : 0;
    this._u.uRope.value = rope;
    this._u.uHail.value = this._hailGlyph ? 1 : 0;
    // A fresh selection arrives in its own colour (the carry stroke already wore it); only a class
    // change on the same body eases.
    this._tint(klass, this._age === step ? 0 : step);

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
   * Unwind the four banks back toward the hub over SIGIL_RETRACT_SECONDS, then hide the mesh.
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
      renderOrder: this._light ? this._light.renderOrder : null,
      klass: this._klass,
      hailGlyph: this._hailGlyph === true,
      fade: this._u ? this._u.uFade.value : 1,
      radius: this._radius,
      x: this._x,
      z: this._z,
      particles: 0,
    };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this.mesh) {
      this.mesh.removeFromParent();
      if (this.mesh.geometry) this.mesh.geometry.dispose();
      if (this.mesh.material) this.mesh.material.dispose();
      if (this._light) {
        this._light.geometry.dispose();
        this._light.material.dispose();
      }
      this.mesh = null;
    }
    this._light = null;
    this._u = null;
  }
}
