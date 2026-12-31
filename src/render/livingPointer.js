// The living pointer: a neon alien swarm that bonded with the ship's computer. It IS the pointer. The
// bright centre sits on the very pixel the mouse is on, the same frame, always; everything alive about
// it happens round that point. The same grains leave it to do what the pilot asks and come home after:
//
//   LOOSE   a barbed glass needle, its paired filaments and a wake of loose motes. Only the wake drifts.
//   MARK    two halves of a faceted rosette bite a hostile, square clasps hold cargo, blue arcs greet a friend.
//   HAND    the corners of whatever Telekinesis has hold of.
//   GRIP    a small claw on the Rope just short of what it holds. Nothing is ever drawn over the ball, and
//           nothing counts it: the ball is the thing to look at.
//   BRACE   paired spines backing up that claw when the pilot takes on something heavy.
//   CAST    a gesture around the input pixel while aiming or using a power.
//   CHASER  five that run after what was just let go, lap it once where it slows, and come home.
//   VISIT   a few that go and pass round your own hull.
//   STRAND  the taut thread out of the aim point while the leash is pulled.
//   POUR    the swarm running up the Rope into your ship, the once it is found.
//
// Every place a grain can be is worked out live each frame. Only the distance still to go eases, so a
// mark never lags the ship it is on. Nothing here reads game state: the caller (targetReticle.js) fills
// one record per frame. One instanced draw, fixed arrays, no per-frame allocation, no clock of its own.

import * as THREE from 'three';
import { MASSLINE_CABLE_BLUE, MASSLINE_CABLE_RED } from './masslinePresentation.js';
import { clamp01 } from '../core/math.js';
import { CAST_GRAINS, createCompanionGesture } from './companionGestures.js';

export const GRAINS = 160;
const LOOSE = 0, MARK = 1, HAND = 2, GRIP = 3, CHASER = 4, VISIT = 5, STRAND = 6, POUR = 7, BRACE = 8;
const CAST = 9;
const ROLES = 10;
export const POINTER_ROLE = Object.freeze({ LOOSE, MARK, HAND, GRIP, CHASER, VISIT, STRAND, POUR, BRACE, CAST });

export const LIVING_POINTER = Object.freeze({
  radiusPx: 18,       // radius within which the pointer notices its own ship
  looseMin: 28,       // the paired filaments stay with the pilot
  markS: 0.1,         // a lock closes in this time
  homeS: 0.34,
  openS: 1.0,         // a run opens with it leaving the hull and settling on the cursor
  chasers: 5,
  visitors: 6,
  visitS: 1.7,
  visitEveryS: 7,
  handsMax: 32,
  pourS: 1.3,         // waking: up the Rope and into the hull
  hushS: 2.1,         // then nothing, until here
});
const P = LIVING_POINTER;
const TAU = Math.PI * 2;

// A consistent hand silhouette. The nose stays on the input pixel. The two
// filaments bend behind the hand without spinning the sight when aim reverses.
const AFT_X = 0.37, AFT_Y = -Math.sqrt(1 - AFT_X * AFT_X);
const JOINTS = P.looseMin / 2;
// Hold ten pairs at the pilot for the first half second. These are
// ordinary loose motes, immediately available for a grip or a lock.
const LAUNCH_PAIRS = 10;
const LAUNCH_EDGE = GRAINS - LAUNCH_PAIRS * 2;
// Five crystal bays per side. The gaps at twelve and six leave the lead glyph
// and the latch / hail stencils unobstructed.
const ARC_STEP = TAU / 26;
const arcX = Float32Array.from({ length: 11 }, (_, i) => Math.cos((i - 5) * ARC_STEP));
const arcY = Float32Array.from({ length: 11 }, (_, i) => Math.sin((i - 5) * ARC_STEP));

