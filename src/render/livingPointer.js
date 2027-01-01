// The friend: a swarm of alien light that holds on to your ship with its tail and reaches wherever you
// point. It IS the pointer. Its white eye sits on the very pixel the mouse is on, the same frame, always;
// everything alive about it happens round that point and late. Its shape is worked out in friendShape.js.
//
//   EYE     one white point. Nothing else comes near it but the finger.
//   ARMS    five places for them, and a bright one in each for a power on the bar: streams of separate specks
//           that turn about each other and step along like clockwork. An arm that is out on a job is missing,
//           and is back when the power is. Where there is no power yet the crew alone keeps the shape.
//   FINGER  rests on what F would take. On F it is the claw.
//   TAIL    half a hull of it at the hand and half at the winch, pointing at each other, and nothing between:
//           only the real Rope is ever a whole line.
//   CREW    everyone else, drifting out along one arm and back along the next. They do all the jobs:
//
//   MARK    two halves of a faceted rosette bite a hostile, square clasps hold cargo, blue arcs greet a friend.
//   GRIP    the claw on the Rope just short of what it holds. Nothing is ever drawn over the ball, and
//           nothing counts it: the ball is the thing to look at.
//   BRACE   paired spines backing up that claw when the pilot takes on something heavy.
//   VISIT   a few that go and pass round your own hull.
//   STRAND  the taut thread out of the aim point while the leash is pulled.
//   POUR    the swarm running up the Rope into your ship, the once it is found.
//   SHOVE   strokes of the same specks, out of your hull at everything in reach (friendShove.js).
//   PULL    an arm to a knot of light, and from the knot a hand on every body the force has (friendPull.js).
//   GRIP ON Telekinesis: all the arms out of the eye, round every box you draw and on to what is in it (friendGrip.js).
//           The eye is bare until the throw, and the crew's light comes back to it as the power does.
//
// Every place a grain can be is worked out live each frame. Only the distance still to go eases, so a
// mark never lags the ship it is on. Nothing here reads game state: the caller (targetReticle.js) fills
// one record per frame. Two instanced draws of one material, fixed arrays, no per-frame allocation, no
// clock of its own. The body is drawn first, in the room, so hulls hide it and shots cross over it; the
// eye, the marks, the gun sight and the claw are drawn last, as they always were.

import * as THREE from 'three';
import { MASSLINE_CABLE_BLUE, MASSLINE_CABLE_RED } from './masslinePresentation.js';
import { clamp01 } from '../core/math.js';
import {
  armPoint, createLimbs, FINGER, foldNear, FRIEND, JOINTS, onLimb, smoothstep, stepTrip, swoopPoint, SWOOP, TAIL, tick,
} from './friendShape.js';
import { createVolley, SHOVE, VOLLEY_GRAINS } from './friendShove.js';
import { createHaul, HAUL_GRAINS } from './friendPull.js';
import { createGrip, GRIP_GRAINS } from './friendGrip.js';

export const GRAINS = 320;
const LOOSE = 0, MARK = 1, GRIP = 2, VISIT = 3, STRAND = 4, POUR = 5, BRACE = 6;
const ROLES = 7;
export const POINTER_ROLE = Object.freeze({ LOOSE, MARK, GRIP, VISIT, STRAND, POUR, BRACE });

// Whose place a grain keeps while it has no job. The arms and the tail are never lent out.
const ARM_GRAINS = 16;
const FINGER_0 = FRIEND.arms * ARM_GRAINS, FINGER_GRAINS = 16;
const TAIL_0 = FINGER_0 + FINGER_GRAINS, TAIL_GRAINS = 20;
const CREW_0 = TAIL_0 + TAIL_GRAINS, CREW = GRAINS - CREW_0;
/** First grain and the one past the last, of each part of the body. */
export const SEATS = Object.freeze({
  arms: [0, FINGER_0], finger: [FINGER_0, TAIL_0], tail: [TAIL_0, TAIL_0 + TAIL_GRAINS / 2], winch: [TAIL_0 + TAIL_GRAINS / 2, CREW_0], crew: [CREW_0, GRAINS],
});

export const LIVING_POINTER = Object.freeze({
  radiusPx: 18,       // radius within which the pointer notices its own ship
  body: FINGER_0 + TAIL_GRAINS, // the arms and the tail are never lent to a job
  eyePx: 3,           // the eye's radius
  markS: 0.1,         // a lock closes in this time
  homeS: 0.34,
  diveS: 0.1,         // the claw reaches the catch as the Rope does
  runS: 0.25,         // let go, it runs on with the load this long, then home
  openS: 1.0,         // a run opens with it leaving the hull and settling on the cursor
  visitors: 6,
  visitS: 1.7,
  visitEveryS: 7,
  pourS: 1.3,         // waking: up the Rope and into the hull
  hushS: 2.1,         // then nothing, until here
});
const P = LIVING_POINTER;
const TAU = Math.PI * 2;

// Ten pairs of the crew hold the hull's shoulders for the first half second of a run.
const LAUNCH_PAIRS = 10;
const LAUNCH_EDGE = GRAINS - LAUNCH_PAIRS * 2;
// Five crystal bays per side. The gaps at twelve and six leave the lead glyph
// and the latch / hail stencils unobstructed.
const ARC_STEP = TAU / 26;
const arcX = Float32Array.from({ length: 11 }, (_, i) => Math.cos((i - 5) * ARC_STEP));
const arcY = Float32Array.from({ length: 11 }, (_, i) => Math.sin((i - 5) * ARC_STEP));

// ---- the draw ---------------------------------------------------------------------------------------
const FLOATS = 16;
const VOLLEYS = 2; // a card fires Shove again half a second later
const SHOVE_ARM = 1;
const PULL_ARM = 0, HAULS = 2; // and Pull too
const EXTRA = 4; // lead glyph, hit tick, the eye and the light between the seated facets
const SHAPE_GRAIN = 0, SHAPE_CENTRE = 1, SHAPE_GLYPH = 2, SHAPE_TICK = 3, SHAPE_ORBIT = 4, SHAPE_IRIS = 5;
const ON_GLASS = 0, OVER = 1, IN_WORLD = 2;

const VERT = /* glsl */`
attribute vec4 aAt;    // local world position, shape
attribute vec4 aGlass; // screen position (ndc), where it is drawn: 0 glass, 1 world on top, 2 world in depth; ink + heat
attribute vec4 aTint;
attribute vec4 aRun;   // half its length as a vector (world units, or px on the glass), half its width in px; below 0 it is a tadpole, thick at the head
uniform vec2 uRes;
varying vec2 vQ;
varying float vHalf;
varying float vWide;
varying float vShape;
varying float vHeat;
varying vec4 vTint;
varying float vTail;
void main() {
  vTint = aTint;
  vShape = aAt.w;
  vHeat = aGlass.w;
  vWide = abs(aRun.w);
  vTail = aRun.w < 0.0 ? 1.0 : 0.0;
  if (vShape == 4.0) {
    // The same tilted plane as facet(), in the camera's own basis. Keep
    // depth testing so a craft can pass through the light on its near side.
    vHalf = 0.0;
    vTail = aGlass.x; // held on a throw solution
    vQ = position.xy;
    vec4 centre = modelViewMatrix * vec4(aAt.xyz, 1.0);
    centre.xyz += vec3(vQ.x * aRun.x, vQ.y * aRun.y - aRun.w, -vQ.y * aRun.z);
    gl_Position = projectionMatrix * centre;
    return;
  }
  vec2 at = aGlass.xy;
  float depth = -1.0;
  vec2 run = aRun.xy;
  if (aGlass.z > 0.5) {
    vec4 c = projectionMatrix * modelViewMatrix * vec4(aAt.xyz, 1.0);
    if (c.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    at = c.xy / c.w;
    if (aGlass.z > 1.5) depth = c.z / c.w;
    vec4 tip = projectionMatrix * modelViewMatrix * vec4(aAt.xyz + aRun.xyz, 1.0);
    run = tip.w > 0.0 ? (tip.xy / tip.w - at) * 0.5 * uRes : vec2(0.0);
  }
  float len = length(run);
  vec2 along = len > 0.01 ? run / len : vec2(1.0, 0.0);
  vHalf = min(len, 90.0);
  float room = vWide + 5.0;
  if (vShape == 5.0) {
    vHalf = 0.0; vTail = aGlass.x;
    vWide = clamp(len, 7.0, 25.0); room = vWide;
  } else if (vShape > 0.5) { vHalf = 0.0; along = vec2(1.0, 0.0); room = vWide; }
  vQ = vec2(position.x * (vHalf + room), position.y * room);
  vec2 px = along * vQ.x + vec2(-along.y, along.x) * vQ.y;
  gl_Position = vec4(at + px * 2.0 / uRes, depth, 1.0);
}
`;

const FRAG = /* glsl */`
precision highp float;
varying vec2 vQ;
varying float vHalf;
varying float vWide;
varying float vShape;
varying float vHeat;
varying vec4 vTint;
varying float vTail;
uniform float uDpr;
float segPx(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
void main() {
  float aa = 0.75 / uDpr;
  vec3 light; float cover;
  if (vShape < 0.5) {
    // A grain: a hot heart in a body of neon, a thin dark edge so it reads on bright plate, a breath of glow.
    float ink = floor(vHeat) * 0.1;
    float heat = fract(vHeat);
    float along = clamp(vQ.x / max(vHalf, 0.01), -1.0, 1.0) * 0.5 + 0.5;
    float wide = vWide * mix(1.0, mix(0.15, 1.0, along), vTail);
    float d = length(vec2(max(abs(vQ.x) - vHalf, 0.0), vQ.y)) - wide;
    float body = (1.0 - smoothstep(-aa, aa, d)) * mix(1.0, mix(0.25, 1.0, along), vTail);
    float heart = 1.0 - smoothstep(-wide, -wide * 0.25, d);
    float edge = 1.0 - smoothstep(1.1 - aa, 1.1 + aa, d);
    float glow = exp(-max(d, 0.0) * 0.95) * (1.0 - smoothstep(3.0, 5.0, d));
    light = mix(vTint.rgb, vec3(1.0), heart * heat) * body * (1.0 + 0.35 * heat) + vTint.rgb * glow * (1.0 - body) * 0.3;
    cover = max(body * 0.85, edge * ink * mix(1.0, along, vTail));
  } else if (vShape < 1.5) {
    // The eye: one white point in a dark socket, so it holds on bright plate. It never changes.
    float r = length(vQ), pip = vHeat;
    float body = 1.0 - smoothstep(pip - aa, pip + aa, r);
    float edge = 1.0 - smoothstep(pip + 1.5 - aa, pip + 1.5 + aa, r);
    light = mix(vec3(1.0), vTint.rgb, 0.45 * smoothstep(pip * 0.55, pip, r)) * body * 1.25
      + vTint.rgb * exp(-r * r * 0.05) * 0.30 * (1.0 - edge * 0.8);
    cover = edge * 0.88;
  } else if (vShape == 5.0) {
    // A narrow pupil in a split shell. The two facets scissor together
    // under tension. Their colour is the cable's overload signal.
    float unit = max(vWide, 1.0);
    vec2 p = vQ / unit;
    float blur = aa / unit;
    float load = vTail;
    float flare = vHeat;
    float span = 0.32 - load * 0.09;
    vec2 a = abs(p);
    float almond = a.y - span * (1.0 - 2.49 * p.x * p.x);
    float ridge = abs(almond);
    float lens = 1.0 - smoothstep(-blur, blur, almond);
    float rim = 1.0 - smoothstep(0.012, blur + 0.048, ridge);
    float ray = abs(atan(p.y, p.x + 0.0001));
    float radius = length(p);
    float spoke = 0.5 + 0.5 * cos(ray * 22.0 + 6.0 * radius);
    float iris = (1.0 - smoothstep(0.14, 0.27 + blur, radius)) * (0.61 + 0.39 * spoke);
    float pupil = abs(p.x) * (1.0 + load) + 0.23 * a.y;
    float slit = 1.0 - smoothstep(0.03, 0.066 + blur, pupil);
    float glint = 1.0 - smoothstep(0.01, 0.075 + blur, length(p - vec2(0.098, 0.082)));
    float groove = abs(a.y + 0.68 * a.x - (0.59 - 0.10 * load));
    float notch = 1.0 - smoothstep(0.0, 0.027 + blur, groove);
    notch *= smoothstep(0.08, 0.24, a.y) * (1.0 - smoothstep(0.43, 0.54, a.y));
    float tip = max(0.0, 1.0 - abs(a.x - 0.71) * 5.0 - a.y * 7.0);
    vec3 glass = vTint.rgb * (0.28 + 1.58 * iris) + vec3(0.56,0.85,1.0) * iris * (0.42 + flare * 0.54);
    glass *= 1.0 - slit * 0.99;
    light = (glass + glint * 1.65) * lens
      + mix(vTint.rgb, vec3(1.0), 0.41) * (rim + notch * 0.67 + tip * 1.38)
      + vTint.rgb * (1.0 - lens) * exp(-2.85 * ridge) * 0.45;
    cover = max(lens, max(rim, max(notch, tip))) * 0.94;
  } else if (vShape == 4.0) {
    // The inner cuts are nestled arches. Their peaks meet the swallowtail
    // facets at each odd sample of arcX/arcY. The even samples carry the
    // round sockets. Leave a split through the two poles for the lead and
    // the weight readout; never lay light over the centre of the hull.
    float r = length(vQ);
    float dr = max(0.0005, fwidth(r));
    if (r < 0.49 || r > 0.995) discard;
    float a = atan(vQ.y, abs(vQ.x) + 0.0001);
    float cell = abs(fract(a * ${(0.5 / ARC_STEP).toFixed(8)} + 0.5) - 0.5);
    float split = smoothstep(0.21, 0.32, abs(vQ.x) / r + 0.04 * step(0.0, vQ.y));
    float detail = 1.0 - smoothstep(0.021, 0.051, dr);
    float pulse = 0.5 + 0.5 * cos(a * 6.5 - vHeat);
    float gaze = pulse * pulse * pulse;
    float charge = vTail;

    // Two polished edges against an inked bevel. Even against the bright
    // face of the press the pointed outline keeps a dark side.
    float rail = min(abs(r - 0.88), abs(r - 0.625));
    float edge = 1.0 - smoothstep(0.0, 1.15 * dr, rail);
    float bevel = 1.0 - smoothstep(0.6 * dr, 2.9 * dr, rail);
    float echo = min(abs(r - 0.592), abs(r - 0.936));
    float hair = 1.0 - smoothstep(0.0, 0.89 * dr, echo);
    float arc = max(0.0, 1.0 - 4.0 * cell * cell);
    float cusp = abs(abs(r - 0.758) - 0.115 * arc);
    float inner = abs(abs(r - 0.758) + cell * 0.26 - 0.072);
    float thread = 1.0 - smoothstep(0.0, 1.04 * dr, min(cusp, inner));

    // A pupil of hot glass suspended in each arch and a second, smaller
    // setting at the seam. Light passes from socket to socket.
    float gem = abs(r - 0.758) + 0.37 * cell;
    float lens = 1.0 - smoothstep(0.005, 0.027 + dr, gem);
    float collar = abs(length(vec2(0.445 * (0.5 - cell), r - 0.89)) - 0.046);
    float studs = 1.0 - smoothstep(0.0, 1.12 * dr, collar);
    float line = 1.0 - smoothstep(0.0, 1.12 * dr, 0.37 * cell);
    line *= smoothstep(0.575, 0.63, r) * (1.0 - smoothstep(0.88, 0.98, r));
    float roll = 1.0 - smoothstep(0.0, 0.055 + dr, rail);
    float filigree = 0.74 * thread + studs + line * (0.34 + 0.58 * gaze) + hair * (0.28 + 0.50 * pulse);
    float wire = edge + detail * filigree;
    float glint = (0.34 + 0.39 * gaze + charge * 0.25) * edge
      + detail * (lens * (0.68 + gaze) + studs * 0.45 + line * gaze * 0.48);
    light = split * (vTint.rgb * (0.88 * wire + 0.20 * roll + 0.15 * gaze * bevel)
      + vec3(1.0, 0.82, 0.76) * glint);
    cover = split * min(0.93, 0.58 * bevel + 0.55 * wire + 0.69 * lens * detail);
  } else {
    // Hard glyphs: a lit line in a dark under-stroke, so they read on a light shaft and on tan decking alike.
    vec2 p = vQ;
    float dia = abs(abs(p.x) + abs(p.y) - 13.0) * 0.70710678;
    if (vShape < 2.5) {
      // Where the guns meet it: a diamond, with a thin cross in it once it stands off the hull it would hide.
      vec2 ap = abs(p);
      float d = vHeat > 0.5 ? min(dia, min(segPx(ap, vec2(2.0, 0.0), vec2(7.0, 0.0)), segPx(ap, vec2(0.0, 2.0), vec2(0.0, 7.0)))) : dia;
      light = vTint.rgb * (1.0 - smoothstep(0.75 - aa, 0.75 + aa, d));
      cover = (1.0 - smoothstep(1.7 - aa, 1.7 + aa, d)) * 0.7;
    } else {
      // A hit: three short marks standing off the diamond, and the diamond itself flashed.
      float t = 1e3;
      for (int i = 0; i < 3; i++) {
        float ang = -1.5707963 + float(i) * 2.0943951;
        vec2 dir = vec2(cos(ang), sin(ang));
        t = min(t, segPx(p, dir * 17.0, dir * 22.0));
      }
      float d = min(dia, t);
      light = vTint.rgb * (1.0 - smoothstep(1.1 - aa, 1.1 + aa, d));
      cover = (1.0 - smoothstep(2.6 - aa, 2.6 + aa, d)) * 0.7;
    }
  }
  light *= vTint.a; cover *= vTint.a;
  if (cover <= 0.004 && max(light.r, max(light.g, light.b)) <= 0.004) discard;
  gl_FragColor = vec4(light, cover);
}
`;

