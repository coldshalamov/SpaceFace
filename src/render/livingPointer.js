// The living pointer: a neon alien swarm that bonded with the ship's computer. It IS the pointer. The
// bright centre sits on the very pixel the mouse is on, the same frame, always; everything alive about
// it happens round that point. The same grains leave it to do what the pilot asks and come home after:
//
//   LOOSE   two shoals chasing each other round the centre, with real depth. Left alone they set into an
//           arc of gear teeth that ticks, then melt again. A fast hand streams them out behind it.
//   MARK    a tilted hoop closed under the target. Its far side goes behind the hull. Red with inward
//           teeth is hostile, four grey brackets is a thing, a ring of blue dots is a friend.
//   HAND    the corners of whatever Telekinesis has hold of.
//   GRIP    coils wound round the Rope's catch, and a finger round every wreck stuck to it.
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

export const GRAINS = 160;
const LOOSE = 0, MARK = 1, HAND = 2, GRIP = 3, CHASER = 4, VISIT = 5, STRAND = 6, POUR = 7;
const ROLES = 8;
export const POINTER_ROLE = Object.freeze({ LOOSE, MARK, HAND, GRIP, CHASER, VISIT, STRAND, POUR });

export const LIVING_POINTER = Object.freeze({
  radiusPx: 18,       // the loose ball, at 720 lines
  looseMin: 28,       // always this many left with the pilot
  markS: 0.1,         // a lock closes in this time
  homeS: 0.34,
  openS: 1.0,         // a run opens with it leaving the hull and settling on the cursor
  chasers: 5,
  visitors: 6,
  visitS: 1.7,
  visitEveryS: 7,
  beatS: 0.9,         // one escapement step per beat
  snapFrac: 0.17,
  stepRad: Math.PI / 12,
  handsMax: 32,
  fingersMax: 8,
  pourS: 1.3,         // waking: up the Rope and into the hull
  hushS: 2.1,         // then nothing, until here
});
const P = LIVING_POINTER;
const TAU = Math.PI * 2;

/** The one escapement: a fast eased step of one tooth per beat, then rest. */
export function escapementAngle(clock) {
  const beat = Math.max(0, Number(clock) || 0) / P.beatS;
  const n = Math.floor(beat);
  const t = Math.min(1, (beat - n) / P.snapFrac);
  return ((n % 24) + 1 - (1 - t) * (1 - t) * (1 - t)) * P.stepRad;
}

// ---- the draw ---------------------------------------------------------------------------------------
const FLOATS = 16;
const EXTRA = 3; // lead glyph, hit tick, centre
const SHAPE_GRAIN = 0, SHAPE_CENTRE = 1, SHAPE_GLYPH = 2, SHAPE_TICK = 3;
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
  if (vShape > 0.5) { vHalf = 0.0; along = vec2(1.0, 0.0); room = vWide; }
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
    // The exact point. White, in a firm dark ring, in its own light.
    float r = length(vQ);
    float body = 1.0 - smoothstep(2.4 - aa, 2.4 + aa, r);
    float edge = 1.0 - smoothstep(4.0 - aa, 4.0 + aa, r);
    light = mix(vTint.rgb, vec3(1.0), 0.9 - 0.35 * smoothstep(0.8, 2.4, r)) * body * 1.25
      + vTint.rgb * exp(-r * r * 0.035) * 0.34 * (1.0 - edge * 0.7);
    cover = edge * 0.85;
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
const CYAN = rgb(0x52e0ff); // the second shoal, half a hue off the first, so you can follow each of them
const GREY = rgb(0xc6d6ea);
const WHITE = [1, 1, 1];
const ROPE_BLUE = rgb(MASSLINE_CABLE_BLUE);
const ROPE_RED = rgb(MASSLINE_CABLE_RED);

const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const easeOut = (t) => { const u = 1 - clamp01(t); return 1 - u * u * u; };