// ---- the draw ---------------------------------------------------------------------------------------
const FLOATS = 16;
const EXTRA = 4; // lead glyph, hit tick, centre and the light between the seated facets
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
  if (vShape == 1.0 && vHeat > 0.0) {
    // The asymmetric crop follows the long axis of the glass needle.
    along = aRun.xy;
    vQ = vec2((position.x + 1.0) * (vWide + 12.0) * 0.5 - 12.0, position.y * (8.0 + 0.32 * vWide));
  }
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
    // The pilot has a single white pip. When awake, carry its glint
    // into the knife edge. The front vertex stays on the input pixel.
    float r = length(vQ);
    float pip = vHeat > 0.0 ? 1.36 : 2.4;
    float body = 1.0 - smoothstep(pip - aa, pip + aa, r);
    float edge = 1.0 - smoothstep(pip + 1.6 - aa, pip + 1.6 + aa, r);
    light = mix(vTint.rgb, vec3(1.0), 0.9 - 0.35 * smoothstep(0.8, 2.4, r)) * body * 1.25
      + vTint.rgb * exp(-r * r * 0.035) * 0.34 * (1.0 - edge * 0.7);
    cover = edge * 0.85;
    if (vHeat > 0.0) {
      // A split obsidian carapace around a cut crystal. Distances are in
      // design pixels, with a dark keyline even on bright steel.
      float s = vWide / 34.0;
      vec2 p = vQ / s;
      float x = p.x, y = abs(p.y);
      float lens = max(y - 0.345 * x, y + 0.63 * (x - 23.5));
      float bow = x - 17.0;
      float barb = abs(y - (0.37 * x + 0.029 * bow * bow)) + 0.017 * bow * bow - 1.95;
      float fork = abs(y - 2.55) + 0.028 * (x - 23.0) * (x - 23.0) - 1.55;
      float shell = min(barb, fork);
      float d = min(lens, shell) * s;
      float rim = 1.0 - smoothstep(0.12, 0.50 + aa, abs(d));
      float facet = smoothstep(-0.4, 0.4, p.y);
      float spine = 1.0 - smoothstep(0.06, 0.44 + aa, y * s);
      float gem = y + abs(x - 15.5) * 0.70;
      float eye = 1.0 - smoothstep(0.92, 2.48, gem);
      float prism = 1.0 - smoothstep(0.0, 0.55 + aa, abs(gem - 4.42) * s);
      vec3 glass = mix(vec3(0.006,0.045,0.18), vTint.rgb * 0.61, facet);
      glass += vec3(0.66,0.93,1.0) * (prism * 0.78 + eye * (0.83 + vHeat) + spine * 0.52);
      vec3 steel = vec3(0.004,0.012,0.045) + vec3(0.075,0.14,0.32) * facet;
      vec3 cut = mix(steel, glass, smoothstep(0.0, 0.8, shell - lens));
      cut = mix(cut, mix(vTint.rgb, vec3(1.0), 0.32 + 0.38 * facet), rim);
      light += cut * (1.0 - smoothstep(0.1-aa, 0.1+aa, d)) * (1.0 - body);
      cover = max(cover, (1.0 - smoothstep(1.18-aa, 1.18+aa, d)) * 0.98);
    }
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
const GREY = rgb(0xc6d6ea);
const WHITE = [1, 1, 1];
const ROPE_BLUE = rgb(MASSLINE_CABLE_BLUE);
const ROPE_RED = rgb(MASSLINE_CABLE_RED);

const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const easeOut = (t) => { const u = 1 - clamp01(t); return 1 - u * u * u; };