// ---- colours ----------------------------------------------------------------------------------------
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const BLUE = rgb(0x33a0ff);
const CYAN = rgb(0x52eaff);
const DEEP_BLUE = rgb(0x3a62ff);
const VIOLET = rgb(0xa066ff);
const GREY = rgb(0xc6d6ea);
const WHITE = [1, 1, 1];
const ROPE_BLUE = rgb(MASSLINE_CABLE_BLUE);
const ROPE_RED = rgb(MASSLINE_CABLE_RED);

const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
const smooth = smoothstep;
const easeOut = (t) => { const u = 1 - clamp01(t); return 1 - u * u * u; };

/** The record a caller fills each frame. Positions are in the render's own local frame. */
export function createPointerFrame() {
  return {
    dt: 0, t: 0, fade: 1, reduced: false, calm: false, asleep: false, snap: false, sparse: false, bare: false, crowd: false, tuck: false, pilotView: 0,
    width: 1280, height: 720,
    // The camera's axes: right, up, and into the picture. The default looks straight down.
    right: { x: -1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, into: { x: 0, y: -1, z: 0 },
    core: { on: false, nx: 0, ny: 0, x: 0, y: 0, z: 0, wpp: 0.5 },
    lens: { x: 0, y: 400, z: 0 },                  // where the camera is
    // Where the body hangs, right behind the eye: on the flight plane, or in third person at the depth of what is pointed at.
    body: { x: 0, y: 0, z: 0, wpp: 0.5 },
    home: { x: -200, y: 0, hull: 50 },             // from the eye to your ship on the glass, px, y up, and the hull's half length
    winch: { on: false, x: 0, y: 0, z: 0 },        // where the tail lives
    // What F would take: the nearest edge of it in the world, and that edge from the eye, px.
    reach: { on: false, id: null, x: 0, y: 0, z: 0, px: 0, py: 0 },
    // One row for each power on the bar. `left` is its wait still to run, `trip` where the last job was.
    arms: { shown: new Uint8Array(FRIEND.arms).fill(1), away: new Uint8Array(FRIEND.arms), left: new Float32Array(FRIEND.arms),
      x: new Float32Array(FRIEND.arms), y: new Float32Array(FRIEND.arms), z: new Float32Array(FRIEND.arms),
      atShip: new Uint8Array(FRIEND.arms).fill(1), work: -1 },
    effort: 0,                                     // something is being asked of it: it pulls into order
    ship: { on: false, x: 0, y: 0, z: 0, gx: 0, gz: 0, r: 8, wpp: 0.3 },
    mark: { on: false, id: null, x: 0, y: 0, z: 0, r: 6, radius: 12, klass: 'hostile', out: false, letter: false, hail: false,
      ready: false, scout: false, fromX: 0, fromZ: 0, left: 1, r0: 1, g0: 0, b0: 0, wpp: 0.5 },
    nest: { on: false, x: 0, y: 0, z: 0, r: 9 }, // the coil it is still inside, before it is found
    glyph: { on: false, x: 0, y: 0, z: 0, clear: false }, // clear: off the hull
    tick: { alpha: 0, x: 0, y: 0, z: 0, color: null },
    strand: { on: false, x: 0, y: 0, z: 0, dx: 0, dz: 0, load: 0 },
    charge: 1,                                     // Telekinesis: 0 just thrown, 1 ready
    // x, z: on the Rope, just clear of everything aboard. dx, dz: from there toward the pilot. px, py: from the eye.
    grip: { on: false, id: null, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, wpp: 0.5, reach: 100,
      load: 0, hot: 0, heavy: 0, px: 0, py: 0 },
    load: { on: false, x: 0, y: 0, z: 0, r: 6 }, // the caught body itself, and for a moment after it is let go
  };
}

export function createLivingPointer(blue = false) {
  const uniforms = { uRes: { value: new THREE.Vector2(1280, 720) }, uDpr: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    name: 'sf-target-reticle', uniforms, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthTest: true, depthWrite: false,
    // Premultiplied "over": light adds, and each mark's dark edge takes light away.
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    toneMapped: false,
  });
  const viewport = new THREE.Vector4();
  const onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    uniforms.uDpr.value = Math.max(0.5, viewport.z / Math.max(1, uniforms.uRes.value.x));
  };
  function createLayer(name, more = 0) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = 0;
    const data = new Float32Array((GRAINS + EXTRA + more) * FLOATS);
    const buffer = new THREE.InstancedInterleavedBuffer(data, FLOATS).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aAt', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
    geometry.setAttribute('aGlass', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
    geometry.setAttribute('aTint', new THREE.InterleavedBufferAttribute(buffer, 4, 8));
    geometry.setAttribute('aRun', new THREE.InterleavedBufferAttribute(buffer, 4, 12));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.presentationRole = 'target-instrument';
    // A selection must answer at once; prepare this live material before flight handoff.
    mesh.userData.spacefaceOpeningImmediateFirstUse = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.onBeforeRender = onBeforeRender;
    return { geometry, mesh, data, buffer, range: { start: 0, count: 0 }, used: 0 };
  }
  const top = createLayer('sf-target-reticle'), under = createLayer('sf-friend-body', VOLLEYS * VOLLEY_GRAINS + HAULS * HAUL_GRAINS + GRIP_GRAINS);
  const { geometry, mesh } = top;
  function commit(layer) {
    layer.geometry.instanceCount = layer.used;
    layer.mesh.visible = layer.used > 0;
    if (!layer.used) return;
    layer.range.count = layer.used * FLOATS;
    layer.buffer.updateRanges[0] = layer.range;
    layer.buffer.needsUpdate = true;
  }

  // ---- each grain -----------------------------------------------------------------------------------
  const role = new Uint8Array(GRAINS);
  const slot = new Int16Array(GRAINS);
  const run = new Float32Array(GRAINS).fill(1);   // 0..1 of the way to its place; below 0 it has yet to leave
  const pace = new Float32Array(GRAINS).fill(1);  // 1 / seconds that takes
  const curl = new Float32Array(GRAINS);          // how wide it swings on the way
  const push = new Float32Array(GRAINS * 2);      // thrown forward before it turns for home
  const from = new Float32Array(GRAINS * 3);
  const fromShip = new Uint8Array(GRAINS);        // `from` is measured off the ship, which is flying
  const here = new Float32Array(GRAINS * 3);      // where it was last drawn
  const recs = new Float32Array(GRAINS * FLOATS);
  const pass = new Uint8Array(GRAINS);            // 0 not drawn, 1 the body's far side, 2 its near side, 3 over everything
  const want = new Int16Array(ROLES);
  const seat = new Int32Array(ROLES);             // a change of this moves everyone in the role to new places
  const seated = new Int32Array(ROLES);
  const owner = Array.from({ length: ROLES }, () => new Int16Array(GRAINS).fill(-1));

  const shoal = new Uint8Array(GRAINS), trail = new Float32Array(GRAINS);
  const scatter = new Float32Array(GRAINS), odd = new Float32Array(GRAINS);
  for (let i = 0; i < GRAINS; i++) {
    shoal[i] = i & 1;
    trail[i] = i < CREW_0 ? hash(i, 1) : (i - CREW_0) * 0.61803 % 1; // the crew never bunch up
    odd[i] = hash(i, 5);
    scatter[i] = hash(i, 7) + hash(i, 17) - 1;
  }

  // ---- the body ---------------------------------------------------------------------------------------
  const limbs = createLimbs();
  const spot = { a: 0, b: 0 }, pose = { reach: 0, gap: 0, spread: 0, order: 0, fold: 0, t: 0 };
  const grown = new Float32Array(FRIEND.arms);    // 0 not there yet, 1 whole
  const trip = new Float32Array(FRIEND.arms);     // 0 at the hand, 1 out
  const sent = new Float32Array(FRIEND.arms);     // it has just left, whatever the bar has heard
  const greet = new Float32Array(FRIEND.arms);    // a glint as it comes back
  let order = 0, heading = NaN, scale = 1, small = 0, tucked = 0, fold = 0, dim = 1, tailPx = 0, tailSeen = 0;
  let velX = 0, velY = 0, lastX = 0, lastY = 0, moved = false;
  let biteT = -1;                                 // seconds since the catch
  let visitT = -1, quiet = 0, visitTurn = 1;
  let pourT = -1, pourX = 0, pourY = 0, pourZ = 0, hush = false;
  let openT = 9;
  let F = null;
  const hues = [BLUE, CYAN];

  // The two shoals leave opposite shoulders. Measure the posed hull in CSS pixels
  // once per opening frame, so a tilted view, held camera or stick at the screen
  // edge still brings them to the actual sight. The root's +X is the bow.
  const launchOrigin = new THREE.Vector3(), launchCentre = new THREE.Vector3(), launchBow = new THREE.Vector3();
  let launchWpp = 0;
  function projectLaunch(frame, root, camera) {
    launchWpp = 0;
    if (!frame.ship.on || !frame.core.on || !root?.position || !root.quaternion || root.visible === false
      || !camera?.matrixWorldInverse || !(camera.projectionMatrix?.elements[5] > 0)) return;
    launchCentre.copy(root.position).applyMatrix4(camera.matrixWorldInverse);
    if (!(launchCentre.z < -frame.ship.r)) return;
    const depth = camera.isOrthographicCamera ? 1 : -launchCentre.z;
    launchWpp = 2 * depth / (camera.projectionMatrix.elements[5] * frame.height);
    launchCentre.applyMatrix4(camera.projectionMatrix);
    launchBow.set(frame.ship.r, 0, 0).applyQuaternion(root.quaternion).add(root.position).project(camera);
    launchBow.sub(launchCentre);
    launchBow.x *= frame.width * 0.5;
    launchBow.y *= frame.height * 0.5;
    launchOrigin.copy(root.position);
  }

  // ---- one grain's place, worked out live -------------------------------------------------------------
  // ---- one grain's place, worked out live -------------------------------------------------------------
  let X = 0, Y = 0, Z = 0, HX = 0, HY = 0, HZ = 0, W = 1, R = 0, G = 0, B = 0, A = 0, HEAT = 0, INK = 5, DEEP = true;
  let DX = 0, DY = 0, DZ = 0, SX = 0, SY = 0, NEAR = 0; // off the eye, px, y up, DZ toward the lens
  const tint = (c, a, heat) => { R = c[0]; G = c[1]; B = c[2]; A = a; HEAT = heat; };
  /** The Rope's own colour, blue to red, for the grains that hold it. */
  const redden = (hot) => { R += (ROPE_RED[0] - R) * hot; G += (ROPE_RED[1] - G) * hot; B += (ROPE_RED[2] - B) * hot; };
  const plane = (cx, cy, cz, a, b, c) => { // a right, b up, c into the picture, from a point
    const { right: r, up: u, into: f } = F;
    X = cx + r.x * a + u.x * b + f.x * c;
    Y = cy + r.y * a + u.y * b + f.y * c;
    Z = cz + r.z * a + u.z * b + f.z * c;
  };

  function leaveHull(i, e, bow) {
    const c = F.core;
    const fan = i >= LAUNCH_EDGE;
    // The two combs leave together, without the hand's random scatter
    // rotating individual teeth when the pilot aims close to home.
    const scatter = fan ? e : 1;
    const dx = (c.nx - launchCentre.x) * F.width * 0.5 + DX * scatter;
    const dy = (c.ny - launchCentre.y) * F.height * 0.5 + DY * scatter;
    const reach = Math.hypot(dx, dy), left = 1 - e;
    const side = shoal[i] ? 1 : -1;
    const radius = F.ship.r / launchWpp;
    // At the centre the sight has no stable heading. Seat the two rails
    // against the bow here, but still let each grain arrive at the hand.
    const home = fan && reach < Math.max(3, radius * .65);
    const axis = home ? Math.hypot(launchBow.x, launchBow.y) : reach;
    const ux = axis > .01 ? (home ? launchBow.x : dx) / axis : 1;
    const uy = axis > .01 ? (home ? launchBow.y : dy) / axis : 0;
    // Project a capsule along the bow. Leave room for the whole bright stroke,
    // then peel forward off the shoulder so neither tail sits on the exhaust.
    const across = launchBow.y * ux - launchBow.x * uy;
    let length = Math.min((1.4 + 3 * odd[i]) / launchWpp, reach * left * 0.12 + 0.4);
    let seat = radius * (0.28 + 0.34 * odd[i]);
    let bevel = 0;
    if (fan) {
      const j = (i - LAUNCH_EDGE) >> 1, u = (j + .5) / LAUNCH_PAIRS;
      seat = radius * (u * 1.95 - .98);
      const crest = 1 - Math.abs(u * 2 - 1);
      bevel = .19 * radius * crest * left;
      const pitch = Math.min(7, radius * .107);
      length += ((j === 3 || j === 7 ? .49 : .93) * pitch - length) * left;
    }
    const edge = radius * 0.57 + Math.abs(across) * 0.53 + length + 2 + bevel;
    const span = Math.max(reach, radius * 1.6);
    const along = seat * left;
    // World XZ runs clockwise on the glass, so the screen-space curl changes sign.
    const out = side * edge * left - bow * span;
    plane(launchOrigin.x, launchOrigin.y, launchOrigin.z,
      (dx * e + ux * along - uy * out) * launchWpp, (dy * e + uy * along + ux * out) * launchWpp, 0);
    // Each bright head follows the turn, with its tail tangent to the arc.
    const forward = (home ? ux * dx + uy * dy : reach) - seat;
    let bend = (home ? ux * dy - uy * dx : 0) - side * edge - Math.PI * Math.cos(e * Math.PI) * curl[i] * span;
    if (fan && e < .24) bend += (side * (seat > 0 ? -.26 : .26) * forward - bend) * (1 - e / .24);
    const half = length * launchWpp / Math.max(0.01, Math.hypot(forward, bend));
    lay((ux * forward - uy * bend) * half, (uy * forward + ux * bend) * half, 0);
  }
  const lay = (a, b, c) => {
    const { right: r, up: u, into: f } = F;
    HX = r.x * a + u.x * b + f.x * c; HY = r.y * a + u.y * b + f.y * c; HZ = r.z * a + u.z * b + f.z * c;
  };

  /** Lay the limbs for this frame: where each joint wants to be, and the springs toward it. */
  function poseBody(dt) {
    const c = F.core, still = F.reduced;
    const sx = (c.nx + 1) * 0.5 * F.width, sy = (c.ny + 1) * 0.5 * F.height;
    const fresh = !moved || dt >= 0.1 || F.snap || still || !c.on;
    if (fresh) { lastX = sx; lastY = sy; velX = velY = 0; moved = c.on; limbs.still(); }
    limbs.drag(sx - lastX, sy - lastY);
    if (dt > 1e-4) {
      const f = 1 - Math.exp(-dt / 0.045);
      velX += ((sx - lastX) / dt - velX) * f; velY += ((sy - lastY) / dt - velY) * f;
    }
    lastX = sx; lastY = sy;

    const ease = still ? 1 : 1 - Math.exp(-dt * 6);
    small += ((F.crowd ? 1 : 0) - small) * ease;
    tucked += ((F.tuck ? 1 : 0) - tucked) * ease;
    const ui = Math.min(1.7, Math.max(0.9, F.height / 720)) * (1 - 0.15 * F.pilotView);
    scale = ui;
    const dist = Math.hypot(F.home.x, F.home.y), near = F.ship.on ? foldNear(dist / ui) : 0;
    fold = Math.max(near, small, 0.8 * tucked);
    dim = 1 - 0.38 * small;
    const asked = Math.max(F.effort, striking() || hauling() ? 1 : 0, biteT >= 0 && biteT < SWOOP.total ? 1 : 0, F.grip.on ? 0.2 + 0.5 * F.grip.load : 0);
    const gone = lift.aiming ? (lift.boxes ? 1 : 0.6) : lift.since >= 0 && lift.since < 0.3 ? 1 : 0;
    lent = still || F.snap ? gone : gone > lent ? Math.min(gone, lent + dt / 0.11) : Math.max(gone, lent - dt / 0.4);
    for (let j = 0; j < FRIEND.arms; j++) if (sent[j] > 0) { sent[j] = Math.max(0, sent[j] - dt); }
    order = still ? asked : asked > order ? Math.min(asked, order + dt / FRIEND.snapS) : Math.max(asked, order - dt / FRIEND.loosenS);

    // It turns to keep its tail toward the ship. Right over the hull there is no such way, so it keeps the last.
    if (dist > 8 * ui || !Number.isFinite(heading)) {
      const toward = Math.atan2(F.home.y, F.home.x);
      if (fresh || !Number.isFinite(heading)) heading = toward;
      else heading += Math.atan2(Math.sin(toward - heading), Math.cos(toward - heading)) * (1 - Math.exp(-dt / 0.07));
    }

    for (let j = 0; j < FRIEND.arms; j++) {
      const shown = F.arms.shown[j] === 1;
      grown[j] = still || F.snap ? +shown : shown ? Math.min(1, grown[j] + dt / 0.5) : Math.max(0, grown[j] - dt / 0.25);
      const was = trip[j];
      const away = F.arms.away[j] === 1 || sent[j] > 0, left = sent[j] > 0 && !(F.arms.left[j] > 0) ? sent[j] + 1 : F.arms.left[j];
      trip[j] = still || F.snap ? (away || left > 0 ? 1 : 0) : stepTrip(was, { away: away || left > 0, left }, j === SHOVE_ARM && away && left > 0.6 ? dt * 2 : dt);
      greet[j] = was > 0 && trip[j] === 0 ? 1 : Math.max(0, greet[j] - dt / 0.35);
    }

    pose.gap = FRIEND.gap * ui;
    pose.reach = ui * (FRIEND.reach * (1 - fold) + FRIEND.brushPx * 0.72 * fold);
    if (near > 0) pose.reach = Math.max(20 * ui, Math.min(pose.reach, dist - F.home.hull - pose.gap - 6 * ui));
    pose.spread = FRIEND.fanRad * (1 - 0.8 * fold);
    pose.order = order; pose.fold = fold; pose.t = still ? 0 : F.t;
    const ch = Math.cos(heading), sh = Math.sin(heading);
    for (let j = 0; j < FRIEND.arms; j++) {
      for (let k = 0; k < JOINTS; k++) {
        const u = k / (JOINTS - 1);
        armPoint(spot, j, FRIEND.arms, u, pose);
        const x = spot.a * ch - spot.b * sh, y = spot.a * sh + spot.b * ch;
        if (k === 0) limbs.rigid(j, k, x, y);
        else limbs.follow(j, k, x, y, lagAt(u), 8 + pose.reach * 0.85 * u, dt);
      }
    }

    // The finger. Its tip is on the thing in this very frame and the rest of it catches up.
    const r = F.reach, out = r.on && !F.grip.on && !F.asleep;
    const tipD = out ? Math.hypot(r.px, r.py) : 0, cap = FRIEND.fingerPx * ui;
    const fx = tipD > 1 ? r.px / tipD : ch, fy = tipD > 1 ? r.py / tipD : sh;
    // Past what it can reach it only points, and the further the thing the smaller the gesture.
    fingerLong = tipD <= cap ? tipD : cap - (cap - 64 * ui) * smooth((tipD - cap) / (0.6 * cap));
    for (let k = 0; k < JOINTS; k++) {
      const u = k / (JOINTS - 1);
      let x, y;
      if (out) {
        const along = Math.min(12 * ui, fingerLong) * (1 - u) + fingerLong * u;
        const bow = (0.13 * fingerLong + (still ? 0 : 2.5 * Math.sin(F.t * 1.7 - u * 3))) * Math.sin(u * Math.PI);
        x = fx * along - fy * bow; y = fy * along + fx * bow;
      } else {
        // Folded back beside the fan, curled like a fern.
        const a = heading - (0.95 + 0.2 * u) * (1 - 0.6 * fold) + (still ? 0 : 0.1 * Math.sin(F.t * 1.3)), d = (14 + 20 * u) * ui;
        x = Math.cos(a) * d; y = Math.sin(a) * d;
      }
      if (k === 0 || (out && k === JOINTS - 1)) limbs.rigid(FINGER, k, x, y);
      else limbs.follow(FINGER, k, x, y, FRIEND.fingerLagS * (out ? 1 - u * 0.5 : 0.4 + 0.6 * u), 400, dt);
    }

    // The tail, toward the ship. While the Rope is out it turns to the nearest part of that instead.
    let tx = ch, ty = sh, far = dist;
    if (F.grip.on) {
      const gx = F.grip.px - F.home.x, gy = F.grip.py - F.home.y, l2 = gx * gx + gy * gy;
      const k = l2 > 1 ? clamp01(-(F.home.x * gx + F.home.y * gy) / l2) : 0;
      const nx = F.home.x + gx * k, ny = F.home.y + gy * k, d = Math.hypot(nx, ny);
      if (d > 6 * ui) { tx = nx / d; ty = ny / d; far = d; }
    }
    tailPx = Math.min(FRIEND.tailPx * ui, far * 0.36);
    tailSeen = F.ship.on ? smooth((far - 46 * ui) / (50 * ui)) : 0;
    for (let k = 0; k < JOINTS; k++) {
      const u = k / (JOINTS - 1), d = pose.gap * 0.95 + tailPx * u;
      const wave = still ? 3 * u * u : (3 * u + 4.5 * Math.sin(F.t * 1.5 - u * 3.2) * u) * (1 - 0.8 * order);
      const x = tx * d - ty * wave * ui, y = ty * d + tx * wave * ui;
      if (k === 0) limbs.rigid(TAIL, k, x, y);
      else limbs.follow(TAIL, k, x, y, lagAt(u) * 0.7, 6 + 30 * u, dt);
    }
    limbs.settled();
  }
  const lagAt = (u) => (0.014 + (FRIEND.lagS - 0.014) * u) * (1 - 0.55 * order);
  let fingerLong = 0, faint = 1;

  const on = { x: 0, y: 0, tx: 1, ty: 0 };
  const glide = (a, b, k) => { R = a[0] + (b[0] - a[0]) * k; G = a[1] + (b[1] - a[1]) * k; B = a[2] + (b[2] - a[2]) * k; };
  const toward = (c, k) => { R += (c[0] - R) * k; G += (c[1] - G) * k; B += (c[2] - B) * k; };
  /** Sit a grain on a limb: `cross` px to the left of it, lying along it with half length `half`. */
  function sit(limb, u, cross, half) {
    onLimb(on, limbs, limb, u);
    DX = on.x - on.ty * cross; DY = on.y + on.tx * cross;
    // A fast sweep smears every limb along the hand's own motion, the tips most.
    const mx = velX * 0.005 * u, my = velY * 0.005 * u;
    SX = on.tx * half - mx; SY = on.ty * half - my;
    faint = half / (half + 0.35 * Math.hypot(mx, my)); // the same light, spread further
  }

  /** A speck of an arm. Two strands turn about each other, and step outward a tooth at a time. */
  function placeArm(i) {
    const j = (i / ARM_GRAINS) | 0, k = i % ARM_GRAINS, t = F.reduced ? 0 : F.t;
    const step = (k + 0.5 + (F.reduced ? 0 : tick(t * 1.15 + j * 0.21))) / ARM_GRAINS, u = step - Math.floor(step);
    const spin = u * TAU * 1.2 + j * 1.9 + t * (0.9 + 0.15 * j) + (k & 1) * Math.PI;
    const z = Math.cos(spin), belly = Math.sin(Math.PI * Math.min(1, 0.12 + 0.9 * u));
    // One in six has come loose and is finding its way back.
    const stray = odd[i] > 0.83 ? Math.sin(t * (0.8 + odd[i]) + i) * 7 * u * (1 - order) * (1 - 0.7 * fold) : 0;
    // A new one grows out of the eye.
    sit(j, u * smooth(grown[j]), (Math.sin(spin) * (1.1 + 4.6 * belly * (1 - 0.35 * order) * (1 - 0.45 * fold)) + stray) * scale, (1 + 1.5 * belly) * scale * (0.8 + 0.4 * odd[i]));
    DZ = z * 5 * belly * scale;
    NEAR = z > 0 ? 1 : -1; INK = z > 0 ? 4 : 2;
    const glint = Math.max(0, Math.cos(TAU * (u * 0.9 - t * 0.55 - j * 0.2))) ** 6 * (F.calm || F.reduced ? 0.4 : 1);
    W = (0.95 + 0.62 * belly + 0.3 * z + 0.35 * glint) * Math.max(0.9, scale);
    glide(BLUE, CYAN, 0.5 + 0.5 * Math.sin(u * 3.4 - t * 0.7 + j * 1.3));
    if (z < 0) toward(DEEP_BLUE, -z * 0.5);
    if (F.arms.work === j) toward(VIOLET, 0.75);
    A = smooth(u * 9) * smooth((1 - u) * 4.5) * (0.74 + 0.26 * z) * dim * smooth(grown[j] * 1.4) * faint;
    HEAT = Math.min(0.97, 0.18 + 0.62 * glint + 0.55 * greet[j]);
  }

  /** A speck of the finger: a thin double thread, and three small claws that rest on the thing itself. */
  function placeFinger(k) {
    const t = F.reduced ? 0 : F.t, out = F.reach.on && !F.grip.on;
    const pad = k - (FINGER_GRAINS - 4);
    if (out && pad >= 0) {
      const r = F.reach, tap = F.reduced ? 0 : Math.max(0, Math.sin(t * 3.1)) ** 8;
      DX = r.px; DY = r.py; DZ = 0; NEAR = 1; INK = 7;
      const len = Math.hypot(DX, DY), ux = len > 1 ? DX / len : on.tx, uy = len > 1 ? DY / len : on.ty;
      if (pad === 0) { SX = SY = 0; W = (2 + 0.5 * tap) * scale; tint(WHITE, 1, 0.95); return; }
      // Each claw hooks back from the touch, like the three of a grab.
      const a = (pad - 2) * (0.95 - 0.2 * tap), c = Math.cos(a), s = Math.sin(a), d = (pad === 2 ? 0 : 7.5) * scale;
      if (pad === 2) { SX = ux * 3.2 * scale; SY = uy * 3.2 * scale; DX -= ux * 8 * scale; DY -= uy * 8 * scale; }
      else {
        const bx = -(ux * c - uy * s), by = -(uy * c + ux * s);
        DX += bx * d; DY += by * d;
        SX = (-bx * 0.8 + ux * 0.5) * 3.4 * scale; SY = (-by * 0.8 + uy * 0.5) * 3.4 * scale;
      }
      W = 1.25 * scale; tint(CYAN, 1, 0.5);
      return;
    }
    const n = out ? FINGER_GRAINS - 4 : FINGER_GRAINS;
    const step = (k + 0.5 + (F.reduced ? 0 : tick(t * 2.2))) / n, u = step - Math.floor(step);
    const spin = u * TAU * (out ? 1.6 : 0.8) + t * 1.6 + (k & 1) * Math.PI, z = Math.cos(spin);
    sit(FINGER, out ? 0.04 + 0.9 * u : u, Math.sin(spin) * (out ? 2.3 * Math.sin(u * Math.PI) + 0.5 : 1.5) * scale,
      out ? Math.min(3.4, 0.9 + fingerLong * 0.02) * scale : 1.3 * scale);
    DZ = z * 2 * scale; NEAR = z > 0 ? 1 : -1; INK = 4;
    W = (1.05 + 0.3 * z + (out ? 0.35 * u : 0)) * Math.max(0.9, scale);
    glide(BLUE, CYAN, out ? 0.35 + 0.65 * u : 0.5);
    HEAT = 0.25 + (out ? 0.4 * u : 0);
    // With the thing right under the eye there is no finger to speak of, only the touch.
    A = smooth(u * 8) * (out ? smooth((fingerLong / scale - 14) / 12) : smooth((1 - u) * 5) * 0.8 * dim);
  }

  /** The hand's end of the tail. It thins out toward your ship, so the eye goes on along it. */
  function placeTail(k) {
    const t = F.reduced ? 0 : F.t, half = TAIL_GRAINS / 2, u = ((k + 0.5) / half) ** 1.2;
    const spin = u * TAU * 0.9 - t * 1.4 + (k & 1) * Math.PI, z = Math.cos(spin);
    sit(TAIL, u, Math.sin(spin) * 2.6 * (1 - 0.55 * u) * scale, (1.5 + 1.6 * u) * scale);
    DZ = z * 2.5; NEAR = z > 0 ? 1 : -1; INK = 4;
    W = (1.75 - 0.95 * u) * Math.max(0.9, scale);
    glide(DEEP_BLUE, CYAN, 0.35 + 0.4 * u);
    A = (1 - u * u * 0.85) * tailSeen * (0.8 + 0.2 * z) * (1 - 0.2 * small); HEAT = 0.35 * (1 - u);
  }

  /** The crew: out along one arm, over to the next, and back in, round and round. */
  function placeCrew(i) {
    const m = i - CREW_0, t = F.reduced ? 0 : F.t;
    const cycle = trail[i] + t * (0.10 + 0.13 * odd[i]), v = cycle - Math.floor(cycle);
    const a = m % FRIEND.arms, b = (a + 1) % FRIEND.arms;
    const wide = scatter[i] * (1 - 0.55 * fold) * (1 - 0.45 * order);
    let u, k = 0;
    if (v < 0.42) u = v / 0.42; else if (v < 0.58) { u = 1; k = (v - 0.42) / 0.16; } else { u = 1 - (v - 0.58) / 0.42; k = 1; }
    u = 0.14 + 0.86 * u;
    sit(k < 1 ? a : b, u, wide * (4 + 9 * u) * scale, 1.5 * scale);
    if (k > 0 && k < 1) {
      // Across the open tips, but never round the front, where the pilot is looking.
      const fx = DX, fy = DY, sx = SX, sy = SY;
      sit(b, u, wide * (4 + 9 * u) * scale, 1.5 * scale);
      const e = smooth(k), gap = Math.hypot(DX - fx, DY - fy), swell = 1 + Math.sin(k * Math.PI) * Math.min(0.1, gap * 0.002);
      DX = (fx + (DX - fx) * e) * swell; DY = (fy + (DY - fy) * e) * swell;
      SX = sx + (SX - sx) * e; SY = sy + (SY - sy) * e;
      A = Math.min(1, 46 * scale / (gap + 1));
    } else A = 1;
    const z = Math.sin(cycle * TAU * 2 + i);
    DZ = z * 7 * scale;
    NEAR = z > 0.3 ? 1 : -1; INK = z > 0.3 ? 2 : 0;
    const keen = odd[i] > 0.86;
    W = -(0.55 + 0.4 * odd[i] + 0.22 * z + (keen ? 0.35 : 0)) * Math.max(0.9, scale);
    const inward = k === 1 ? -1 : 1; SX *= inward; SY *= inward;
    const fine = A, alone = 1 - smooth(grown[k < 0.5 ? a : b]); // no arm here yet: they are all there is to see
    W *= 1 + 0.25 * alone;
    glide(DEEP_BLUE, CYAN, 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(u * 2.4 + t * 0.5 + odd[i] * 3)));
    A = fine * faint * (keen ? 0.85 : 0.2 + 0.34 * odd[i] + 0.2 * alone) * smooth((u - 0.14) * 7) * dim * (1 - 0.35 * small);
    HEAT = keen ? 0.7 : 0.2;
    if (F.sparse && (i & 2)) A = 0; // a phone draws half of them
  }

  const placed = { a: 0, b: 0, c: 0, grip: 0, away: 0 };
  /** Where a grain with no job is, off the eye in px and in the room, before anything flies. */
  function bodyInWorld(i) {
    DZ = 0;
    if (i >= TAIL_0 + TAIL_GRAINS / 2 && i < CREW_0) { placeWinchEnd(i - TAIL_0 - TAIL_GRAINS / 2); return; }
    if (i < FINGER_0) placeArm(i); else if (i < TAIL_0) placeFinger(i - FINGER_0); else if (i < CREW_0) placeTail(i - TAIL_0); else placeCrew(i);
    if ((i < FINGER_0 || i >= CREW_0) && (lent > 0 || F.charge < 1)) absent(i);
    const { right: r, up: u, into: f, body: b } = F, px = b.wpp;
    DEEP = true;
    X = b.x + (r.x * DX + u.x * DY - f.x * DZ) * px; Y = b.y + (r.y * DX + u.y * DY - f.y * DZ) * px; Z = b.z + (r.z * DX + u.z * DY - f.z * DZ) * px;
    HX = (r.x * SX + u.x * SY) * px; HY = (r.y * SX + u.y * SY) * px; HZ = (r.z * SX + u.z * SY) * px;
    if (i >= FINGER_0 + FINGER_GRAINS - 4 && i < TAIL_0 && F.reach.on && !F.grip.on) {
      // The touch is on the thing itself, however deep in the room that is. Only the claws stand off it.
      const e = F.reach, ox = DX - e.px, oy = DY - e.py;
      X = e.x + (r.x * ox + u.x * oy) * px; Y = e.y + (r.y * ox + u.y * oy) * px; Z = e.z + (r.z * ox + u.z * oy) * px;
    }
  }

  /** The other end of the tail, coming out of the winch toward the hand. */
  function placeWinchEnd(k) {
    const w = F.winch, b = F.body, t = F.reduced ? 0 : F.t, half = TAIL_GRAINS / 2, u = ((k + 0.5) / half) ** 1.2;
    DX = F.home.x; DY = F.home.y; SX = SY = 0; DEEP = true; NEAR = 1; INK = 4;
    const dx = b.x - w.x, dy = b.y - w.y, dz = b.z - w.z, d = Math.hypot(dx, dy, dz) || 1;
    const { right: r, up: v } = F, ax = (r.x * dx + r.y * dy + r.z * dz) / d, ay = (v.x * dx + v.y * dy + v.z * dz) / d;
    const long = Math.min(F.ship.r * 1.15, d * 0.3), px = b.wpp;
    const spin = u * TAU * 0.9 + t * 1.4 + (k & 1) * Math.PI;
    const cross = (Math.sin(spin) * 2.4 * (1 - 0.5 * u) + (still3(u, t))) * px;
    X = w.x + dx / d * long * u + (-ay * r.x + ax * v.x) * cross;
    Y = w.y + dy / d * long * u + (-ay * r.y + ax * v.y) * cross;
    Z = w.z + dz / d * long * u + (-ay * r.z + ax * v.z) * cross;
    const h = (1.4 + 1.5 * u) * px / d;
    HX = dx * h; HY = dy * h; HZ = dz * h;
    W = (1.7 - 0.9 * u) * Math.max(0.9, scale);
    glide(DEEP_BLUE, CYAN, 0.35 + 0.4 * u);
    // The Rope itself comes out of the winch. There is no second tail beside it.
    A = F.winch.on && !F.grip.on && openT > P.openS ? (1 - u * u * 0.85) * tailSeen * 0.95 : 0; HEAT = 0.3 * (1 - u);
  }
  const still3 = (u, t) => 3.5 * u * Math.sin(t * 1.5 - u * 3);

  /** An arm on its way out to a job or back from it, tip first. It pours down the tail and into the ship. */
  function sendArm(i) {
    const j = (i / ARM_GRAINS) | 0, go = trip[j];
    if (go <= 0) return;
    const lane = (i % ARM_GRAINS) / ARM_GRAINS, q = clamp01(go * 1.45 - 0.45 * lane), e = q * q * (3 - 2 * q);
    const a = F.arms, home = a.atShip[j] && F.winch.on;
    let tx = home ? F.winch.x : a.x[j], ty = home ? F.winch.y : a.y[j], tz = home ? F.winch.z : a.z[j];
    // Pull's arm swam home into the hand when it let go. It rests there and grows out again as the power comes back.
    if (j === PULL_ARM && !hauling()) { tx = F.body.x; ty = F.body.y; tz = F.body.z; }
    const dx = tx - X, dy = ty - Y, dz = tz - Z, px = F.body.wpp, l = Math.hypot(dx, dy, dz) || 1;
    const { right: r, up: u } = F, ax = (r.x * dx + r.y * dy + r.z * dz) / l, ay = (u.x * dx + u.y * dy + u.z * dz) / l;
    const sway = Math.sin(e * Math.PI) * l * 0.1 * (j & 1 ? -1 : 1) + Math.sin(e * 9 + lane * 6) * 3 * px * Math.sin(e * Math.PI);
    X += dx * e + (-ay * r.x + ax * u.x) * sway; Y += dy * e + (-ay * r.y + ax * u.y) * sway; Z += dz * e + (-ay * r.z + ax * u.z) * sway;
    const swift = Math.sin(q * Math.PI), h = swift * 7 * px / l * (1 - e * 0.4);
    HX = HX * (1 - swift) + dx * h; HY = HY * (1 - swift) + dy * h; HZ = HZ * (1 - swift) + dz * h;
    toward(VIOLET, 0.6 * Math.min(1, q * 4)); HEAT = Math.max(HEAT, 0.5 * swift);
    A *= 1 - smooth((q - 0.72) / 0.28);
    if (j === SHOVE_ARM && home && q > 0.72) rest(i % ARM_GRAINS, smooth((q - 0.72) / 0.28));
  }

  /** Between the blow and the swim home that arm hangs at the winch, wound round the end of the tail, and cools from violet. */
  function rest(k, there) {
    const v = volleys[latest], u = (k + 0.5) / ARM_GRAINS, t = F.reduced ? 0 : F.t, px = F.ship.wpp * scale, w = F.winch, b = F.body;
    const back = v.on ? smooth((v.age - 0.7) / 0.35) : 1;
    const dx = b.x - w.x, dy = b.y - w.y, dz = b.z - w.z, d = Math.hypot(dx, dy, dz) || 1, { right: r, up: q } = F;
    const ax = (r.x * dx + r.y * dy + r.z * dz) / d, ay = (q.x * dx + q.y * dy + q.z * dz) / d;
    const long = Math.min(F.ship.r * 1.5, d * 0.4), cross = (Math.sin(u * 7 - t * 3 + (k & 1) * Math.PI) * 4.5 * Math.sin(Math.PI * Math.min(1, 0.15 + u)) + 9 * u * u * Math.sin(t * 1.5 - u * 3)) * px;
    X = w.x + dx / d * long * u + (-ay * r.x + ax * q.x) * cross; Y = w.y + 2 + dy / d * long * u + (-ay * r.y + ax * q.y) * cross; Z = w.z + dz / d * long * u + (-ay * r.z + ax * q.z) * cross;
    const h = (1.6 + 1.4 * u) * px / d;
    HX = dx * h; HY = dy * h; HZ = dz * h;
    W = (2 - 1.1 * u) * Math.max(0.9, scale); INK = 4; NEAR = 1;
    glide(BLUE, CYAN, 1 - u); toward(VIOLET, 0.7 * Math.min(1, F.arms.left[SHOVE_ARM] / 4));
    A = there * back * (1 - 0.7 * u) * 0.85 * dim; HEAT = 0.25;
  }

  // ---- Shove -------------------------------------------------------------------------------------------------
  const volleys = Array.from({ length: VOLLEYS }, createVolley);
  let latest = 0;
  const speck = { x: 0, y: 0, z: 0, hx: 0, hy: 0, hz: 0, w: 1, a: 0, heat: 0, violet: 0, cyan: 0, white: 0 };
  const throwing = { ship: null, winch: null, wpp: 0.3, scale: 1, still: false };
  const striking = () => { for (const v of volleys) if (v.on && !v.free && v.age < SHOVE.orderS) return true; return false; };
  /** The strokes go out with the body, in the room: hulls hide them, and shots and warnings cross over them. */
  function strike() {
    const e = throwing, { lens, into } = F;
    e.ship = F.ship; e.winch = F.winch; e.wpp = F.ship.wpp; e.scale = Math.max(0.9, scale); e.still = F.reduced;
    for (const v of volleys) {
      if (!v.on || !F.ship.on) continue;
      if (!F.reduced && !v.free && v.age < SHOVE.tailS && F.core.on && !F.asleep) for (let k = 0; k < SHOVE.tail; k++) lash(v.tail(speck, k, F.body, e), lens, into);
      for (let i = 0; i < v.n; i++) {
        if (!v.stroke(i, e)) continue;
        for (let k = F.sparse ? i & 1 : 0; k < SHOVE.grains; k += F.sparse && k > 1 ? 2 : 1) lash(v.speck(speck, k), lens, into);
      }
    }
  }
  // ---- Pull --------------------------------------------------------------------------------------------------
  const hauls = Array.from({ length: HAULS }, () => createHaul(blue));
  const hauling = () => { for (const v of hauls) if (v.on && !v.free && v.letGo < 0) return true; return false; };
  const holding = { hand: null, arm: true, ship: null, wpp: 0.3, scale: 1, still: false };
  // ---- Telekinesis -------------------------------------------------------------------------------------------
  const lift = createGrip();
  let lent = 0; // how much of it is out of the eye
  const rank = Float32Array.from({ length: GRAINS }, (_, i) => hash(i, 23)); // who of the crew is back first
  /** A speck of the body, as much of it as is home. */
  function absent(i) {
    let here = 1 - lent, out = 1;
    if (i >= CREW_0) {
      const back = smooth((F.charge * 1.14 - rank[i]) / 0.14);
      out = 1 + 2.8 * (1 - back); // it drifts in from all round, head first
      if (back < 1) {
        const l = Math.hypot(DX, DY) || 1, long = 3.2 * scale;
        A = Math.max(A, 0.75 * (1 - back)) * smooth(back * 6); HEAT = Math.max(HEAT, 0.7 * (1 - back)); W = Math.min(W, -1.3 * scale);
        SX = -DX / l * long; SY = -DY / l * long;
      }
    }
    A *= here; out *= 1 - 0.85 * lent;
    DX *= out; DY *= out; DZ *= out;
  }
  function liftUp(dt) {
    if (!lift.on) return;
    hold();
    lift.draw(holding, dt, speck, lash, F.lens, F.into, F.sparse);
  }
  function haulIn() {
    hold();
    for (const v of hauls) if (v.on) v.draw(holding, speck, lash, F.lens, F.into, F.sparse);
  }
  function hold() {
    const e = holding;
    e.hand = F.body; e.arm = F.core.on && !F.asleep; e.ship = F.ship; e.scale = Math.max(0.9, scale); e.still = F.reduced; e.wpp = F.ship.on ? F.ship.wpp : F.body.wpp;
  }
  function lash(o, lens, into) {
    let a = o.a * F.fade;
    if (a <= 0.004) return;
    // One that comes at the lens thins out before it is in the pilot's eye.
    a *= smooth(((o.x - lens.x) * into.x + (o.y - lens.y) * into.y + (o.z - lens.z) * into.z - 24) / 46);
    if (a <= 0.004) return;
    glide(BLUE, CYAN, o.cyan); toward(VIOLET, o.violet);
    let heat = o.heat;
    if (o.white) { if (F.calm) { heat = 0.2; a *= 0.6; } else toward(WHITE, 0.85); }
    const { data } = under;
    let d = under.used++ * FLOATS;
    data[d++] = o.x; data[d++] = o.y; data[d++] = o.z; data[d++] = SHAPE_GRAIN;
    data[d++] = 0; data[d++] = 0; data[d++] = IN_WORLD; data[d++] = 4 + Math.min(0.98, F.calm ? heat * 0.6 : heat);
    data[d++] = R; data[d++] = G; data[d++] = B; data[d++] = a;
    data[d++] = o.hx; data[d++] = o.hy; data[d++] = o.hz; data[d] = o.w;
  }

  /** The bite: everyone with no job goes after the claw, round the catch, and home. Only the eye and the tail stay. */
  function swoop(i, dt) {
    if (biteT < 0 || i >= TAIL_0 && i < CREW_0) return;
    const l = F.load, b = F.body, px = b.wpp, { right: r, up: u, into: f } = F;
    const wx = l.x - b.x, wy = l.y - b.y, wz = l.z - b.z;
    let ca = r.x * wx + r.y * wy + r.z * wz, sa = u.x * wx + u.y * wy + u.z * wz;
    const dist = Math.hypot(ca, sa);
    if (dist > px * 2) { ca /= dist; sa /= dist; } else { ca = Math.cos(heading); sa = Math.sin(heading); }
    const ox = X - l.x, oy = Y - l.y, oz = Z - l.z;
    const ex = r.x * ox + r.y * oy + r.z * oz, ey = u.x * ox + u.y * oy + u.z * oz, ez = f.x * ox + f.y * oy + f.z * oz;
    const arm = i < FINGER_0, lane = arm ? 0.55 * (1 - (i % ARM_GRAINS) / ARM_GRAINS) + 0.09 * ((i / ARM_GRAINS) | 0) : odd[i];
    biting.dist = dist; biting.radius = l.r * (arm ? 1 : 0.94 + 0.3 * trail[i]); biting.px = px;
    swoopPoint(placed, biteT, biting, ex * ca + ey * sa, -ex * sa + ey * ca, lane, arm ? (((i / ARM_GRAINS) | 0) & 1 ? -1 : 1) : shoal[i] ? 1 : -1);
    if (placed.away <= 0) return;
    const sx = placed.a * ca - placed.b * sa, sy = placed.a * sa + placed.b * ca, sz = -placed.c * placed.away + ez * (1 - placed.away);
    X = l.x + r.x * sx + u.x * sy + f.x * sz; Y = l.y + r.y * sx + u.y * sy + f.y * sz; Z = l.z + r.z * sx + u.z * sy + f.z * sz;
    const o = i * 3, mx = X - here[o], my = Y - here[o + 1], mz = Z - here[o + 2], m = Math.hypot(mx, my, mz);
    const h = dt > 0 ? Math.min(0.0075 / dt, (arm ? 10 : 7) * px / (m || 1)) * placed.away : 0, keep = 1 - placed.away;
    HX = HX * keep + mx * h; HY = HY * keep + my * h; HZ = HZ * keep + mz * h;
    toward(VIOLET, 0.55 * placed.grip); HEAT = Math.max(HEAT, 0.25 + 0.45 * placed.grip);
    A = Math.max(A, (arm ? 0.95 : 0.35 + 0.4 * odd[i]) * placed.away); W *= 1 + 0.25 * placed.away;
    INK = Math.max(INK, 3);
  }
  const biting = { dist: 0, radius: 6, px: 0.5 };

  const LEAN = 0.57;
  // The leash, pick radius and body never change. At close range the
  // corona closes around this hull, clearing the neighbouring ships.
  // Keep the original span for distant contacts and capped boss marks.
  let markSpan = 0, markDrop = 0;
  function fitMark(m) {
    const close = !m.scout && m.klass === 'hostile'
      ? smooth((m.radius / m.wpp - 38) / 58) : 0;
    const trim = Math.min(m.radius * 0.19, Math.max(0, m.radius - 1.62 * m.r)) * close;
    markSpan = (m.radius - trim) * (m.ready ? 0.88 : 1);
    markDrop = m.r * (0.30 - 0.075 * close);
  }
  function stroke(m, x, y, dx, dy, w) { // one bar of a letter under the mark, px
    const px = m.wpp, low = -(pilotSight() ? sightExtent(m) * 0.63 * px : m.radius * LEAN + m.r * 0.3) - 11 * px;
    plane(m.x, m.y, m.z, x * px, low + y * px, pilotSight() ? 0 : -m.r * 1.2);
    lay(dx * px, dy * px, 0); W = w; DEEP = false;
    tint(WHITE, 1, 0.9); INK = 9;
  }

  // In the pilot's optic the computer retains the lock. The big plane under
  // a hull would streak across the camera on a point-blank pass.
  const pilotSight = () => F.asleep || F.pilotView >= 0.5;
  const markBody = (m) => pilotSight() ? 12 : m.scout ? 14 : m.klass === 'hostile' ? 72 : m.klass === 'friendly' ? 40 : 44;
  const markCount = (m) => markBody(m) + (m.hail ? 11 : 0) + (m.letter ? 3 : 0);
  const sightExtent = (m) => Math.max(18, Math.min(78, m.r * 1.16 / m.wpp + 7)) * (m.ready ? 0.88 : 1);
  function pilotCorner(m, side, n) {
    const px = m.wpp, reach = sightExtent(m);
    const top = n < 3 ? 1 : -1, k = n % 3;
    const cut = m.klass === 'hostile' ? 4 : m.klass === 'friendly' ? 2.4 : 0;
    const length = Math.min(13, reach * 0.48), height = reach * 0.63;
    const x0 = reach - (k === 0 ? length : k === 1 ? cut : 0);
    const x1 = reach - (k === 0 ? cut : 0);
    const y0 = height - (k === 2 ? cut : 0);
    const y1 = height - (k === 2 ? length : k === 1 ? cut : 0);
    plane(m.x, m.y, m.z, side * (x0 + x1) * px * 0.5, top * (y0 + y1) * px * 0.5, 0);
    lay(side * (x1 - x0) * px * 0.5, top * (y1 - y0) * px * 0.5, 0);
    DEEP = false; W = k === 1 ? 1.24 : 0.94; HEAT = k === 1 ? 0.54 : 0.22;
    A = m.scout ? 0.46 : m.out ? (k === 1 ? 0 : 0.53) : 0.96;
  }
  // Each facet is one of the same grains, pulled into a stroke in the tilted
  // plane beneath the hull. Keep the far lip above the Foundry deck.
  function facet(m, side, r, ax, ay, bx, by, width, alpha, heat) {
    const deep = Math.min(16, m.r * 0.86);
    const y = (ay + by) * 0.5, dy = (by - ay) * 0.5;
    plane(m.x, m.y, m.z, side * r * (ax + bx) * 0.5, r * LEAN * y - markDrop, deep * y);
    lay(side * r * (bx - ax) * 0.5, r * LEAN * dy, deep * dy);
    W = width; A = alpha; HEAT = heat;
  }
  function placeMark(j) {
    const m = F.mark;
    DEEP = true; INK = 5;
    const hostile = m.klass === 'hostile', friendly = m.klass === 'friendly';
    const plain = markBody(m);
    if (j < plain) {
      const side = j & 1 ? 1 : -1, n = j >> 1;
      const r = markSpan;
      const detail = smooth((r / m.wpp - 16) / 24) * (F.asleep ? 0 : (1 - F.pilotView));
      if (pilotSight()) {
        pilotCorner(m, side, n);
      } else if (m.scout) {
        // First contact gives a hint, never the full silhouette of a lock.
        const k = n + 1;
        facet(m, side, r, arcX[k], arcY[k], arcX[k + 1], arcY[k + 1], 1.1, 0.9, 0.25);
      } else if (hostile) {
        if (n < 30) {
          // The outside cuts are the acquisition shape. A smaller inverted
          // crown interlocks with them as the hull fills more screen pixels.
          const petal = Math.floor(n / 6), band = (n >> 1) % 3;
          const centre = petal * 2 + 1, rim = petal * 2 + (n & 1) * 2;
          const a = band === 2 ? 0.665 : 0.89;
          const b = band === 2 ? 0.846 : band === 1 ? 0.716 : 1 + (petal % 2 ? 0.018 : 0.122) * detail;
          const opacity = band === 0 ? 1 : band === 1 ? 0.54 * detail : 0.41 * detail;
          if (band) INK = 2;
          facet(m, side, r, arcX[rim] * a, arcY[rim] * a, arcX[centre] * b, arcY[centre] * b,
            band ? 0.55 : 0.87, opacity, band ? 0.16 : 0.40);
        } else {
          const k = (n - 30) * 2;
          const x = arcX[k] * 0.89, y = arcY[k] * 0.89;
          const flare = F.reduced || F.calm ? 0.5 : 0.5 + 0.5 * Math.cos(4 * F.t - k * 0.55);
          facet(m, side, r, x, y, x, y, 1.18 + 0.54 * flare * detail, 1, 0.45 + 0.42 * flare);
        }
      } else if (friendly) {
        // Open blue crescents. The five fine pins point away from the hull.
        const k = n % 10;
        if (n < 10) facet(m, side, r, arcX[k], arcY[k], arcX[k + 1], arcY[k + 1], 1, 0.94, 0.25);
        else {
          const i = (k >> 1) * 2 + 1;
          const outer = k & 1;
          const x = arcX[i], y = arcY[i];
          facet(m, side, r, x, y, x * (outer ? 1.14 : 1), y * (outer ? 1.14 : 1),
            outer ? 0.8 : 1.6, outer ? 0.8 * detail : 0.98, outer ? 0.22 : 0.7);
        }
        if (m.out) A *= k & 1 ? 0.16 : 0.64;
      } else {
        // Four square clasps around the load. Each corner folds back on
        // itself like the split tip of the needle. A grey dash means too far.
        const end = n < 11 ? 1 : -1, k = n % 11;
        const opacity = m.out ? (k & 1 ? 0.10 : 0.53) : 0.94;
        if (k < 4) {
          const y = end * (0.28 + k * 0.13);
          facet(m, side, r, 0.95, y, 0.95, y + end * 0.13, 1, opacity, 0.18);
        } else if (k < 8) {
          const x = 0.95 - (k - 4) * 0.09;
          facet(m, side, r, x, end * 0.80, x - 0.09, end * 0.80, 1, opacity, 0.18);
        } else if (k === 8) {
          facet(m, side, r, 0.95, end * 0.80, 0.95, end * 0.80, 1.72, opacity, 0.7);
        } else {
          facet(m, side, r, 0.84, end * 0.63, k === 9 ? 0.84 : 0.65, end * (k === 9 ? 0.38 : 0.63),
            0.65, opacity * detail * 0.72, 0.1);
        }
      }
    }
    if (j >= plain) {
      const extra = j - plain;
      if (m.hail && extra < 11) {
        // Somebody will answer: a point with two arcs going out from it, over the top of the mark.
        const px = m.wpp, high = (pilotSight() ? sightExtent(m) * 0.63 * px : m.radius * LEAN - m.r * 0.3) + 9 * px;
        const depth = pilotSight() ? 0 : -m.r * 1.2;
        if (extra === 0) { plane(m.x, m.y, m.z, 0, high, depth); lay(0, 0, 0); W = 1.9; }
        else {
          const n = (extra - 1) % 5, wide = extra > 5 ? 11 : 6.2, ang = Math.PI / 2 + (n - 2) * 0.42;
          plane(m.x, m.y, m.z, Math.cos(ang) * wide * px, high + Math.sin(ang) * wide * px, depth);
          lay(-Math.sin(ang) * wide * 0.2 * px, Math.cos(ang) * wide * 0.2 * px, 0); W = 1;
        }
        DEEP = false; tint(WHITE, 1, 0.8); INK = 9;
        return;
      }
      const bar = extra - (m.hail ? 11 : 0);
      if (bar === 0) stroke(m, -3.4, 0, 0, 5.6, 1.25);
      else if (bar === 1) stroke(m, 0.2, 5.6, 3.6, 0, 1.25);
      else stroke(m, -0.5, 0.5, 2.9, 0, 1.25);
      return;
    }
    R = m.r0; G = m.g0; B = m.b0;
    if (m.ready && !F.calm) HEAT = Math.min(0.95, HEAT + 0.35);
  }

  // A pair of hook-shaped glass blades. The heel grows out of the cable;
  // the serrated shoulder sticks out behind the closing, tapered fingertip.
  const talonAlong = [0.90, 0.20, 0.44, -0.46, -0.88];
  const talonWide = [0, 0.65, 1.04, 0.78, 0.32];
  const CLAW = 2 * (talonAlong.length - 1);
  /** Light running home along the Rope, toward the pilot. */
  const pulse = (u) => (F.reduced || F.calm || F.asleep ? 1 : 0.5 + Math.max(0, Math.sin((u + F.t * 0.9) * TAU)));
  // The long axis follows the local tangent. Face its serrations towards
  // the lens, so they still read when we're looking down a taut Line.
  const gripAxis = new THREE.Vector3(), gripSide = new THREE.Vector3();
  let gripSize = 1, gripAge = 0, gripWasOn = false;
  // The claw's own way to the Rope and off it. On F it dives from the fingertip, jaws wide, and shuts as the
  // cable gets there. Let go, it swings a third past its hold, runs on with the load, and turns for home.
  let CX = 0, CY = 0, CZ = 0, clawOpen = 0, diveT = -1, diveX = 0, diveY = 0, diveZ = 0;
  let runT = -1, relX = 0, relY = 0, relZ = 0;
  function seatClaw(g) {
    clawOpen = 0;
    if (runT >= 0) {
      const k = clamp01(runT / P.runS), e = 1 - (1 - k) * (1 - k), on = 1 - 1.33 * e, over = Math.sin(k * Math.PI) * (F.load.r + 3);
      CX = F.load.x + relX * on - F.into.x * over; CY = F.load.y + relY * on - F.into.y * over; CZ = F.load.z + relZ * on - F.into.z * over;
      clawOpen = 0.6 * e;
      return;
    }
    CX = g.x; CY = g.y; CZ = g.z;
    if (diveT < 0) return;
    const k = clamp01(diveT / P.diveS), e = 1 - (1 - k) ** 2.2, left = 1 - e;
    const dx = g.x - diveX, dy = g.y - diveY, dz = g.z - diveZ, { right: r, up: u, into: f } = F;
    const a = r.x * dx + r.y * dy + r.z * dz, b = u.x * dx + u.y * dy + u.z * dz, bow = Math.sin(e * Math.PI) * 0.22;
    CX = g.x - dx * left + (b * r.x - a * u.x) * bow - f.x * bow * 20;
    CY = g.y - dy * left + (b * r.y - a * u.y) * bow - f.y * bow * 20;
    CZ = g.z - dz * left + (b * r.z - a * u.z) * bow - f.z * bow * 20;
    clawOpen = 0.8 * Math.min(1, k * 4) * (k < 0.78 ? 1 : (1 - k) / 0.22);
  }
  /** What is left of the finger streams behind the claw while it holds on. */
  function placeWrist(k) {
    const g = F.grip, u = k / FINGER_GRAINS, t = F.reduced ? 0 : F.t, spin = u * 9 - t * 2.2 + (k & 1) * Math.PI;
    const back = gripSize * (0.95 + 1.5 * u), side = Math.sin(spin) * gripSize * 0.3 * (1 - 0.6 * u) * (1 - 0.6 * g.load);
    X = CX + gripAxis.x * back + gripSide.x * side; Y = CY + gripAxis.y * back + gripSide.y * side; Z = CZ + gripAxis.z * back + gripSide.z * side;
    const h = gripSize * 0.1;
    HX = gripAxis.x * h; HY = gripAxis.y * h; HZ = gripAxis.z * h;
    DEEP = true; NEAR = 1; INK = 4; W = (1.5 - 0.7 * u) * Math.max(0.9, scale);
    tint(hues[k & 1], 0.9 * (1 - u * 0.7), 0.4); redden(runT < 0 ? clamp01(g.hot) : 0);
  }
  function alignGrip(g) {
    const { right, up } = F;
    const x = right.x * g.dx + right.y * g.dy + right.z * g.dz;
    const y = up.x * g.dx + up.y * g.dy + up.z * g.dz;
    const norm = Math.hypot(x, y);
    const c = norm > 0.01 ? x / norm : 0, s = norm > 0.01 ? y / norm : 1;
    gripAxis.copy(right).multiplyScalar(c).addScaledVector(up, s);
    gripSide.copy(up).multiplyScalar(c).addScaledVector(right, -s);
    gripSize = Math.min(5 + 2 * g.heavy, g.wpp * (24 - 9 * F.pilotView), g.reach * 0.28);
    seatClaw(g);
  }
  function placeGrip(j) {
    const g = F.grip, still = F.reduced || F.asleep || F.calm;
    DEEP = false; INK = 5;
    tint(ROPE_BLUE, 1, 0);
    redden(runT < 0 ? clamp01(g.hot) : 0);
    const dir = gripAxis, wing = gripSide;
    if (j === CLAW) {
      // One of the grains unfolds into the eye at the heart of the claw.
      X = CX; Y = CY; Z = CZ;
      HX = dir.x * gripSize; HY = dir.y * gripSize; HZ = dir.z * gripSize;
      W = 1.5; HEAT = 0.91; A = 1;
      return;
    }
    const side = j & 1 ? -1 : 1, k = j >> 1, u = k / (CLAW / 2 - 1);
    // Wide open on the way in and as it lets go. It shuts from root to tip, one jaw a fraction ahead
    // of the other.
    const settle = Math.max(0, gripAge - .045 * u - (side < 0 ? .027 : 0));
    const catchFlex = still || clawOpen > 0 || settle > .42 ? 0 : .54 * Math.exp(-15 * settle) * Math.cos(24 * settle);
    const flex = still ? 0 : clawOpen + catchFlex + .037 * Math.sin(F.t * 2.6 - u * 2) * (1 - g.load);
    const spread = side * gripSize * (1 - 0.30 * g.load + flex);
    const along = (talonAlong[k] + talonAlong[k + 1]) * gripSize * 0.5;
    const wide = (talonWide[k] + talonWide[k + 1]) * spread * 0.5;
    X = CX + dir.x * along + wing.x * wide;
    Y = CY + dir.y * along + wing.y * wide;
    Z = CZ + dir.z * along + wing.z * wide;
    const da = (talonAlong[k] - talonAlong[k + 1]) * gripSize * 0.5;
    const dw = (talonWide[k] - talonWide[k + 1]) * spread * 0.5;
    HX = dir.x * da + wing.x * dw; HY = dir.y * da + wing.y * dw; HZ = dir.z * da + wing.z * dw;
    W = k === 3 ? -1.84 : k === 1 ? 1.58 : 1.03;
    A = 0.97; HEAT = (0.36 + 0.24 * g.load) * pulse(-u * 0.46);
  }

  function placeBrace(j) {
    // Mass determines how many ribs the creature lends. Tension folds
    // those ribs in against the wire. Leave the actual load unobstructed.
    const g = F.grip, k = j >> 1, side = j & 1 ? -1 : 1;
    const dir = gripAxis, wing = gripSide;
    const tail = gripSize * (0.72 + 0.32 * k);
    const dx = gripSize * (0.19 + 0.09 * g.load);
    const dy = gripSize * side * (0.33 - 0.04 * k) * (1 - 0.5 * g.load);
    HX = dir.x * dx - wing.x * dy; HY = dir.y * dx - wing.y * dy; HZ = dir.z * dx - wing.z * dy;
    X = CX + dir.x * tail + wing.x * dy;
    Y = CY + dir.y * tail + wing.y * dy;
    Z = CZ + dir.z * tail + wing.z * dy;
    W = -(1.52 - 0.16 * k);
    tint(hues[j & 1], 0.88 - 0.09 * k, (0.24 + 0.36 * g.load) * pulse(-k * 0.105));
    redden(runT < 0 ? clamp01(g.hot) : 0);
  }

  function placeVisit(i, j) {
    bodyInWorld(i);
    const s = F.ship, c = F.core;
    const u = clamp01((visitT - (j + 0.9 * odd[i]) * 0.03) / P.visitS);
    const homeX = X, homeY = Y, homeZ = Z;
    const start = Math.atan2(c.z - s.z, c.x - s.x);
    const v = clamp01((u - 0.3) / 0.42);
    const ang = start + visitTurn * v * TAU * 1.12, rad = s.r * (1.15 + 0.4 * odd[i]);
    X = s.x + Math.cos(ang) * rad; Z = s.z + Math.sin(ang) * rad;
    Y = s.y + Math.sin(v * TAU * 1.5 + j * 0.9) * s.r * 0.55;
    HX = -Math.sin(ang) * visitTurn * 2.4; HZ = Math.cos(ang) * visitTurn * 2.4; HY = 0;
    const away = u < 0.3 ? smooth(u / 0.3) : u > 0.72 ? 1 - smooth((u - 0.72) / 0.28) : 1;
    if (away < 1) {
      const dx = X - homeX, dy = Y - homeY, dz = Z - homeZ, bow = Math.sin(away * Math.PI) * 0.16 * visitTurn;
      X = homeX + dx * away - dz * bow; Z = homeZ + dz * away + dx * bow; Y = homeY + dy * away;
      const l = Math.hypot(dx, dy, dz) || 1, size = Math.min(4, l * 0.05) * (u < 0.5 ? 1 : -1) / l;
      HX = dx * size; HY = dy * size; HZ = dz * size;
    }
    // They swim, they do not march: each at its own height, size and gap.
    const size = 0.45 + 0.75 * odd[i];
    HX *= size; HY *= size; HZ *= size;
    DEEP = away > 0.6; W = -(0.9 + 1.1 * odd[i]); INK = 4;
    tint(hues[j & 1], 0.55 + 0.45 * away, 0.6);
  }

  function placeStrand(j) {
    // Pulled off the aim point, bowed a little, with light running back toward it.
    const s = F.strand, k = (j + 0.5) / 14, bow = Math.sin(k * Math.PI) * 0.1;
    X = s.x + s.dx * (1 - k) - s.dz * bow; Z = s.z + s.dz * (1 - k) + s.dx * bow; Y = s.y;
    HX = s.dx * 0.03; HZ = s.dz * 0.03; HY = 0;
    const wave = F.reduced ? 0.5 : 0.5 + 0.5 * Math.cos(TAU * k - F.t * 6);
    DEEP = false; W = 0.9 + 0.3 * k; INK = 6;
    R = F.mark.r0; G = F.mark.g0; B = F.mark.b0; A = s.load * (0.5 + 0.5 * wave * wave); HEAT = 0.4 * wave;
  }

  const POURING = 104;
  function placePour(j) {
    // Up the Rope from what it was wound round, round the hull once, and in.
    const s = F.ship, u = (pourT - (j / POURING) * 0.4) / 0.5;
    DEEP = u > 1; INK = 3; W = 1.2 + 0.5 * hash(j, 3);
    if (pourT < 0) {
      // Not found yet: a few of them going round and round inside the coil, in the dark of a dead hull.
      const n = F.nest, way = j & 1 ? -1 : 1, a = j * 2.4 + way * (F.reduced ? 0 : F.t) * (0.7 + 0.5 * hash(j, 1));
      const r = n.r * (0.5 + 0.75 * hash(j, 2)), lift = Math.sin(a * 0.7 + j) * n.r * 0.6;
      X = n.x + Math.cos(a) * r; Z = n.z + Math.sin(a) * r; Y = n.y + lift;
      HX = -Math.sin(a) * way * 1.5; HZ = Math.cos(a) * way * 1.5; HY = 0;
      DEEP = true; W = -(0.8 + 0.9 * hash(j, 3));
      tint(hues[j & 1], 0.75 + 0.25 * Math.sin(j + (F.reduced ? 0 : F.t * 2)), 0.5);
    } else if (u <= 0) {
      const a = j * 2.4 + F.t * 9, r = 4 + 7 * hash(j, 2);
      X = pourX + Math.cos(a) * r; Z = pourZ + Math.sin(a) * r; Y = pourY + 3; HX = -Math.sin(a) * 2; HZ = Math.cos(a) * 2; HY = 0;
      tint(hues[j & 1], 0.8, 0.5);
    } else if (u < 1) {
      const k = u * u * (3 - 2 * u), dx = s.x - pourX, dz = s.z - pourZ, l = Math.hypot(dx, dz) || 1;
      const dy = s.y + s.r * .5 - (pourY + 3), scale = 5 / (Math.hypot(dx, dy, dz) || 1);
      const side = Math.sin(k * 14 + (j & 1) * Math.PI) * 4 * Math.sin(k * Math.PI);
      X = pourX + dx * k - dz / l * side; Z = pourZ + dz * k + dx / l * side; Y = pourY + 3 + k * dy;
      HX = dx * scale; HZ = dz * scale; HY = dy * scale;
      tint(hues[j & 1], 1, 0.8);
    } else {
      const v = clamp01((u - 1) / 0.8), a = j * 0.9 + v * 5 * (j & 1 ? -1 : 1), r = s.r * (1.15 - 0.75 * v);
      X = s.x + Math.cos(a) * r; Z = s.z + Math.sin(a) * r; Y = s.y + s.r * 0.5 * (1 - v);
      HX = -Math.sin(a) * 2.5; HZ = Math.cos(a) * 2.5; HY = 0;
      tint(hues[j & 1], 1 - v, 0.7);
    }
  }

  function place(i) {
    HX = HY = HZ = 0; W = 1; DEEP = false; INK = 5;
    switch (role[i]) {
      case MARK: placeMark(slot[i]); break;
      case GRIP: placeGrip(slot[i]); break;
      case BRACE: placeBrace(slot[i]); break;
      case VISIT: placeVisit(i, slot[i]); break;
      case STRAND: placeStrand(slot[i]); break;
      case POUR: placePour(slot[i]); break;
      default:
    }
  }

  // ---- who goes where -----------------------------------------------------------------------------------
  function set(i, seconds, wait = 0, swing = 0) {
    const o = i * 3;
    from[o] = here[o]; from[o + 1] = here[o + 1]; from[o + 2] = here[o + 2];
    fromShip[i] = 0; push[i * 2] = push[i * 2 + 1] = 0;
    const plain = F.reduced || F.asleep || F.snap || seconds <= 0;
    pace[i] = plain ? 1 : 1 / seconds;
    run[i] = plain ? 1 : -wait / seconds;
    curl[i] = swing;
  }
  function sendHome(i) {
    const was = role[i];
    owner[was][slot[i]] = -1;
    role[i] = LOOSE;
    set(i, was === VISIT || was === STRAND || was === POUR ? 0 : P.homeS, was === GRIP || was === BRACE ? 0 : odd[i] * 0.09, (shoal[i] ? -1 : 1) * 0.16);
  }
  let search = CREW_0 - 1;
  function borrow(r) {
    // The claw is the finger, closed. Everything else is the crew's work.
    if (r === GRIP || r === BRACE) for (let i = FINGER_0; i < TAIL_0; i++) if (role[i] === LOOSE) return i;
    for (let n = CREW_0; n < GRAINS; n++) {
      search = search + 1 === GRAINS ? CREW_0 : search + 1;
      if (role[search] === LOOSE) return search;
    }
    return -1;
  }
  const HOW_LONG = [0, P.markS, 0.17, 0, 0.06, 0, 0.23];

  function assign() {
    const m = F.mark, g = F.grip, claw = g.on || runT >= 0;
    want.fill(0);
    let free = CREW + (claw ? FINGER_GRAINS : 0);
    const take = (r, n) => { want[r] = Math.max(0, Math.min(free, n | 0)); free -= want[r]; };
    if (m.on) take(MARK, markCount(m));
    if (F.strand.on) take(STRAND, 14);
    if (claw) { alignGrip(g); take(GRIP, F.asleep ? CLAW : CLAW + 1); }
    if (claw && !F.asleep) take(BRACE, 2 * Math.min(free >> 1, Math.floor(4 * g.heavy + 0.5)));
    if (pourT >= 0 && pourT < P.pourS) take(POUR, POURING);
    else if (pourT < 0 && F.nest.on) take(POUR, 40);
    if (visitT >= 0) take(VISIT, P.visitors);

    for (let i = 0; i < GRAINS; i++) if (role[i] !== LOOSE && slot[i] >= want[role[i]]) sendHome(i);
    for (let r = MARK; r < ROLES; r++) {
      const own = owner[r], moved = seated[r] !== seat[r];
      seated[r] = seat[r];
      for (let j = 0; j < want[r]; j++) {
        let i = own[j];
        if (i < 0) {
          i = borrow(r);
          if (i < 0) break;
          own[j] = i; role[i] = r; slot[i] = j;
        } else if (!moved) continue;
        const bite = diveT >= 0 && (r === GRIP || r === BRACE);
        set(i, bite ? 0.05 : HOW_LONG[r], bite ? 0 : odd[i] * 0.03, r === MARK ? (j & 1 ? -1 : 1) * 0.22 : (shoal[i] ? -1 : 1) * 0.12);
      }
    }
  }

  // ---- the frame ------------------------------------------------------------------------------------------
  function put(shape, x, y, z, nx, ny, mode, inkHeat, r, g, b, a, hx, hy, hz, w) {
    if (a <= 0.004) return;
    const { data } = top;
    let o = top.used * FLOATS; top.used++;
    data[o++] = x; data[o++] = y; data[o++] = z; data[o++] = shape;
    data[o++] = nx; data[o++] = ny; data[o++] = mode; data[o++] = inkHeat;
    data[o++] = r; data[o++] = g; data[o++] = b; data[o++] = a;
    data[o++] = hx; data[o++] = hy; data[o++] = hz; data[o] = w;
  }
  function record(i, layer, nx, ny, mode) {
    const o = i * FLOATS;
    pass[i] = A * F.fade > 0.004 ? layer : 0;
    recs[o] = X; recs[o + 1] = Y; recs[o + 2] = Z; recs[o + 3] = SHAPE_GRAIN;
    recs[o + 4] = nx; recs[o + 5] = ny; recs[o + 6] = mode; recs[o + 7] = INK + Math.min(0.98, F.calm ? HEAT * 0.6 : HEAT);
    recs[o + 8] = R; recs[o + 9] = G; recs[o + 10] = B; recs[o + 11] = A * F.fade;
    recs[o + 12] = HX; recs[o + 13] = HY; recs[o + 14] = HZ; recs[o + 15] = W;
  }
  function copy(layer, which) {
    const { data } = layer;
    for (let i = 0; i < GRAINS; i++) if (pass[i] === which) {
      const o = i * FLOATS, d = layer.used * FLOATS;
      for (let k = 0; k < FLOATS; k++) data[d + k] = recs[o + k];
      layer.used++;
    }
  }

  const claw = { on: false, x: 0, y: 0, z: 0 };
  /** The claw starts from the fingertip, or from the hand when nothing was pointed at. */
  function startDive() {
    const r = F.reach, b = F.body, near = r.on;
    diveX = near ? r.x : b.x; diveY = near ? r.y : b.y; diveZ = near ? r.z : b.z;
  }

  function draw(frame) {
    F = frame;
    const { core: c, ship: s, grip: g } = F, dt = F.dt, lively = !F.reduced && !F.asleep;
    uniforms.uRes.value.set(F.width, F.height);
    // The claw: on its way in, holding, or running on with what was let go.
    if (g.on) {
      runT = -1;
      if (diveT >= 0 && ((diveT += dt) >= P.diveS || !lively)) diveT = -1;
      gripAge = gripWasOn && diveT < 0 ? Math.min(1, gripAge + dt) : 0;
    } else {
      gripAge = 0; diveT = -1;
      if (gripWasOn && F.load.on && lively && !F.snap) {
        runT = 0; relX = CX - F.load.x; relY = CY - F.load.y; relZ = CZ - F.load.z;
      } else if (runT >= 0 && ((runT += dt) >= P.runS || !F.load.on || !lively)) runT = -1;
    }
    if (biteT >= 0) {
      biteT += dt;
      if (!g.on || !lively || !c.on) {
        // Cut short: they turn round from wherever they are.
        if (biteT < SWOOP.total) for (let i = 0; i < GRAINS; i++) if (role[i] === LOOSE && run[i] >= 1) set(i, P.homeS * 0.8, odd[i] * 0.04, (shoal[i] ? -1 : 1) * 0.1);
        biteT = -1;
      } else if (biteT >= SWOOP.total) {
        biteT = -1;
        // Home with way still on: the arms swing past the hand once.
        const dx = F.load.x - F.body.x, dy = F.load.y - F.body.y, dz = F.load.z - F.body.z, { right: r, up: u } = F;
        const a = r.x * dx + r.y * dy + r.z * dz, b = u.x * dx + u.y * dy + u.z * dz, l = Math.hypot(a, b) || 1;
        for (let j = 0; j < FRIEND.arms; j++) limbs.kick(j, -a / l * 330 * scale, -b / l * 330 * scale);
      }
    }
    gripWasOn = g.on;
    if (!lively) visitT = -1;
    if (F.pilotView > 0) visitT = -1;
    if (F.mark.on) fitMark(F.mark);
    poseBody(F.reduced ? 0 : dt);
    openT += dt;

    // A visit to the ship when things are quiet, or when the sight sweeps across the hull.
    if (visitT >= 0) { visitT += dt; if (visitT > P.visitS + 0.35 || F.crowd || !c.on || !s.on) visitT = -1; }
    else if (c.on && s.on && !F.crowd && lively && !F.pilotView && pourT < 0 && openT > P.openS) {
      const over = Math.hypot(c.x - s.x, c.z - s.z) < s.r + P.radiusPx * c.wpp;
      quiet += F.mark.on || lift.on || g.on ? 0 : dt * (over ? 4 : 1);
      if (quiet > P.visitEveryS) visit();
    }
    // Waking.
    if (pourT >= 0) {
      pourT += dt;
      if (pourT >= P.pourS && pourT < P.hushS) hush = true;
      else if (pourT >= P.hushS) {
        hush = false; pourT = -1;
        // Out of the dot itself, wider than it will end up, and settling. The arms unfold one after another.
        for (let j = 0; j < FRIEND.arms; j++) grown[j] = -0.3 * j;
        for (let i = 0; i < GRAINS; i++) if (role[i] === LOOSE) {
          here[i * 3] = c.x; here[i * 3 + 1] = c.y; here[i * 3 + 2] = c.z;
          set(i, 0.75, trail[i] * 0.45, (shoal[i] ? -1 : 1) * 0.5);
          push[i * 2] = Math.cos(i * 2.4) * 34 * c.wpp; push[i * 2 + 1] = Math.sin(i * 2.4) * 34 * c.wpp;
        }
      }
    }
    // The Rope still asks for its attachment point. Otherwise blue needs
    // only the sight and hit ticks below, with no legacy grain positions.
    const poseGrains = !F.bare || g.on || runT >= 0;
    if (poseGrains) assign();
    if (poseGrains && F.snap) run.fill(1); // nothing is still on its way in a picture the player comes back to

    const bodyShown = c.on && !F.asleep && !hush && pourT < 0;
    const wrist = g.on || runT >= 0;
    if (poseGrains) for (let i = 0; i < GRAINS; i++) {
      const o = i * 3;
      const free = role[i] === LOOSE;
      if (run[i] < 1) run[i] = F.pilotView === 1 && role[i] === MARK ? 1 : Math.min(1, run[i] + dt * pace[i]);
      if (free && run[i] >= 1 && !bodyShown) {
        // Nobody to be seen. Keep a current launch point for a power, skip all the rest.
        here[o] = c.x; here[o + 1] = c.y; here[o + 2] = c.z; pass[i] = 0;
        continue;
      }
      if (!free) { NEAR = 1; place(i); }
      else if (wrist && i >= FINGER_0 && i < TAIL_0) placeWrist(i - FINGER_0);
      else {
        bodyInWorld(i);
        if (i < FINGER_0) sendArm(i);
        if (run[i] >= 1) swoop(i, dt);
      }
      if (run[i] < 1) {
        const k = Math.max(0, run[i]), e = easeOut(k);
        const left = 1 - e, bow = Math.sin(e * Math.PI) * curl[i];
        if (fromShip[i] && launchWpp) leaveHull(i, e, bow);
        else {
          let fx = from[o], fz = from[o + 2]; const fy = from[o + 1] + (fromShip[i] ? s.y : 0);
          if (fromShip[i]) { fx += s.x; fz += s.z; }
          const dx = X - fx, dy = Y - fy, dz = Z - fz;
          const shove = Math.sin(Math.min(1, k * 1.25) * Math.PI);
          const vx = X, vz = Z;
          X = fx + dx * e - dz * bow + push[i * 2] * shove; Y = fy + dy * e; Z = fz + dz * e + dx * bow + push[i * 2 + 1] * shove;
          const reach = Math.hypot(vx - X, vz - Z), size = Math.min(1.4 + 3 * odd[i], reach * 0.12 + 0.4) / (reach || 1);
          HX = HX * e + (vx - X) * size * left; HY *= e; HZ = HZ * e + (vz - Z) * size * left;
        }
        // In flight it is a streak of its own light, turning the colour of the job as it lands.
        const hue = hues[shoal[i]];
        R = hue[0] * left + R * e; G = hue[1] * left + G * e; B = hue[2] * left + B * e;
        A = Math.max((i < CREW_0 || !free ? 0.85 : 0.5) * left, A) * (k > 0 || !fromShip[i] ? 1 : 0); HEAT = Math.max(HEAT, 0.7 * left);
        if (k < 0.8) W = -(0.8 + 1.1 * odd[i]); INK = Math.min(INK, 5);
        if (fromShip[i] && i >= LAUNCH_EDGE && k === 0) {
          // A single cold glint runs up both shoulders. Leave an open
          // centre on the steel and peel the front pair away first.
          const station = ((i - LAUNCH_EDGE) >> 1) / (LAUNCH_PAIRS - 1);
          const glint = F.calm ? .15 : Math.max(0, 1 - Math.abs(station - openT * 2.3) * 4);
          tint(station < .5 ? BLUE : CYAN, .82 + .16 * glint, .24 + .66 * glint);
          W = .82 + .65 * station + .7 * glint;
        }
        DEEP = free && !fromShip[i];
        if (free && !bodyShown) A *= left * (c.on ? 0 : 1);
      }
      here[o] = X; here[o + 1] = Y; here[o + 2] = Z;
      if (role[i] === GRIP && slot[i] === CLAW && run[i] >= 1) {
        record(i, 3, g.load, 0, OVER);
        recs[i * FLOATS + 3] = SHAPE_IRIS;
        // The bite itself is white, for a tenth of a second.
        const bite = !F.calm && lively && g.on && diveT < 0 ? Math.max(0, 1 - gripAge / 0.12) : 0;
        recs[i * FLOATS + 7] = F.calm || F.reduced ? 0.18 : Math.max(0.55 + 0.43 * Math.cos(5.2 * F.t), bite);
        for (let k = 8; k < 11; k++) recs[i * FLOATS + k] += (1 - recs[i * FLOATS + k]) * bite * 0.8;
      } else record(i, free || role[i] === VISIT ? (NEAR > 0 ? 2 : 1) : 3, 0, 0, DEEP ? IN_WORLD : OVER);
    }
    claw.on = g.on && !F.asleep && c.on; claw.x = CX; claw.y = CY; claw.z = CZ;

    under.used = top.used = 0;
    if (!F.bare) { strike(); haulIn(); liftUp(dt); }
    // The blue creature (alien/everywhere.js) is the body, the marks and the eye. It also draws the powers.
    if (!F.bare) { copy(under, 1); copy(under, 2); }
    const m = F.mark;
    if (!F.bare && m.on && !m.scout && !pilotSight() && m.klass === 'hostile') {
      // No second draw or effect clock. The returning half of the swarm
      // extinguishes its field as soon as the target is released.
      const lead = owner[MARK][0], r = markSpan;
      const focus = smooth((r / m.wpp - 15) / 21) * (1 - smooth(F.pilotView * 2));
      const settled = lead < 0 ? 0 : smooth((run[lead] - 0.60) / 0.40);
      put(SHAPE_ORBIT, m.x, m.y, m.z, m.ready && !F.calm ? 1 : 0, 0, IN_WORLD, F.reduced || F.calm ? 0 : F.t * 3.4,
        m.r0, m.g0, m.b0, F.fade * focus * settled, r, r * LEAN, Math.min(16, m.r * 0.86), markDrop);
    }
    if (!F.bare) copy(top, 3);
    const a = F.glyph, t = F.tick;
    if (a.on) put(SHAPE_GLYPH, a.x, a.y, a.z, 0, 0, OVER, a.clear ? 1 : 0, 0.9, 0.98, 1, F.fade, 0, 0, 0, 17);
    if (t.alpha > 0) put(SHAPE_TICK, t.x, t.y, t.z, 0, 0, OVER, 0, t.color.r, t.color.g, t.color.b, t.alpha * F.fade, 0, 0, 0, 27);
    // The eye is last, so nothing the swarm does can ever cover it.
    if (c.on && !F.bare) put(SHAPE_CENTRE, 0, 0, 0, c.nx, c.ny, ON_GLASS, P.eyePx, CYAN[0], CYAN[1], CYAN[2], F.fade, 0, 0, 0, 12);
    commit(under); commit(top);
    return top.used + under.used > 0;
  }

  function visit() { visitT = 0; quiet = 0; visitTurn = -visitTurn; }

  /** Put every loose grain straight in its place. */
  function settle() {
    gripWasOn = false; gripAge = 0; diveT = runT = biteT = -1;
    for (const v of volleys) v.end();
    for (const v of hauls) v.end();
    lift.end(); lent = 0;
    for (let i = 0; i < GRAINS; i++) { run[i] = 1; if (role[i] !== LOOSE) { owner[role[i]][slot[i]] = -1; role[i] = LOOSE; } }
    moved = false; visitT = -1;
  }

  return {
    mesh, body: under.mesh, geometry, material, uniforms, draw, settle, visit, projectLaunch, claw,
    /** The layout under the mark has changed (a new target, another kind of thing): everyone closes again. */
    reseatMark() { seat[MARK]++; },
    reseatGrip() { seated[GRIP] = seated[BRACE] = -1; },
    /** F has caught something: the claw leaves now, and everything loose goes after it. */
    bite(frame) {
      F = frame;
      if (F.reduced || F.asleep || F.snap) return;
      startDive();
      diveT = 0; gripWasOn = false;
      biteT = F.core.on ? 0 : -1;
    },
    /** A power has answered: its arm leaves in this frame, for (x, y, z) or for your ship. */
    send(j, atShip, x = 0, y = 0, z = 0) {
      if (!(j >= 0 && j < FRIEND.arms) || !F) return;
      sent[j] = 0.35;
      const a = F.arms;
      a.atShip[j] = atShip ? 1 : 0; a.x[j] = x; a.y[j] = y; a.z[j] = z;
    },
    advancePowers(frame) {
      F = frame;
      hold();
      for (const v of hauls) if (v.on) v.advance(holding);
      lift.advance(frame.dt, frame.reduced);
    },
    volleys,
    /** Shove has gone off. Answers its volley, for the caller to say who was hit and how old it is. */
    shove(cast) {
      latest = (latest + 1) % VOLLEYS;
      volleys[latest].begin(cast);
      return volleys[latest];
    },
    lift,
    hauls,
    /** Pull has been cast. Answers its haul, for the caller to say who the force has. */
    pull(cast) {
      const v = hauls.find((one) => !one.on) || (hauls[0].born <= hauls[1].born ? hauls[0] : hauls[1]);
      v.begin(cast);
      return v;
    },
    /** A run opens: out of the hull and on to the cursor, spiralling, in about a second. */
    open(frame) {
      F = frame; settle(); openT = 0; launchWpp = 0;
      if (F.reduced || F.asleep || !F.ship.on) return;
      for (let i = 0; i < GRAINS; i++) {
        const a = i * 2.399, r = F.ship.r * (0.25 + 0.7 * odd[i]);
        const swing = (shoal[i] ? -1 : 1) * (0.25 + 0.4 * odd[i]);
        if (i < LAUNCH_EDGE) set(i, .55, trail[i] * .42, swing);
        else set(i, .35, .61 - ((i - LAUNCH_EDGE) >> 1) * .016, swing);
        fromShip[i] = 1;
        from[i * 3] = Math.cos(a) * r; from[i * 3 + 1] = F.ship.r * 0.4; from[i * 3 + 2] = Math.sin(a) * r;
        push[i * 2] = Math.cos(a) * F.ship.r * 1.5; push[i * 2 + 1] = Math.sin(a) * F.ship.r * 1.5;
      }
    },
    /** It was found: out of the thing at (x, z), up the Rope, into the hull. */
    wake(x, z, y = 0) { settle(); pourT = 0; pourX = x; pourY = y; pourZ = z; hush = false; },
    get opening() { return openT < P.openS; },
    get waking() { return pourT >= 0; },
    /** The claw still needs to know where the load is. */
    get running() { return runT >= 0 || gripWasOn; },
    reproject(dx, dz) {
      for (let i = 0; i < GRAINS; i++) {
        here[i * 3] += dx; here[i * 3 + 2] += dz;
        if (!fromShip[i]) { from[i * 3] += dx; from[i * 3 + 2] += dz; }
      }
      pourX += dx; pourZ += dz; diveX += dx; diveZ += dz; CX += dx; CZ += dz; claw.x += dx; claw.z += dz;
      lift.reproject(dx, dz);
      if (F) for (let j = 0; j < FRIEND.arms; j++) { F.arms.x[j] += dx; F.arms.z[j] += dz; }
    },
    count(r) { let n = 0; for (let i = 0; i < GRAINS; i++) if (role[i] === r) n++; return n; },
    /** How much of a role is in place, 0..1. */
    landed(r) { let n = 0, sum = 0; for (let i = 0; i < GRAINS; i++) if (role[i] === r) { n++; sum += clamp01(run[i]); } return n ? sum / n : 0; },
    grain(i) { return { role: role[i], x: here[i * 3], y: here[i * 3 + 1], z: here[i * 3 + 2], drawn: pass[i] > 0 }; },
    /** For the tests and the bench: one joint of a limb, px from the eye. */
    joint(limb, k, out = {}) { out.x = limbs.x[limb * JOINTS + k]; out.y = limbs.y[limb * JOINTS + k]; return out; },
    get order() { return order; },
    trip(j) { return trip[j]; },
    dispose() { top.geometry.dispose(); under.geometry.dispose(); material.dispose(); },
  };
}