/** The record a caller fills each frame. Positions are in the render's own local frame. */
export function createPointerFrame() {
  return {
    dt: 0, t: 0, fade: 1, reduced: false, calm: false, asleep: false, snap: false, crowd: false, tuck: false,
    width: 1280, height: 720,
    // The camera's axes: right, up, and into the picture. The default looks straight down.
    right: { x: -1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, into: { x: 0, y: -1, z: 0 },
    core: { on: false, nx: 0, ny: 0, x: 0, z: 0, wpp: 0.5 },
    ship: { on: false, x: 0, z: 0, gx: 0, gz: 0, r: 8 },
    mark: { on: false, id: null, x: 0, z: 0, r: 6, radius: 12, klass: 'hostile', out: false, letter: false, hail: false,
      ready: false, scout: false, fromX: 0, fromZ: 0, r0: 1, g0: 0, b0: 0, wpp: 0.5 },
    nest: { on: false, x: 0, z: 0, r: 9 }, // the coil it is still inside, before it is found
    glyph: { on: false, x: 0, z: 0, clear: false }, // clear: off the hull
    tick: { alpha: 0, x: 0, z: 0, color: null },
    strand: { on: false, x: 0, z: 0, dx: 0, dz: 0, load: 0 },
    hands: { n: 0, ux: 1, uz: 0, thrown: false, x: new Float32Array(P.handsMax), z: new Float32Array(P.handsMax),
      r: new Float32Array(P.handsMax), heavy: new Uint8Array(P.handsMax) },
    grip: { on: false, id: null, x: 0, z: 0, r: 6, dx: 0, dz: 1, load: 0, hot: 0, heavy: 0 },
    fingers: { n: 0, x: new Float32Array(P.fingersMax), z: new Float32Array(P.fingersMax), r: new Float32Array(P.fingersMax) },
    chase: { on: false, x: 0, z: 0, vx: 0, vz: 0, r: 6 },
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

  // The shoals. `trail` is how far behind its leader a grain swims: most of them close up, a few far back.
  const shoal = new Uint8Array(GRAINS), trail = new Float32Array(GRAINS);
  const loose = new Float32Array(GRAINS * 3), odd = new Float32Array(GRAINS);
  for (let i = 0; i < GRAINS; i++) {
    shoal[i] = i & 1;
    trail[i] = hash(i, 1) ** 1.45;
    odd[i] = hash(i, 5);
    for (let k = 0; k < 3; k++) loose[i * 3 + k] = (hash(i, 7 + k) + hash(i, 17 + k) - 1);
  }
  const lead = new Float32Array(2);               // each leader's angle
  const axis = new Float32Array(12);              // two spanning vectors per shoal
  let whip = 0, velX = 0, velY = 0, lastX = 0, lastY = 0, moved = false;
  let rest = 0, teeth = 0, small = 0, folded = 0, lastDirX = 0, lastDirY = 0;
  let visitT = -1, quiet = 0, visitTurn = 1;
  let chaseOn = false, chaseT = 0, lapT = -1;
  let pourT = -1, pourX = 0, pourZ = 0, hush = false;
  let openT = 9;
  let F = null;
  const hues = [BLUE, CYAN];

  // ---- one grain's place, worked out live -------------------------------------------------------------
  let X = 0, Y = 0, Z = 0, HX = 0, HY = 0, HZ = 0, W = 1, R = 0, G = 0, B = 0, A = 0, HEAT = 0, INK = 5, DEEP = true;
  let DX = 0, DY = 0, SX = 0, SY = 0, NEAR = 0; // on the glass, px, y up
  const tint = (c, a, heat) => { R = c[0]; G = c[1]; B = c[2]; A = a; HEAT = heat; };
  const plane = (cx, cy, cz, a, b, c) => { // a right, b up, c into the picture, from a point
    const { right: r, up: u, into: f } = F;
    X = cx + r.x * a + u.x * b + f.x * c;
    Y = cy + r.y * a + u.y * b + f.y * c;
    Z = cz + r.z * a + u.z * b + f.z * c;
  };
  const lay = (a, b, c) => {
    const { right: r, up: u, into: f } = F;
    HX = r.x * a + u.x * b + f.x * c; HY = r.y * a + u.y * b + f.y * c; HZ = r.z * a + u.z * b + f.z * c;
  };

  function swim(dt) {
    const c = F.core, now = F.reduced ? 0 : F.t;
    const sx = (c.nx + 1) * 0.5 * F.width, sy = (c.ny + 1) * 0.5 * F.height;
    if (!moved || dt >= 0.1) { lastX = sx; lastY = sy; velX = velY = 0; moved = true; }
    if (dt > 1e-4) {
      const f = 1 - Math.exp(-dt / 0.045);
      velX += ((sx - lastX) / dt - velX) * f; velY += ((sy - lastY) / dt - velY) * f;
    }
    lastX = sx; lastY = sy;
    const speed = Math.hypot(velX, velY);
    if (speed > 60) {
      // A sharp turn whips the whole thing round.
      const ux = velX / speed, uy = velY / speed;
      whip = Math.min(1, whip + Math.max(0, 1 - (ux * lastDirX + uy * lastDirY)) * 0.5 * Math.min(1, speed / 700) + dt * 0.8);
      const f = 1 - Math.exp(-dt / 0.08);
      lastDirX += (ux - lastDirX) * f; lastDirY += (uy - lastDirY) * f;
    } else { lastDirX *= Math.exp(-dt * 6); lastDirY *= Math.exp(-dt * 6); }
    whip *= Math.exp(-dt * 2.4);
    rest = speed < 25 ? rest + dt : 0;
    // Left alone the teeth set, tick for a while, and melt, and later they set again somewhere else.
    const beat = rest % 5.4;
    const setting = rest > 0.8 && beat > 0.8 && beat < 3.7 && !F.crowd && !F.tuck && !F.mark.on;
    teeth = clamp01(teeth + (setting ? dt / 0.5 : -dt / 0.4));
    small += ((F.crowd || F.tuck ? 1 : 0) - small) * (F.reduced ? 1 : 1 - Math.exp(-dt * 5));
    folded += ((F.mark.on ? 1 : 0) - folded) * (F.reduced ? 1 : 1 - Math.exp(-dt * 10));
    for (let s = 0; s < 2; s++) {
      // They twirl round each other: half a turn apart, now closing, now running, each in its own leaning plane.
      const turn = s ? -1 : 1;
      if (s === 0) lead[0] += dt * 2.9 * (1 + 0.3 * Math.sin(now * 0.9) + 5 * whip);
      else lead[1] = lead[0] + Math.PI + 0.85 * Math.sin(now * 0.63) + 0.35 * Math.sin(now * 1.7);
      const a = 0.75 + 0.4 * Math.sin(now * 0.41 + s * 2.4), b = now * 0.47 * turn + s * 2.2;
      const nx = Math.sin(a) * Math.cos(b), ny = Math.sin(a) * Math.sin(b), nz = Math.cos(a);
      // Any vector across n, then the one across both.
      const l = Math.hypot(nz, nx) || 1, o = s * 6;
      axis[o] = nz / l; axis[o + 1] = 0; axis[o + 2] = -nx / l;
      axis[o + 3] = ny * axis[o + 2] - nz * axis[o + 1];
      axis[o + 4] = nz * axis[o] - nx * axis[o + 2];
      axis[o + 5] = nx * axis[o + 1] - ny * axis[o];
    }
  }

  /** A loose grain, in px off the centre, y up, with NEAR from -1 (behind) to 1 (in front). */
  function placeLoose(i) {
    const ui = Math.min(1.7, Math.max(0.9, F.height / 720));
    const s = shoal[i], o = s * 6, q = trail[i];
    const still = F.reduced;
    const t = still ? 0 : F.t;
    const ball = P.radiusPx * ui * (1 - 0.48 * small) * (1 - 0.16 * folded) * (still ? 1 : 1 + 0.06 * Math.sin(t * 1.35));
    const at = (still ? s * Math.PI : lead[s]) - q * 3.1;
    // Tight round the leader, loose and wide by the tail.
    const stray = i % 9 === 4 ? 0.55 : 0; // a few always drift wide
    const wide = 0.56 + 0.36 * Math.sin(q * 2.4 + t * 0.7 + s * 2.1) ** 2 + 0.16 * q + stray;
    const mess = 0.2 + 0.42 * q;
    const ca = Math.cos(at) * wide, sa = Math.sin(at) * wide;
    const bob = still ? 0 : Math.sin(t * (1.1 + odd[i]) + i) * 0.08;
    const x = axis[o] * ca + axis[o + 3] * sa + loose[i * 3] * mess + bob;
    const y = axis[o + 1] * ca + axis[o + 4] * sa + loose[i * 3 + 1] * mess;
    NEAR = Math.max(-1, Math.min(1, axis[o + 2] * ca + axis[o + 5] * sa + loose[i * 3 + 2] * mess));
    DX = x * ball; DY = y * ball;
    // Which way it swims.
    const tx = axis[o + 3] * Math.cos(at) - axis[o] * Math.sin(at);
    const ty = axis[o + 4] * Math.cos(at) - axis[o + 1] * Math.sin(at);
    const near = 0.5 + 0.5 * NEAR;
    const long = (0.6 + 2.1 * near * near * (1 - 0.6 * q)) * ui;
    SX = tx * long; SY = ty * long;
    // Each shoal has its leaders, big and hot, so you see two of them and not a cloud.
    const head = Math.max(0, 1 - q / 0.1);
    W = -(0.5 + 1.05 * near * near * (0.55 + 0.9 * odd[i]) + 0.75 * head * near) * (1 - 0.3 * q) * ui;
    const twinkle = still || F.calm ? 1 : 0.86 + 0.14 * Math.sin(t * (3 + 3 * odd[i]) + i * 1.7);
    tint(hues[s], (0.2 + 0.8 * near * near + 0.3 * head) * (1 - 0.25 * q) * twinkle, 0.12 + 0.7 * near * near * (1 - q));
    INK = 4;

    // The gear tooth it stands in when the swarm is at rest.
    if (teeth > 0 && i < 56 && !still) {
      const g = i % 28, base = i >= 28;
      const k = smooth(teeth * 1.6 - (g / 28) * 0.6);
      if (k > 0) {
        const turn = Math.floor(rest / 5.4) * 2.1;
        const ang = -0.6 + turn + (Math.floor(g / 2) + (base ? (g & 1 ? 0.27 : 0.73) : 0)) * P.stepRad - escapementAngle(t);
        const c = Math.cos(ang), n = Math.sin(ang);
        const far = (base ? 14.2 : g & 1 ? 18.4 : 16.2) * ui;
        const l = (base ? 1.15 : 1.3) * ui;
        DX += (c * far - DX) * k; DY += (n * far - DY) * k;
        SX += ((base ? -n : c) * l - SX) * k; SY += ((base ? c : n) * l - SY) * k;
        NEAR += (0.5 - NEAR) * k;
        W = k > 0.5 ? 0.95 * ui : W;
        A += (0.92 - A) * k; HEAT += (0.45 - HEAT) * k;
      }
    }
    if (small > 0.01 && i % 4 > 1) A *= 1 - 0.62 * small;
    // Nothing in front sits on the sight.
    const off = Math.hypot(DX, DY);
    if (NEAR > 0 && off < 5.5 * ui) A *= smooth(off / (5.5 * ui));
    if (!still) {
      // A fast hand streams it out: the further from the centre, the later it hears.
      const late = 0.06 * Math.min(1.25, off / ball) * (0.55 + 0.9 * odd[i]);
      let lx = -velX * late, ly = -velY * late;
      const l = Math.hypot(lx, ly), cap = ball * 0.75 * (0.5 + 0.8 * odd[i]);
      if (l > cap) { lx *= cap / l; ly *= cap / l; }
      DX += lx; DY += ly;
      const stretch = Math.min(1, Math.hypot(velX, velY) / 1100);
      SX += (lx * 0.42 - SX) * stretch; SY += (ly * 0.42 - SY) * stretch;
    }
  }
  function looseInWorld(i) {
    placeLoose(i);
    const { right: r, up: u, core: c } = F;
    X = c.x + (r.x * DX + u.x * DY) * c.wpp; Y = (r.y * DX + u.y * DY) * c.wpp; Z = c.z + (r.z * DX + u.z * DY) * c.wpp;
  }

  // The hoop is a circle leaning into the picture, so it stays an ellipse from any camera. It hangs a
  // little low: the near side passes below the hull and the far side tucks in behind it.
  const LEAN = 0.5;
  function hoop(m, ang, far) {
    const c = Math.cos(ang), s = Math.sin(ang), rad = m.radius * far;
    plane(m.x, 0, m.z, c * rad, s * rad * LEAN - m.r * 0.3, s * Math.min(rad * 0.85, m.r * 1.15) + m.r * 0.12);
  }
  function layRound(m, ang, l) { lay(-Math.sin(ang) * l, Math.cos(ang) * l * LEAN, Math.cos(ang) * l * 0.5); }
  function layIn(m, ang, l) { lay(-Math.cos(ang) * l, -Math.sin(ang) * l * LEAN, -Math.sin(ang) * l * 0.5); }
  function stroke(m, x, y, dx, dy, w) { // one bar of a letter under the hoop, px
    const px = m.wpp, low = -(m.radius * LEAN + m.r * 0.3) - 11 * px;
    plane(m.x, 0, m.z, x * px, low + y * px, -m.r * 1.2);
    lay(dx * px, dy * px, 0); W = w; DEEP = false;
    tint(WHITE, 1, 0.9); INK = 9;
  }

  const SECTORS = 20; // of 24: the hoop is broken in four places, unevenly, so you can see it tick
  const sectorAt = (n) => n + (n >= 5 ? 1 : 0) + (n >= 11 ? 2 : 0) + (n >= 17 ? 1 : 0);
  const markCount = (m) => (m.scout ? 14 : m.klass === 'hostile' ? 72 : (m.klass === 'friendly' ? 40 : 44)
    + (m.hail ? 11 : 0) + (m.letter ? 3 : 0));
  function placeMark(j) {
    const m = F.mark;
    const still = F.reduced || F.asleep;
    const turn = still || m.out ? 0 : escapementAngle(F.t);
    DEEP = true; INK = 7;
    const close = m.ready ? 0.88 : 1;
    if (m.scout) {
      const ang = 3.5 + (j / 13) * 1.9;
      hoop(m, ang, 1); layRound(m, ang, m.radius * 0.05); W = 1.2; A = 0.9; HEAT = 0.3;
      R = m.r0; G = m.g0; B = m.b0;
      return;
    }
    if (m.klass === 'hostile') {
      if (j < SECTORS * 3) {
        const kind = j % 3, n = sectorAt((j / 3) | 0);
        const ang = (n + (kind === 0 ? 0.5 : kind === 1 ? 0.22 : 0.78)) * P.stepRad + turn;
        if (kind === 0) { hoop(m, ang, 0.87 * close); layIn(m, ang, m.radius * 0.085); W = 1.45; }
        else { hoop(m, ang, close); layRound(m, ang, m.radius * 0.058); W = 1.15; }
        A = kind === 0 ? 1 : 0.92; HEAT = kind === 0 ? 0.55 : 0.2;
      } else {
        // Three short arcs inside, running the other way.
        const n = j - SECTORS * 3, ang = ((n / 4) | 0) * (TAU / 3) + (n % 4) * 0.13 - turn;
        hoop(m, ang, 0.7 * close); layRound(m, ang, m.radius * 0.035); W = 0.9; A = 0.7; HEAT = 0.1;
      }
    } else if (m.klass === 'friendly') {
      if (j < 40) {
        const ang = (j / 40) * TAU + turn;
        hoop(m, ang, 1); layRound(m, ang, 0); W = j % 4 ? 1.1 : 1.9; A = j % 4 ? 0.8 : 1; HEAT = 0.4;
      }
    } else if (j < 44) {
      const c = (j / 11) | 0, n = j % 11, end = n > 8;
      const ang = (c + 0.5) * (TAU / 4) + turn + (end ? (n === 9 ? -1 : 1) * 0.42 : (n - 4) * 0.105);
      hoop(m, ang, end ? 0.9 : 1);
      if (end) layIn(m, ang, m.radius * 0.07); else layRound(m, ang, m.radius * 0.046);
      W = 1; A = 0.88; HEAT = 0.15;
      if (m.out) { A = n & 1 ? 0.12 : 0.5; HEAT = 0; }
    }
    const plain = m.klass === 'hostile' ? 72 : m.klass === 'friendly' ? 40 : 44;
    if (j >= plain) {
      const extra = j - plain;
      if (m.hail && extra < 11) {
        // Somebody will answer: a point with two arcs going out from it, over the top of the hoop.
        const px = m.wpp, high = m.radius * LEAN - m.r * 0.3 + 9 * px;
        if (extra === 0) { plane(m.x, 0, m.z, 0, high, -m.r * 1.2); lay(0, 0, 0); W = 1.9; }
        else {
          const n = (extra - 1) % 5, wide = extra > 5 ? 11 : 6.2, ang = Math.PI / 2 + (n - 2) * 0.42;
          plane(m.x, 0, m.z, Math.cos(ang) * wide * px, high + Math.sin(ang) * wide * px, -m.r * 1.2);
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
    plane(h.x[b], 0, h.z[b], (ax + bx) / 2, (ay + by) / 2, 0);
    lay((bx - ax) / 2, (by - ay) / 2, 0);
    W = 2.1 - 0.9 * (k + 1) / joints + (joints === 1 ? 0.4 : 0);
    tint(heavy ? GREY : hues[finger > 0 ? 0 : 1], heavy ? 0.6 : 1, heavy ? 0.05 : 0.35 + 0.4 * k / joints);
  }

  let coils = 0, perFinger = 8;
  /** Light running home along what it holds, toward the pilot. */
  const pulse = (u) => (F.reduced || F.calm || F.asleep ? 1 : 0.5 + Math.max(0, Math.sin((u + F.t * 0.9) * TAU)));
  function wind(g, u, turns, crawl, rad) {
    const round = u * turns * TAU + crawl, down = 0.32 + u * 2.15, sd = Math.sin(down), cd = Math.cos(down);
    const across = Math.cos(round) * sd;
    X = g.x + (g.dx * cd - g.dz * across) * rad; Z = g.z + (g.dz * cd + g.dx * across) * rad; Y = sd * Math.sin(round) * rad * 0.8;
  }
  function placeGrip(j) {
    const g = F.grip;
    DEEP = true; INK = 5;
    const still = F.reduced || F.asleep;
    const heat = clamp01(g.hot);
    R = ROPE_BLUE[0] + (ROPE_RED[0] - ROPE_BLUE[0]) * heat;
    G = ROPE_BLUE[1] + (ROPE_RED[1] - ROPE_BLUE[1]) * heat;
    B = ROPE_BLUE[2] + (ROPE_RED[2] - ROPE_BLUE[2]) * heat;
    if (j < coils) {
      // One cord wound from where the Rope bites, over the top and under the belly, to the far side.
      const turns = g.heavy > 0.5 ? 3.5 : 2.5;
      const crawl = still ? 0 : F.t * 0.35 * (1 - g.load);
      const shake = still ? 0 : heat * 0.35 * Math.sin(F.t * 47 + j * 2.3);
      const rad = g.r * (1.24 - 0.16 * g.load) + shake + 0.6;
      // Each grain lies along the cord with a gap to the next: a string of machines holding hands, not a wire.
      wind(g, (j + 0.24) / coils, turns, crawl, rad); HX = X; HY = Y; HZ = Z;
      wind(g, (j + 0.76) / coils, turns, crawl, rad);
      const ex = X, ey = Y, ez = Z;
      X = (ex + HX) / 2; Y = (ey + HY) / 2; Z = (ez + HZ) / 2;
      HX = ex - X; HY = ey - Y; HZ = ez - Z;
      W = 1.35 + 0.45 * g.load; A = 0.95; HEAT = (0.3 + 0.35 * g.load) * pulse(j / coils);
      return;
    }
    // A finger: out from the lump, then hooked half round the wreck it holds, thinner toward a hot tip.
    const n = j - coils, f = (n / perFinger) | 0, k = n % perFinger, stem = perFinger > 5 ? 2 : 1;
    const w = F.fingers, dx = w.x[f] - g.x, dz = w.z[f] - g.z, d = Math.hypot(dx, dz) || 1;
    const ux = dx / d, uz = dz / d, rad = w.r[f] * 0.95 + 0.8;
    if (k < stem) {
      const at = Math.max(0, d - rad) * (stem > 1 ? 0.45 + 0.4 * k : 0.65);
      X = g.x + ux * at; Z = g.z + uz * at; Y = g.r * 0.5;
      const l = Math.max(1, d - rad) * 0.1; HX = ux * l; HZ = uz * l; HY = 0;
    } else {
      const way = f & 1 ? -1 : 1, apart = 2.5 / (perFinger - stem - 1), ang = Math.PI + way * (0.35 + (k - stem) * apart);
      const c = Math.cos(ang), s = Math.sin(ang);
      X = w.x[f] + (ux * c - uz * s) * rad; Z = w.z[f] + (uz * c + ux * s) * rad; Y = rad * 0.35;
      const l = rad * 0.2 * apart * way; HX = (-ux * s - uz * c) * l; HZ = (-uz * s + ux * c) * l; HY = 0;
    }
    const tip = k === perFinger - 1;
    W = tip ? 1.8 : 1.7 - 0.7 * k / perFinger; A = 0.95; HEAT = tip ? 0.8 : 0.4 * pulse(1 + k / perFinger);
  }

  function placeChaser(j) {
    const c = F.chase;
    DEEP = false; INK = 4; W = -(2.1 - j * 0.2);
    tint(hues[j & 1], 1, 0.65);
    const speed = Math.hypot(c.vx, c.vz);
    if (lapT < 0) {
      const ux = speed > 1 ? c.vx / speed : 0, uz = speed > 1 ? c.vz / speed : 1;
      const back = c.r + 5 + j * 5.5, side = Math.sin(F.t * 10 + j * 1.35) * (3 + j * 0.8);
      X = c.x - ux * back - uz * side; Z = c.z - uz * back + ux * side; Y = 0;
      HX = ux * 2.6; HZ = uz * 2.6; HY = 0;
    } else {
      const ang = lapT / 0.6 * TAU - j * 0.34, rad = c.r * 1.35 + 4;
      const x = Math.cos(ang), z = Math.sin(ang);
      X = c.x + x * rad; Z = c.z + z * rad; Y = 0;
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
    Y = Math.sin(v * TAU * 1.5 + j * 0.9) * s.r * 0.55;
    HX = -Math.sin(ang) * visitTurn * 2.4; HZ = Math.cos(ang) * visitTurn * 2.4; HY = 0;
    const away = u < 0.3 ? smooth(u / 0.3) : u > 0.72 ? 1 - smooth((u - 0.72) / 0.28) : 1;
    if (away < 1) {
      const dx = X - homeX, dz = Z - homeZ, bow = Math.sin(away * Math.PI) * 0.16 * visitTurn;
      X = homeX + dx * away - dz * bow; Z = homeZ + dz * away + dx * bow; Y = homeY + (Y - homeY) * away;
      const l = Math.hypot(dx, dz) || 1, size = Math.min(4, l * 0.05) * (u < 0.5 ? 1 : -1);
      HX = dx / l * size; HZ = dz / l * size;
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
    X = s.x + s.dx * (1 - k) - s.dz * bow; Z = s.z + s.dz * (1 - k) + s.dx * bow; Y = 0;
    HX = s.dx * 0.03; HZ = s.dz * 0.03; HY = 0;
    const wave = F.reduced ? 0.5 : 0.5 + 0.5 * Math.cos(TAU * k - F.t * 6);
    DEEP = false; W = 0.9 + 0.3 * k; INK = 6;
    R = F.mark.r0; G = F.mark.g0; B = F.mark.b0; A = s.load * (0.5 + 0.5 * wave * wave); HEAT = 0.4 * wave;
  }

  const POURING = 104;
  function placePour(j) {
    // Up the Rope from the coil, round the hull once, and in.
    const s = F.ship, u = (pourT - (j / POURING) * 0.4) / 0.5;
    DEEP = u > 1; INK = 3; W = 1.2 + 0.5 * hash(j, 3);
    if (pourT < 0) {
      // Not found yet: a few of them going round and round inside the coil, in the dark of a dead hull.
      const n = F.nest, way = j & 1 ? -1 : 1, a = j * 2.4 + way * (F.reduced ? 0 : F.t) * (0.7 + 0.5 * hash(j, 1));
      const r = n.r * (0.5 + 0.75 * hash(j, 2)), lift = Math.sin(a * 0.7 + j) * n.r * 0.6;
      X = n.x + Math.cos(a) * r; Z = n.z + Math.sin(a) * r; Y = lift;
      HX = -Math.sin(a) * way * 1.5; HZ = Math.cos(a) * way * 1.5; HY = 0;
      DEEP = true; W = -(0.8 + 0.9 * hash(j, 3));
      tint(hues[j & 1], 0.75 + 0.25 * Math.sin(j + (F.reduced ? 0 : F.t * 2)), 0.5);
    } else if (u <= 0) {
      const a = j * 2.4 + F.t * 9, r = 4 + 7 * hash(j, 2);
      X = pourX + Math.cos(a) * r; Z = pourZ + Math.sin(a) * r; Y = 3; HX = -Math.sin(a) * 2; HZ = Math.cos(a) * 2; HY = 0;
      tint(hues[j & 1], 0.8, 0.5);
    } else if (u < 1) {
      const k = u * u * (3 - 2 * u), dx = s.x - pourX, dz = s.z - pourZ, l = Math.hypot(dx, dz) || 1;
      const side = Math.sin(k * 14 + (j & 1) * Math.PI) * 4 * Math.sin(k * Math.PI);
      X = pourX + dx * k - dz / l * side; Z = pourZ + dz * k + dx / l * side; Y = 1;
      HX = dx / l * 5; HZ = dz / l * 5; HY = 0;
      tint(hues[j & 1], 1, 0.8);
    } else {
      const v = clamp01((u - 1) / 0.8), a = j * 0.9 + v * 5 * (j & 1 ? -1 : 1), r = s.r * (1.15 - 0.75 * v);
      X = s.x + Math.cos(a) * r; Z = s.z + Math.sin(a) * r; Y = s.r * 0.5 * (1 - v);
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
    set(i, was === VISIT || was === STRAND || was === POUR ? 0 : P.homeS, odd[i] * 0.09, (shoal[i] ? -1 : 1) * 0.16);
    if (was === HAND && F.hands.thrown && !F.reduced) {
      // Thrown: the hands go forward with it before they turn back.
      push[i * 2] = F.hands.ux * (16 + 14 * odd[i]); push[i * 2 + 1] = F.hands.uz * (16 + 14 * odd[i]);
    }
  }
  let search = 0;
  function borrow() {
    for (let n = 0; n < GRAINS; n++) {
      search = search + 1 === GRAINS ? 0 : search + 1;
      if (role[search] === LOOSE) return search;
    }
    return -1;
  }
  const HOW_LONG = [0, P.markS, 0.13, 0.17, 0.22, 0, 0.06, 0];

  function assign() {
    const m = F.mark, h = F.hands, g = F.grip;
    want.fill(0);
    let free = GRAINS - P.looseMin;
    const take = (r, n) => { want[r] = Math.max(0, Math.min(free, n | 0)); free -= want[r]; };
    if (m.on) take(MARK, markCount(m));
    if (F.strand.on) take(STRAND, 14);
    coils = 0;
    if (g.on) {
      // Every wreck in the lump gets its finger, however few there are to go round: they are the count.
      const lump = F.asleep ? 0 : F.fingers.n, room = h.n > 0 ? free >> 1 : free;
      perFinger = lump ? Math.max(4, Math.min(8, Math.floor((room - 20) / lump))) : 8;
      coils = F.asleep ? 10 : Math.min(24 + Math.round(20 * g.heavy), Math.max(16, room - lump * perFinger));
      take(GRIP, coils + lump * perFinger);
    }
    if (h.n > 0) {
      const each = free / h.n;
      perHand = each >= 24 ? 24 : each >= 16 ? 16 : each >= 8 ? 8 : each >= 4 ? 4 : each >= 2 ? 2 : 1;
      take(HAND, h.n * perHand);
    }
    if (chaseOn) take(CHASER, P.chasers);
    // Waking is everyone not busy, the ones by the hand too: the hand has only its dot until they come.
    if (pourT >= 0 && pourT < P.pourS) { free += P.looseMin; take(POUR, POURING); }
    else if (pourT < 0 && F.nest.on) take(POUR, 40);
    if (visitT >= 0) take(VISIT, P.visitors);
    // The number of places per thing changes what each place means.
    seat[HAND] = perHand; seat[GRIP] = coils * 16 + perFinger;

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
    uniforms.uRes.value.set(F.width, F.height);
    if (F.reduced || F.asleep) { visitT = -1; chaseOn = false; }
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
    else if (c.on && s.on && !F.crowd && !F.asleep && !F.reduced && pourT < 0 && openT > P.openS) {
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
          here[i * 3] = c.x; here[i * 3 + 1] = 0; here[i * 3 + 2] = c.z;
          set(i, 0.75, trail[i] * 0.45, (shoal[i] ? -1 : 1) * 0.5);
          push[i * 2] = Math.cos(i * 2.4) * 34 * c.wpp; push[i * 2 + 1] = Math.sin(i * 2.4) * 34 * c.wpp;
        }
      }
    }
    assign();
    if (F.snap) run.fill(1); // nothing is still on its way in a picture the player comes back to

    const looseShown = c.on && !F.asleep && !hush && pourT < 0 ? 1 : 0;
    for (let i = 0; i < GRAINS; i++) {
      const o = i * 3;
      const free = role[i] === LOOSE;
      if (run[i] < 1) run[i] = Math.min(1, run[i] + dt * pace[i]);
      if (free && run[i] >= 1) {
        looseInWorld(i);
        here[o] = X; here[o + 1] = Y; here[o + 2] = Z;
        A *= looseShown; HX = SX; HY = SY; HZ = 0;
        record(i, NEAR < 0 ? 2 : 3, c.nx + DX * 2 / F.width, c.ny + DY * 2 / F.height, ON_GLASS);
        continue;
      }
      if (free) looseInWorld(i); else place(i);
      if (run[i] < 1) {
        const k = Math.max(0, run[i]), e = easeOut(k);
        let fx = from[o], fz = from[o + 2]; const fy = from[o + 1];
        if (fromShip[i]) { fx += s.x; fz += s.z; }
        const dx = X - fx, dy = Y - fy, dz = Z - fz;
        const left = 1 - e, bow = Math.sin(e * Math.PI) * curl[i], shove = Math.sin(Math.min(1, k * 1.25) * Math.PI);
        const vx = X, vz = Z;
        X = fx + dx * e - dz * bow + push[i * 2] * shove; Y = fy + dy * e; Z = fz + dz * e + dx * bow + push[i * 2 + 1] * shove;
        // In flight it is a streak of its own light, turning the colour of the job as it lands.
        const reach = Math.hypot(vx - X, vz - Z), size = Math.min(1.4 + 3 * odd[i], reach * 0.12 + 0.4) / (reach || 1);
        HX = (vx - X) * size; HY = 0; HZ = (vz - Z) * size;
        const hue = hues[shoal[i]];
        R = hue[0] * left + R * e; G = hue[1] * left + G * e; B = hue[2] * left + B * e;
        A = Math.max(0.85 * left, A) * (k > 0 || !fromShip[i] ? 1 : 0); HEAT = Math.max(HEAT, 0.7 * left);
        if (k < 0.8) W = -(0.8 + 1.1 * odd[i]); INK = Math.min(INK, 5);
        DEEP = false;
        if (free && !looseShown) A *= left * (c.on ? 0 : 1);
      }
      here[o] = X; here[o + 1] = Y; here[o + 2] = Z;
      record(i, 1, 0, 0, DEEP ? IN_WORLD : OVER);
    }
    F.hands.thrown = false;

    used = 0;
    for (let layer = 1; layer <= 3; layer++) {
      for (let i = 0; i < GRAINS; i++) if (pass[i] === layer) {
        const o = i * FLOATS, d = used * FLOATS;
        for (let k = 0; k < FLOATS; k++) data[d + k] = recs[o + k];
        used++;
      }
      if (layer === 2) {
        const g = F.glyph, t = F.tick;
        if (g.on) put(SHAPE_GLYPH, g.x, 0, g.z, 0, 0, OVER, g.clear ? 1 : 0, 0.9, 0.98, 1, F.fade, 0, 0, 0, 17);
        if (t.alpha > 0) put(SHAPE_TICK, t.x, 0, t.z, 0, 0, OVER, 0, t.color.r, t.color.g, t.color.b, t.alpha * F.fade, 0, 0, 0, 27);
      }
    }
    // The sight is last, so nothing the swarm does can ever cover it.
    if (c.on) put(SHAPE_CENTRE, 0, 0, 0, c.nx, c.ny, ON_GLASS, 0, BLUE[0], BLUE[1], BLUE[2], F.fade, 0, 0, 0, 13);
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
  function settle() { for (let i = 0; i < GRAINS; i++) { run[i] = 1; if (role[i] !== LOOSE) { owner[role[i]][slot[i]] = -1; role[i] = LOOSE; } } moved = false; visitT = -1; chaseOn = false; }

  return {
    mesh, geometry, material, uniforms, draw, settle, visit,
    /** The layout under the mark has changed (a new target, another kind of thing): everyone closes again. */
    reseatMark() { seat[MARK]++; },
    reseatGrip() { seated[GRIP] = -1; },
    /** A run opens: out of the hull and on to the cursor, spiralling, in about a second. */
    open(frame) {
      F = frame; settle(); openT = 0;
      if (F.reduced || F.asleep || !F.ship.on) return;
      for (let i = 0; i < GRAINS; i++) {
        const a = i * 2.399, r = F.ship.r * (0.25 + 0.7 * odd[i]);
        set(i, 0.55, trail[i] * 0.42, (shoal[i] ? -1 : 1) * (0.25 + 0.4 * odd[i]));
        fromShip[i] = 1;
        from[i * 3] = Math.cos(a) * r; from[i * 3 + 1] = F.ship.r * 0.4; from[i * 3 + 2] = Math.sin(a) * r;
        push[i * 2] = Math.cos(a) * F.ship.r * 1.5; push[i * 2 + 1] = Math.sin(a) * F.ship.r * 1.5;
      }
    },
    /** It was found: out of the thing at (x, z), up the Rope, into the hull. */
    wake(x, z) { settle(); pourT = 0; pourX = x; pourZ = z; hush = false; },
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