/** The record a caller fills each frame. Positions are in the render's own local frame. */
export function createPointerFrame() {
  return {
    dt: 0, t: 0, fade: 1, reduced: false, calm: false, asleep: false, snap: false, crowd: false, tuck: false, pilotView: 0,
    width: 1280, height: 720,
    // The camera's axes: right, up, and into the picture. The default looks straight down.
    right: { x: -1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, into: { x: 0, y: -1, z: 0 },
    core: { on: false, nx: 0, ny: 0, x: 0, y: 0, z: 0, wpp: 0.5 },
    cast: createCompanionGesture(),
    ship: { on: false, x: 0, y: 0, z: 0, gx: 0, gz: 0, r: 8, stowing: false, nx: 0, ny: 0 },
    mark: { on: false, id: null, x: 0, y: 0, z: 0, r: 6, radius: 12, klass: 'hostile', out: false, letter: false, hail: false,
      ready: false, scout: false, fromX: 0, fromZ: 0, r0: 1, g0: 0, b0: 0, wpp: 0.5 },
    nest: { on: false, x: 0, y: 0, z: 0, r: 9 }, // the coil it is still inside, before it is found
    glyph: { on: false, x: 0, y: 0, z: 0, clear: false }, // clear: off the hull
    tick: { alpha: 0, x: 0, y: 0, z: 0, color: null },
    strand: { on: false, x: 0, y: 0, z: 0, dx: 0, dz: 0, load: 0 },
    hands: { n: 0, ux: 1, uz: 0, thrown: false, x: new Float32Array(P.handsMax), y: new Float32Array(P.handsMax), z: new Float32Array(P.handsMax),
      r: new Float32Array(P.handsMax), heavy: new Uint8Array(P.handsMax) },
    // x, z: on the Rope, just clear of everything aboard. dx, dz: from there toward the pilot.
    grip: { on: false, id: null, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, wpp: 0.5, reach: 100,
      load: 0, hot: 0, heavy: 0 },
    chase: { on: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, r: 6 },
  };
}

export function createLivingPointer() {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = 0;
  const data = new Float32Array((GRAINS + EXTRA) * FLOATS);
  const buffer = new THREE.InstancedInterleavedBuffer(data, FLOATS).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aAt', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aGlass', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('aTint', new THREE.InterleavedBufferAttribute(buffer, 4, 8));
  geometry.setAttribute('aRun', new THREE.InterleavedBufferAttribute(buffer, 4, 12));
  const range = { start: 0, count: 0 };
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
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sf-target-reticle';
  mesh.userData.presentationRole = 'target-instrument';
  // A selection must answer at once; prepare this live material before flight handoff.
  mesh.userData.spacefaceOpeningImmediateFirstUse = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  const viewport = new THREE.Vector4();
  mesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    uniforms.uDpr.value = Math.max(0.5, viewport.z / Math.max(1, uniforms.uRes.value.x));
  };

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
  const pass = new Uint8Array(GRAINS);            // 0 not drawn, 1 world, 2 behind the centre, 3 in front of it
  const want = new Int16Array(ROLES);
  const seat = new Int32Array(ROLES);             // a change of this moves everyone in the role to new places
  const seated = new Int32Array(ROLES);
  const owner = Array.from({ length: ROLES }, () => new Int16Array(GRAINS).fill(-1));

  // The first 28 form two continuous, jointed filaments. The rest can detach
  // individually. Sample the spine once, then scatter the shoal along it.
  const shoal = new Uint8Array(GRAINS), trail = new Float32Array(GRAINS);
  const scatter = new Float32Array(GRAINS), odd = new Float32Array(GRAINS);
  for (let i = 0; i < GRAINS; i++) {
    shoal[i] = i & 1;
    trail[i] = hash(i, 1) ** 1.45;
    odd[i] = hash(i, 5);
    scatter[i] = hash(i, 7) + hash(i, 17) - 1;
  }
  const spine = new Float32Array(4 * (JOINTS + 1));
  let velX = 0, velY = 0, lastX = 0, lastY = 0, moved = false;
  let small = 0, folded = 0, scale = 1, wakeX = 0, wakeY = 0;
  let visitT = -1, quiet = 0, visitTurn = 1;
  let chaseOn = false, chaseT = 0, lapT = -1;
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
  let X = 0, Y = 0, Z = 0, HX = 0, HY = 0, HZ = 0, W = 1, R = 0, G = 0, B = 0, A = 0, HEAT = 0, INK = 5, DEEP = true;
  let DX = 0, DY = 0, SX = 0, SY = 0, NEAR = 0; // on the glass, px, y up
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

  function swim(dt) {
    const c = F.core, now = F.reduced ? 0 : F.t;
    const sx = (c.nx + 1) * 0.5 * F.width, sy = (c.ny + 1) * 0.5 * F.height;
    if (!moved || dt >= 0.1 || F.snap || F.reduced) {
      lastX = sx; lastY = sy; velX = velY = 0; moved = true;
    }
    if (dt > 1e-4) {
      const f = 1 - Math.exp(-dt / 0.045);
      velX += ((sx - lastX) / dt - velX) * f; velY += ((sy - lastY) / dt - velY) * f;
    }
    lastX = sx; lastY = sy;
    small += ((F.crowd || F.tuck ? 1 : 0) - small) * (F.reduced ? 1 : 1 - Math.exp(-dt * 5));
    folded += ((F.mark.on && !F.mark.scout ? 1 : 0) - folded) * (F.reduced ? 1 : 1 - Math.exp(-dt * 14));
    const ui = Math.min(1.7, Math.max(0.9, F.height / 720));
    scale = ui * (1 - 0.38 * small) * (1 - 0.22 * folded);
    // The wake bends on a quick turn. The first joint is welded to the
    // crystal; the last hears the hand about 55 ms later, up to one tail.
    const lag = Math.min(0.055, 42 * scale / Math.max(1, Math.hypot(velX, velY)));
    wakeX = -velX * lag; wakeY = -velY * lag;
    for (let j = 0; j <= JOINTS; j++) {
      const u = j / JOINTS;
      const wave = Math.sin(7 * u - now * 2.4) * u * 4;
      const spread = 3.5 + Math.sin(9 * u - now * 3.4) * u * 5;
      const bend = u * u;
      for (let s = 0; s < 2; s++) {
        const i = j * 4 + s * 2;
        const along = (15 + u * (s ? 32 : 29)) * scale;
        const across = (wave + (s ? spread : -spread)) * scale;
        spine[i] = AFT_X * along - AFT_Y * across + wakeX * bend;
        spine[i + 1] = AFT_Y * along + AFT_X * across + wakeY * bend;
      }
    }
  }

  /** Glass offsets and stroke vectors in CSS px. Positive NEAR draws over the distant motes. */
  function placeLoose(i) {
    const s = shoal[i], joint = i < P.looseMin;
    const t = F.reduced ? 0 : F.t;
    const cycle = trail[i] + t * (0.28 + 0.25 * odd[i]);
    const k = joint ? (i >> 1) / JOINTS : cycle - Math.floor(cycle);
    const u = joint ? k : k * (0.50 + 0.50 * k);
    const j = joint ? i >> 1 : Math.min(JOINTS - 1, Math.floor(u * JOINTS));
    const o = j * 4 + s * 2, dx = spine[o + 4] - spine[o], dy = spine[o + 5] - spine[o + 1];
    const dim = (1 - 0.48 * small) * (1 - 0.30 * folded);
    if (joint) {
      DX = spine[o] + dx * 0.5; DY = spine[o + 1] + dy * 0.5;
      SX = dx * 0.5; SY = dy * 0.5;
      NEAR = 1; INK = 2; W = (0.82 - 0.42 * u) * Math.max(0.88, scale);
      const glint = F.reduced || F.calm ? 0.5 : 0.5 + 0.5 * Math.cos(TAU * u - 4.3 * t);
      tint(hues[s], (0.82 + 0.18 * glint) * (1 - u * u) * dim, 0.22 + 0.60 * glint);
      return;
    }

    const frac = u * JOINTS - j;
    const spread = scatter[i] * (6 + 10 * u) * scale;
    const slip = (odd[i] - 0.5) * 5 * scale;
    DX = spine[o] + dx * frac - AFT_Y * spread + AFT_X * slip + wakeX * k * 0.42;
    DY = spine[o + 1] + dy * frac + AFT_X * spread + AFT_Y * slip + wakeY * k * 0.42;
    const close = odd[i] > 0.77;
    const streak = close ? 0.28 : 0.10;
    SX = dx * streak + wakeX * k * 0.042;
    SY = dy * streak + wakeY * k * 0.042;
    NEAR = close ? 0.5 : -0.5; INK = close ? 2 : 0;
    W = -(close ? 0.86 : 0.53) * Math.max(0.86, scale);
    const life = smooth(k * 9) * smooth((1 - k) * 4);
    tint(hues[s], (close ? 0.62 : 0.22) * life * dim, close ? 0.65 : 0.2);
  }
  function looseInWorld(i) {
    placeLoose(i);
    const { right: r, up: u, core: c, ship: s } = F;
    if (s.stowing) {
      // The filament tips lead the retreat, splitting around the pilot's
      // sight. Only the loose grains travel. Never offset the input pixel.
      const lead = i < P.looseMin ? (i >> 1) / JOINTS : trail[i];
      const home = smooth((F.pilotView - 0.28 * (1 - lead)) / 0.64);
      const dx = (s.nx - c.nx) * F.width * 0.5;
      const dy = (s.ny - c.ny) * F.height * 0.5;
      const side = (shoal[i] ? 1 : -1) * 0.16 * home * (1 - home);
      DX = DX * (1 - home) + dx * home - dy * side;
      DY = DY * (1 - home) + dy * home + dx * side;
      const streak = home * (1 - home) * 0.045;
      SX += dx * streak; SY += dy * streak;
      A *= 1 - smooth((home - 0.72) / 0.28);
    }
    X = c.x + (r.x * DX + u.x * DY) * c.wpp; Y = c.y + (r.y * DX + u.y * DY) * c.wpp; Z = c.z + (r.z * DX + u.z * DY) * c.wpp;
  }

  function castStroke(j) {
    const a = F.cast, p = a.pattern, i = j * 4, c = F.core;
    DX = p[i] * a.scale * a.c - p[i + 1] * a.height * a.s;
    DY = p[i] * a.scale * a.s + p[i + 1] * a.height * a.c + a.lift;
    HX = p[i + 2] * a.scale * a.c - p[i + 3] * a.height * a.s;
    HY = p[i + 2] * a.scale * a.s + p[i + 3] * a.height * a.c;
    HZ = 0; W = j & 1 ? 1.14 : 0.92; INK = 7;
    plane(c.x, c.y, c.z, DX * c.wpp, DY * c.wpp, 0);
    tint(F.pilotView > 0.5 ? GREY : hues[j & 1], a.alpha, 0.64);
  }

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

  let perHand = 24;
  function knuckle(mid, finger, u, rad, flex) { // u 0 at the wrist, 1 at the fingertip
    const ang = mid + finger * (0.05 + (0.44 + flex) * Math.sin(u * 2.1)), out = rad * (1.55 - 0.16 * u - 0.5 * u * u * (1 + flex));
    HX = Math.cos(ang) * out; HY = Math.sin(ang) * out;
  }
  function placeHand(j) {
    const h = F.hands, b = (j / perHand) | 0, g = j % perHand;
    const corner = perHand < 4 ? g * 2 : g & 3, n = g >> 2; // with few to spare, opposite corners
    const flex = F.reduced || F.asleep ? 0 : 0.07 * Math.sin(F.t * 5 + b * 1.9 + corner * 1.3);
    const heavy = h.heavy[b] === 1, rad = h.r[b] + 2;
    DEEP = false; INK = 7;
    // A hand at each corner: two fingers from one wrist, hooked round and in over the thing it holds.
    const joints = Math.max(1, perHand >> 3), finger = n < joints ? 1 : -1, k = n % joints;
    const mid = (corner + 0.5) * TAU / 4;
    knuckle(mid, finger, k / joints, rad, flex); const ax = HX, ay = HY;
    knuckle(mid, finger, (k + 0.66) / joints, rad, flex);
    const bx = HX, by = HY;
    plane(h.x[b], h.y[b], h.z[b], (ax + bx) / 2, (ay + by) / 2, 0);
    lay((bx - ax) / 2, (by - ay) / 2, 0);
    W = 2.1 - 0.9 * (k + 1) / joints + (joints === 1 ? 0.4 : 0);
    tint(heavy ? GREY : hues[finger > 0 ? 0 : 1], heavy ? 0.6 : 1, heavy ? 0.05 : 0.35 + 0.4 * k / joints);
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
  function alignGrip(g) {
    const { right, up } = F;
    const x = right.x * g.dx + right.y * g.dy + right.z * g.dz;
    const y = up.x * g.dx + up.y * g.dy + up.z * g.dz;
    const norm = Math.hypot(x, y);
    const c = norm > 0.01 ? x / norm : 0, s = norm > 0.01 ? y / norm : 1;
    gripAxis.copy(right).multiplyScalar(c).addScaledVector(up, s);
    gripSide.copy(up).multiplyScalar(c).addScaledVector(right, -s);
    gripSize = Math.min(5 + 2 * g.heavy, g.wpp * (24 - 9 * F.pilotView), g.reach * 0.28);
  }
  function placeGrip(j) {
    const g = F.grip, still = F.reduced || F.asleep || F.calm;
    DEEP = false; INK = 5;
    tint(ROPE_BLUE, 1, 0);
    redden(clamp01(g.hot));
    const dir = gripAxis, wing = gripSide;
    if (j === CLAW) {
      // One of the grains unfolds into the eye at the heart of the claw.
      X = g.x; Y = g.y; Z = g.z;
      HX = dir.x * gripSize; HY = dir.y * gripSize; HZ = dir.z * gripSize;
      W = 1.5; HEAT = 0.91; A = 1;
      return;
    }
    const side = j & 1 ? -1 : 1, k = j >> 1, u = k / (CLAW / 2 - 1);
    // Close from root to tip, one jaw a fraction ahead of the other.
    // The central eye and the aiming point never leave their actual seats.
    const settle = Math.max(0, gripAge - .045 * u - (side < 0 ? .027 : 0));
    const catchFlex = still || settle > .42 ? 0 : .54 * Math.exp(-15 * settle) * Math.cos(24 * settle);
    const flex = still ? 0 : catchFlex + .037 * Math.sin(F.t * 2.6 - u * 2) * (1 - g.load);
    const spread = side * gripSize * (1 - 0.30 * g.load + flex);
    const along = (talonAlong[k] + talonAlong[k + 1]) * gripSize * 0.5;
    const wide = (talonWide[k] + talonWide[k + 1]) * spread * 0.5;
    X = g.x + dir.x * along + wing.x * wide;
    Y = g.y + dir.y * along + wing.y * wide;
    Z = g.z + dir.z * along + wing.z * wide;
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
    X = g.x + dir.x * tail + wing.x * dy;
    Y = g.y + dir.y * tail + wing.y * dy;
    Z = g.z + dir.z * tail + wing.z * dy;
    W = -(1.52 - 0.16 * k);
    tint(hues[j & 1], 0.88 - 0.09 * k, (0.24 + 0.36 * g.load) * pulse(-k * 0.105));
    redden(clamp01(g.hot));
  }

  function placeChaser(j) {
    const c = F.chase;
    DEEP = false; INK = 4; W = -(2.1 - j * 0.2);
    tint(hues[j & 1], 1, 0.65);
    const speed = Math.hypot(c.vx, c.vz);
    if (lapT < 0) {
      const ux = speed > 1 ? c.vx / speed : 0, uz = speed > 1 ? c.vz / speed : 1;
      const back = c.r + 5 + j * 5.5, side = Math.sin(F.t * 10 + j * 1.35) * (3 + j * 0.8);
      X = c.x - ux * back - uz * side; Z = c.z - uz * back + ux * side; Y = c.y;
      HX = ux * 2.6; HZ = uz * 2.6; HY = 0;
    } else {
      const ang = lapT / 0.6 * TAU - j * 0.34, rad = c.r * 1.35 + 4;
      const x = Math.cos(ang), z = Math.sin(ang);
      X = c.x + x * rad; Z = c.z + z * rad; Y = c.y;
      HX = -z * 2.8; HZ = x * 2.8; HY = 0;
    }
  }

  function placeVisit(i, j) {
    looseInWorld(i);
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
      case HAND: placeHand(slot[i]); break;
      case GRIP: placeGrip(slot[i]); break;
      case BRACE: placeBrace(slot[i]); break;
      case CHASER: placeChaser(slot[i]); break;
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
    set(i, was === VISIT || was === STRAND || was === POUR || was === CAST ? 0 : P.homeS, odd[i] * 0.09, (shoal[i] ? -1 : 1) * 0.16);
    if (was === HAND && F.hands.thrown && !F.reduced) {
      // Thrown: the hands go forward with it before they turn back.
      push[i * 2] = F.hands.ux * (16 + 14 * odd[i]); push[i * 2 + 1] = F.hands.uz * (16 + 14 * odd[i]);
    }
    if ((was === BRACE || was === GRIP) && !F.grip.on && !F.reduced && !F.asleep) {
      // The jaws spring apart on release, then run home. The chasers
      // alone stay behind with the flying body.
      const spread = (slot[i] & 1 ? -1 : 1) * gripSize * (0.7 + F.grip.load);
      push[i * 2] = gripSide.x * spread + gripAxis.x * gripSize;
      push[i * 2 + 1] = gripSide.z * spread + gripAxis.z * gripSize;
    }
  }
  let search = P.looseMin - 1;
  function borrow() {
    for (let n = P.looseMin; n < GRAINS; n++) {
      search = search + 1 === GRAINS ? P.looseMin : search + 1;
      if (role[search] === LOOSE) return search;
    }
    // The first awakening can spend the filaments too; there is no hand yet.
    for (let i = 0; i < P.looseMin; i++) if (role[i] === LOOSE) return i;
    return -1;
  }
  const HOW_LONG = [0, P.markS, 0.13, 0.17, 0.22, 0, 0.06, 0, 0.23, 0];

  function assign() {
    const m = F.mark, h = F.hands, g = F.grip;
    want.fill(0);
    let free = GRAINS - P.looseMin;
    const take = (r, n) => { want[r] = Math.max(0, Math.min(free, n | 0)); free -= want[r]; };
    if (m.on) take(MARK, markCount(m));
    if (F.strand.on) take(STRAND, 14);
    if (g.on) { alignGrip(g); take(GRIP, F.asleep ? CLAW : CLAW + 1); }
    if (h.n > 0) {
      const each = free / h.n;
      perHand = each >= 24 ? 24 : each >= 16 ? 16 : each >= 8 ? 8 : each >= 4 ? 4 : each >= 2 ? 2 : 1;
      take(HAND, h.n * perHand);
    }
    if (chaseOn) take(CHASER, P.chasers);
    if (g.on && !F.asleep) take(BRACE, 2 * Math.min(free >> 1, Math.floor(4 * g.heavy + 0.5)));
    // Waking is everyone not busy, the ones by the hand too: the hand has only its dot until they come.
    if (pourT >= 0 && pourT < P.pourS) { free += P.looseMin; take(POUR, POURING); }
    else if (pourT < 0 && F.nest.on) take(POUR, 40);
    if (visitT >= 0) take(VISIT, P.visitors);
    if (F.cast.pattern && free >= CAST_GRAINS && pourT < 0) take(CAST, CAST_GRAINS);
    // The number of places per thing changes what each place means.
    seat[HAND] = perHand;

    for (let i = 0; i < GRAINS; i++) if (role[i] !== LOOSE && slot[i] >= want[role[i]]) sendHome(i);
    for (let r = MARK; r < ROLES; r++) {
      const own = owner[r], moved = seated[r] !== seat[r];
      seated[r] = seat[r];
      for (let j = 0; j < want[r]; j++) {
        let i = own[j];
        if (i < 0) {
          i = borrow();
          if (i < 0) break;
          own[j] = i; role[i] = r; slot[i] = j;
        } else if (!moved) continue;
        set(i, HOW_LONG[r], odd[i] * 0.03, r === MARK ? (j & 1 ? -1 : 1) * 0.22 : (shoal[i] ? -1 : 1) * 0.12);
      }
    }
  }

  // ---- the frame ------------------------------------------------------------------------------------------
  let used = 0;
  function put(shape, x, y, z, nx, ny, mode, inkHeat, r, g, b, a, hx, hy, hz, w) {
    if (a <= 0.004) return;
    let o = used * FLOATS; used++;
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

  function draw(frame) {
    F = frame;
    const { core: c, ship: s } = F, dt = F.dt;
    gripAge = F.grip.on && gripWasOn ? Math.min(1, gripAge + dt) : 0;
    gripWasOn = F.grip.on;
    uniforms.uRes.value.set(F.width, F.height);
    if (F.reduced || F.asleep) { visitT = -1; chaseOn = false; }
    if (F.pilotView > 0) visitT = -1;
    if (F.mark.on) fitMark(F.mark);
    swim(F.reduced ? 0 : dt);
    openT += dt;

    // The chase: with it while it flies, once round it when it slows, then home.
    if (chaseOn) {
      chaseT += dt;
      if (!F.chase.on || chaseT > 3.2) chaseOn = false;
      else if (lapT < 0) { if (chaseT > 0.5 && (Math.hypot(F.chase.vx, F.chase.vz) < 45 || chaseT > 2.1)) lapT = 0; }
      else if ((lapT += dt) > 0.6) chaseOn = false;
    }
    // A visit to the ship when things are quiet, or when the sight sweeps across the hull.
    if (visitT >= 0) { visitT += dt; if (visitT > P.visitS + 0.35 || F.crowd || !c.on || !s.on) visitT = -1; }
    else if (c.on && s.on && !F.crowd && !F.asleep && !F.reduced && !F.pilotView && pourT < 0 && openT > P.openS) {
      const over = Math.hypot(c.x - s.x, c.z - s.z) < s.r + P.radiusPx * c.wpp;
      quiet += F.mark.on || F.hands.n ? 0 : dt * (over ? 4 : 1);
      if (quiet > P.visitEveryS) visit();
    }
    // Waking.
    if (pourT >= 0) {
      pourT += dt;
      if (pourT >= P.pourS && pourT < P.hushS) hush = true;
      else if (pourT >= P.hushS) {
        hush = false; pourT = -1;
        // Out of the dot itself, wider than it will end up, and settling.
        for (let i = 0; i < GRAINS; i++) if (role[i] === LOOSE) {
          here[i * 3] = c.x; here[i * 3 + 1] = c.y; here[i * 3 + 2] = c.z;
          set(i, 0.75, trail[i] * 0.45, (shoal[i] ? -1 : 1) * 0.5);
          push[i * 2] = Math.cos(i * 2.4) * 34 * c.wpp; push[i * 2 + 1] = Math.sin(i * 2.4) * 34 * c.wpp;
        }
      }
    }
    assign();
    if (F.snap) run.fill(1); // nothing is still on its way in a picture the player comes back to

    const looseShown = c.on && !F.asleep && !hush && pourT < 0 ? 1 - F.pilotView : 0;
    for (let i = 0; i < GRAINS; i++) {
      const o = i * 3;
      const free = role[i] === LOOSE;
      if (role[i] === CAST) {
        castStroke(slot[i]);
        here[o] = X; here[o + 1] = Y; here[o + 2] = Z;
        record(i, 2, c.nx + DX * 2 / F.width, c.ny + DY * 2 / F.height, ON_GLASS);
        continue;
      }
      if (run[i] < 1) run[i] = F.pilotView === 1 && role[i] === MARK ? 1 : Math.min(1, run[i] + dt * pace[i]);
      if (free && run[i] >= 1) {
        if (!looseShown) {
          // Stowed. Keep a current launch point for a power, skip all mote work.
          here[o] = c.x; here[o + 1] = c.y; here[o + 2] = c.z; pass[i] = 0;
          continue;
        }
        looseInWorld(i);
        here[o] = X; here[o + 1] = Y; here[o + 2] = Z;
        A *= looseShown; HX = SX; HY = SY; HZ = 0;
        record(i, NEAR < 0 ? 2 : 3, c.nx + DX * 2 / F.width, c.ny + DY * 2 / F.height, ON_GLASS);
        continue;
      }
      if (free) looseInWorld(i); else place(i);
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
          HX = (vx - X) * size; HY = 0; HZ = (vz - Z) * size;
        }
        // In flight it is a streak of its own light, turning the colour of the job as it lands.
        const hue = hues[shoal[i]];
        R = hue[0] * left + R * e; G = hue[1] * left + G * e; B = hue[2] * left + B * e;
        A = Math.max(0.85 * left, A) * (k > 0 || !fromShip[i] ? 1 : 0); HEAT = Math.max(HEAT, 0.7 * left);
        if (k < 0.8) W = -(0.8 + 1.1 * odd[i]); INK = Math.min(INK, 5);
        if (fromShip[i] && i >= LAUNCH_EDGE && k === 0) {
          // A single cold glint runs up both shoulders. Leave an open
          // centre on the steel and peel the front pair away first.
          const station = ((i - LAUNCH_EDGE) >> 1) / (LAUNCH_PAIRS - 1);
          const glint = F.calm ? .15 : Math.max(0, 1 - Math.abs(station - openT * 2.3) * 4);
          tint(station < .5 ? BLUE : CYAN, .82 + .16 * glint, .24 + .66 * glint);
          W = .82 + .65 * station + .7 * glint;
        }
        DEEP = false;
        if (free && !looseShown) A *= left * (c.on ? 0 : 1);
      }
      here[o] = X; here[o + 1] = Y; here[o + 2] = Z;
      if (role[i] === GRIP && slot[i] === CLAW && run[i] >= 1) {
        record(i, 1, F.grip.load, 0, OVER);
        recs[i * FLOATS + 3] = SHAPE_IRIS;
        recs[i * FLOATS + 7] = F.calm || F.reduced ? 0.18 : 0.55 + 0.43 * Math.cos(5.2 * F.t);
      } else record(i, 1, 0, 0, DEEP ? IN_WORLD : OVER);
    }
    F.hands.thrown = false;

    used = 0;
    const m = F.mark;
    if (m.on && !m.scout && !pilotSight() && m.klass === 'hostile') {
      // No second draw or effect clock. The returning half of the swarm
      // extinguishes its field as soon as the target is released.
      const lead = owner[MARK][0], r = markSpan;
      const focus = smooth((r / m.wpp - 15) / 21) * (1 - smooth(F.pilotView * 2));
      const settled = lead < 0 ? 0 : smooth((run[lead] - 0.60) / 0.40);
      put(SHAPE_ORBIT, m.x, m.y, m.z, m.ready && !F.calm ? 1 : 0, 0, IN_WORLD, F.reduced || F.calm ? 0 : F.t * 3.4,
        m.r0, m.g0, m.b0, F.fade * focus * settled, r, r * LEAN, Math.min(16, m.r * 0.86), markDrop);
    }
    for (let layer = 1; layer <= 3; layer++) {
      for (let i = 0; i < GRAINS; i++) if (pass[i] === layer) {
        const o = i * FLOATS, d = used * FLOATS;
        for (let k = 0; k < FLOATS; k++) data[d + k] = recs[o + k];
        used++;
      }
      if (layer === 2) {
        const g = F.glyph, t = F.tick;
        if (g.on) put(SHAPE_GLYPH, g.x, g.y, g.z, 0, 0, OVER, g.clear ? 1 : 0, 0.9, 0.98, 1, F.fade, 0, 0, 0, 17);
        if (t.alpha > 0) put(SHAPE_TICK, t.x, t.y, t.z, 0, 0, OVER, 0, t.color.r, t.color.g, t.color.b, t.alpha * F.fade, 0, 0, 0, 27);
      }
    }
    // The sight is last, so nothing the swarm does can ever cover it.
    if (c.on) {
      const bloom = looseShown * (F.reduced ? 1 : smooth((openT - 0.36) / 0.46));
      const tip = bloom > 0.22;
      const glint = F.reduced || F.calm ? 0.78 : 0.80 + 0.20 * Math.sin(F.t * 3.8);
      put(SHAPE_CENTRE, 0, 0, 0, c.nx, c.ny, ON_GLASS, tip ? glint : 0,
        CYAN[0], CYAN[1], CYAN[2], F.fade, AFT_X, AFT_Y, 0, tip ? Math.max(26, 39 * scale) * bloom : 13);
    }
    geometry.instanceCount = used;
    mesh.visible = used > 0;
    if (used) {
      range.count = used * FLOATS;
      buffer.updateRanges[0] = range;
      buffer.needsUpdate = true;
    }
    return used > 0;
  }

  function visit() { visitT = 0; quiet = 0; visitTurn = -visitTurn; }

  /** Put every loose grain at the ship, or straight in its place. */
  function settle() { gripWasOn = false; gripAge = 0; for (let i = 0; i < GRAINS; i++) { run[i] = 1; if (role[i] !== LOOSE) { owner[role[i]][slot[i]] = -1; role[i] = LOOSE; } } moved = false; visitT = -1; chaseOn = false; }

  return {
    mesh, geometry, material, uniforms, draw, settle, visit, projectLaunch,
    /** The layout under the mark has changed (a new target, another kind of thing): everyone closes again. */
    reseatMark() { seat[MARK]++; },
    reseatGrip() { seated[GRIP] = seated[BRACE] = -1; },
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
    chase() { chaseOn = true; chaseT = 0; lapT = -1; },
    get opening() { return openT < P.openS; },
    get waking() { return pourT >= 0; },
    get chasing() { return chaseOn; },
    reproject(dx, dz) {
      for (let i = 0; i < GRAINS; i++) {
        here[i * 3] += dx; here[i * 3 + 2] += dz;
        if (!fromShip[i]) { from[i * 3] += dx; from[i * 3 + 2] += dz; }
      }
      pourX += dx; pourZ += dz;
    },
    count(r) { let n = 0; for (let i = 0; i < GRAINS; i++) if (role[i] === r) n++; return n; },
    /** How much of a role is in place, 0..1. */
    landed(r) { let n = 0, sum = 0; for (let i = 0; i < GRAINS; i++) if (role[i] === r) { n++; sum += clamp01(run[i]); } return n ? sum / n : 0; },
    grain(i) { return { role: role[i], x: here[i * 3], y: here[i * 3 + 1], z: here[i * 3 + 2], drawn: pass[i] > 0 }; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
