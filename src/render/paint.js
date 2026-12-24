// The paint. This is a spray-can game: everything you smash bursts as paint, and the room keeps it.
//
//   mural   One picture of the whole deck. A splat is stamped into it once and costs nothing after, so a
//           floor with a thousand kills on it is the same single draw as a clean one. The picture is coarse
//           (about 2.5 world units a pixel) and holds how MUCH paint lies there; the deck shader cuts a hard
//           edge through it with fine noise, so paint is crisp at any zoom and thin paint breaks into spatter.
//   globs   Paint in the air. Thrown once with a velocity, flown by the vertex shader, and each one leaves
//           a splat where it comes down.
//   toons   Hard-edged burst shapes and smoke puffs, held on twos (15 pictures a second) like drawn animation.
//
// Presentation only: reads the bus and the world, writes neither. Nothing on the frame path allocates.

import * as THREE from 'three';
import { FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z } from '../data/foundryHall.js';

const MURAL_W = 2048;
const STAMP_CAP = 192;
const GLOB_CAP = 1536;
const TOON_CAP = 160;
const LAND_CAP = 768;
const TRAIL_CAP = 24;
const GRAVITY = 460;
const TAG_CELL = 256;
const TAU = Math.PI * 2;

export const STAMP = Object.freeze({ splat: 0, spray: 1, smear: 2, tag: 3, stroke: 4, wear: 9 });
export const TOON = Object.freeze({ star: 0, puff: 1, slash: 2 });
export const TAG = Object.freeze({ smiley: 0, cross: 1, runOver: 2, crown: 3, bolt: 4, arrow: 5, paid: 6, drip: 7 });

// Six cans. A kind of enemy always bleeds the same one, so the floor says who died where.
export const CANS = Object.freeze({
  pink: [1.0, 0.075, 0.36], acid: [1.0, 0.84, 0.02], cyan: [0.03, 0.74, 1.0],
  orange: [1.0, 0.33, 0.02], violet: [0.42, 0.1, 1.0], lime: [0.16, 1.0, 0.16],
  white: [0.93, 0.92, 0.86],
});
const CAN_BY_KIND = Object.freeze({
  detonator_dart: 'orange', wasp_swarmer: 'acid', reaver_pirate: 'pink', corsair_raider: 'pink',
  bruiser_brawler: 'violet', choir_zealot: 'cyan', tether_control_raider: 'lime', mine_layer_jackal: 'orange',
  lancer_sniper: 'cyan', field_anchor_controller: 'violet', warden_escort: 'cyan', pd_screen_escort: 'acid',
  quiet_ghost: 'violet', patrol_lawman: 'cyan', customs_cutter: 'cyan', load_tug: 'orange',
  brood_queen: 'lime', brood_tendril: 'lime', casket_worm: 'lime', nest_carrier: 'acid',
});
const CAN_CYCLE = ['pink', 'acid', 'orange', 'violet', 'lime', 'cyan'];

function hash(n) {
  let x = (n | 0) || 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);

/** The can a body bleeds. */
export function canFor(entity, payload = null) {
  const d = entity?.data || {};
  const kind = d.enemyId || d.enemyType || payload?.enemyId || d.sourceEnemyId || d.shipClass || '';
  const known = CAN_BY_KIND[kind];
  if (known) return CANS[known];
  let h = 0;
  for (let i = 0; i < kind.length; i++) h = (h * 31 + kind.charCodeAt(i)) | 0;
  return CANS[CAN_CYCLE[Math.abs(h) % CAN_CYCLE.length]];
}

// ---- Textures drawn once -------------------------------------------------------------------------

function noiseTexture() {
  const n = 128, data = new Uint8Array(n * n * 4);
  // Four tileable value-noise fields, one a channel: 8, 16, 32 and 64 cells across.
  for (let c = 0; c < 4; c++) {
    const cells = 8 << c, grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = hash(i * 7919 + c * 104729 + 17);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const fx = x / n * cells, fy = y / n * cells, x0 = Math.floor(fx), y0 = Math.floor(fy);
      let tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const g = (a, b) => grid[((b % cells) * cells) + (a % cells)];
      const top = g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx, low = g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx;
      data[(y * n + x) * 4 + c] = Math.round((top * (1 - ty) + low * ty) * 255);
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

function tagTexture() {
  const c = document.createElement('canvas');
  c.width = TAG_CELL * 4; c.height = TAG_CELL * 2;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  const cell = (i, draw) => { g.save(); g.translate((i % 4) * TAG_CELL + 128, Math.floor(i / 4) * TAG_CELL + 128); g.shadowColor = '#fff'; g.shadowBlur = 9; draw(); g.restore(); };
  const line = (w, ...p) => { g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
  const drips = (list) => { for (const [x, y, l, w] of list) line(w, x, y, x, y + l); };
  cell(TAG.smiley, () => {
    g.lineWidth = 15; g.beginPath(); g.arc(0, -8, 88, 0.3, TAU + 0.12); g.stroke();
    line(13, -46, -44, -18, -14); line(13, -18, -46, -46, -12); line(13, 18, -44, 46, -14); line(13, 46, -46, 18, -12);
    g.lineWidth = 12; g.beginPath(); g.arc(0, 6, 50, 0.35, Math.PI - 0.35); g.stroke();
    g.beginPath(); g.moveTo(6, 52); g.quadraticCurveTo(4, 92, 22, 92); g.quadraticCurveTo(40, 90, 34, 44); g.closePath(); g.fill();
    drips([[-62, 54, 40, 7], [18, 88, 34, 8], [70, 40, 30, 6], [-30, 76, 24, 6]]);
  });
  cell(TAG.cross, () => { line(30, -72, -78, 74, 66); line(30, 78, -72, -76, 72); drips([[-70, 72, 38, 9], [70, 68, 46, 8]]); });
  cell(TAG.runOver, () => {
    g.font = '900 86px "Archivo Black", "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.rotate(-0.12);
    g.fillText('RUN', 0, -14, 226); g.fillText('OVER', 0, 66, 236); drips([[-80, 64, 34, 8], [40, 64, 44, 8], [92, 60, 24, 6]]);
  });
  cell(TAG.crown, () => { line(17, -84, 46, -92, -46, -44, 4, 0, -74, 44, 4, 92, -46, 84, 46, -84, 46); drips([[-40, 50, 34, 8], [52, 50, 26, 7]]); });
  cell(TAG.bolt, () => { g.beginPath(); g.moveTo(24, -104); g.lineTo(-56, 14); g.lineTo(-6, 14); g.lineTo(-26, 104); g.lineTo(60, -20); g.lineTo(8, -20); g.closePath(); g.fill(); });
  cell(TAG.arrow, () => { line(26, -92, 0, 76, 0); line(26, 26, -58, 88, 0, 26, 58); drips([[-40, 10, 40, 9], [30, 60, 34, 8]]); });
  cell(TAG.paid, () => { g.font = '900 96px "Archivo Black", "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.rotate(-0.16); g.fillText('PAID', 0, 34, 230); g.lineWidth = 12; g.strokeRect(-112, -58, 224, 116); });
  cell(TAG.drip, () => { for (let i = 0; i < 9; i++) line(8 + hash(i) * 14, -96 + i * 24, -90, -96 + i * 24, -20 + hash(i + 40) * 110); });
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  return t;
}

// ---- Shaders -------------------------------------------------------------------------------------

const QUAD = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);

const STAMP_VERT = /* glsl */`
precision highp float;
attribute vec3 position; attribute vec4 aRect; attribute vec4 aHow; attribute vec4 aInk;
uniform vec2 uHalf; varying vec2 vP; varying vec4 vHow; varying vec4 vInk;
void main() {
  vP = position.xy; vHow = aHow; vInk = aInk;
  if (aHow.x > 8.5) { gl_Position = vec4(position.xy, 0.0, 1.0); return; }
  float c = cos(aHow.y), s = sin(aHow.y);
  vec2 q = position.xy * aRect.zw;
  vec2 w = aRect.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  gl_Position = vec4(w / uHalf, 0.0, 1.0);
}`;

const STAMP_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uNoise; uniform sampler2D uTags;
varying vec2 vP; varying vec4 vHow; varying vec4 vInk;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  float kind = vHow.x, seed = vHow.z, amount = vHow.w, d = 0.0;
  vec2 p = vP; float r = length(p);
  if (kind > 8.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, amount); return; }
  if (kind < 0.5) {
    // A thrown blob: a fat middle, fingers flung out from it, and drops past the fingers.
    float a = atan(p.y, p.x) / 6.2831853;
    float n1 = texture2D(uNoise, vec2(a * 0.75 + seed, seed * 0.37)).r;
    float n2 = texture2D(uNoise, vec2(a * 1.0 + seed * 1.7, 0.5 + seed)).b;
    float reach = 0.3 + 0.22 * n1 + 0.72 * pow(n2, 3.2);
    d = smoothstep(reach + 0.1, reach - 0.1, r);
    for (int i = 0; i < 9; i++) {
      float f = float(i), an = h1(f + seed * 31.0) * 6.2831853, di = 0.5 + 0.44 * h1(f * 3.1 + seed * 17.0);
      vec2 q = p - vec2(cos(an), sin(an)) * di; q = vec2(q.x * cos(an) + q.y * sin(an), q.y * cos(an) - q.x * sin(an));
      float s = 0.02 + 0.055 * h1(f * 7.7 + seed * 5.0);
      d = max(d, smoothstep(1.35, 0.65, length(q / vec2(s * 1.9, s))));
    }
  } else if (kind < 1.5) {
    d = exp(-r * r * 3.6) * smoothstep(1.0, 0.75, r);
  } else if (kind < 2.5) {
    // A dry brush: full at the head (+x), bristles running out toward the tail.
    float br = texture2D(uNoise, vec2(seed + p.x * 0.05, p.y * 0.42 + seed * 3.0)).b * 0.7 + texture2D(uNoise, vec2(seed, p.y * 0.9)).a * 0.3;
    float along = (p.x + 1.0) * 0.5;
    float wide = mix(0.62, 1.0, along) - 0.3 * br;
    float torn = texture2D(uNoise, vec2(seed * 2.3, p.y * 0.62 + seed)).b;
    d = smoothstep(wide + 0.08, wide - 0.2, abs(p.y)) * smoothstep(-0.03, 0.12, along - torn * torn * 1.15 - abs(p.y) * 0.18);
    d *= smoothstep(1.0, 0.8, length(vec2(max(p.x - 0.62, 0.0) / 0.38, p.y * 0.8)));
  } else if (kind > 3.5) {
    // One length of a long brush stroke. The bristles depend only on where they sit across the brush, so
    // lengths laid end to end run on as one stroke; it dries out as the amount falls.
    float y = p.y * 0.5 + 0.5;
    float br = texture2D(uNoise, vec2(seed, y * 0.3 + seed)).b * 0.55 + texture2D(uNoise, vec2(seed * 1.3, y * 0.42)).a * 0.45;
    d = smoothstep(1.0, 0.86, abs(p.y) + 0.1 * br) * smoothstep(1.0 - amount - 0.22, 1.0 - amount + 0.12, br) * smoothstep(1.0, 0.9, abs(p.x));
    amount = 1.0;
  } else {
    float c = floor(seed + 0.5);
    vec2 uv = (vec2(mod(c, 4.0), floor(c / 4.0)) + p * 0.5 + 0.5) / vec2(4.0, 2.0);
    d = texture2D(uTags, uv).r * 1.15 + 0.16 * exp(-r * r * 3.0);
  }
  d = clamp(d * amount, 0.0, 1.0);
  if (d < 0.004) discard;
  gl_FragColor = vec4(sqrt(vInk.rgb) * d, d);
}`;

const DECK_VERT = /* glsl */`
varying vec2 vUv; varying vec2 vW;
uniform vec2 uHalf;
void main() { vUv = position.xz / uHalf * 0.5 + 0.5; vW = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const DECK_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uMural; uniform sampler2D uNoise; uniform vec2 uTexel; uniform float uLight;
varying vec2 vUv; varying vec2 vW;
void main() {
  vec4 nA = texture2D(uNoise, vW * 0.0042), nB = texture2D(uNoise, vW * 0.021);
  vec4 s = texture2D(uMural, vUv);
  if (s.a < 0.03) discard;
  float rough = (nA.b - 0.5) * 0.34 + (nB.b - 0.5) * 0.24 + (nB.a - 0.5) * 0.12;
  float d = s.a + rough * (1.0 - s.a * 0.55);
  float aa = max(fwidth(d), 0.012);
  float body = smoothstep(0.5 - aa, 0.5 + aa, d);
  // Thin paint prints as halftone: a turned grid of dots that shrink as it thins, like a cheap comic.
  vec2 cell = mat2(0.819, 0.574, -0.574, 0.819) * vW / 6.4;
  float dotR = 0.62 * sqrt(clamp(s.a * 1.35 - 0.05, 0.0, 1.0)), dotD = length(fract(cell) - 0.5);
  float spat = smoothstep(dotR + 0.05, dotR - 0.05, dotD) * step(0.05, s.a);
  float cover = max(body, spat);
  if (cover < 0.02) discard;
  // Two colours meet along a torn edge, never a soft one: the ink is read a unit or two off.
  vec4 k = texture2D(uMural, vUv + (vec2(nB.r, nB.g) - 0.5) * uTexel * 2.4);
  k = k.a > 0.2 ? k : s;
  vec3 ink = k.rgb / max(k.a, 0.001); ink *= ink;
  // Wet paint stands up from the plate: light one side of the bead, and an inked line where it stops.
  float ax = texture2D(uMural, vUv + vec2(uTexel.x, 0.0)).a - texture2D(uMural, vUv - vec2(uTexel.x, 0.0)).a;
  float az = texture2D(uMural, vUv + vec2(0.0, uTexel.y)).a - texture2D(uMural, vUv - vec2(0.0, uTexel.y)).a;
  float bead = clamp((ax * 0.62 + az * 0.78) * -1.6 + (nA.b - nB.r) * 0.35, -1.0, 1.0);
  float line = body * smoothstep(0.5, 0.6, d);
  // Shade by turning the hue, not only by dimming: yellow goes to gold and not to olive, pink to hot red-violet.
  float top = max(ink.r, max(ink.g, ink.b));
  vec3 deep = pow(ink / max(top, 0.001), vec3(1.55)) * top;
  vec3 c = mix(deep, ink, bead) * uLight * (0.78 + 0.42 * bead) * mix(0.2, 1.0, max(line, spat * (1.0 - body)));
  c *= 1.0 + 0.45 * min(ink.r, min(ink.g, ink.b));
  c += (ink * 0.55 + 0.45) * uLight * 0.7 * smoothstep(0.42, 0.62, bead) * line;
  gl_FragColor = vec4(c, cover * 0.95);
}`;

const GLOB_VERT = /* glsl */`
attribute vec4 aFrom; attribute vec4 aFly; attribute vec4 aInk;
uniform float uNow; uniform float uG; uniform float uDrag; uniform vec3 uOrigin;
varying vec2 vP; varying vec3 vInk; varying float vAge;
void main() {
  float t = uNow - aFrom.w, life = aFly.w;
  if (t < 0.0 || t >= life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // Over a deck it falls. In open space it slows, hangs, and dries up.
  float slow = exp(-uDrag * t);
  vec3 at = aFrom.xyz + (uDrag > 0.0 ? aFly.xyz * (1.0 - slow) / uDrag : aFly.xyz * t - vec3(0.0, 0.5 * uG * t * t, 0.0)) - uOrigin;
  vec3 v = aFly.xyz * slow - vec3(0.0, uG * t, 0.0);
  vec4 c = viewMatrix * vec4(at, 1.0);
  vec2 dir = (viewMatrix * vec4(v, 0.0)).xy; float sp = length(dir); dir = sp > 1.0 ? dir / sp : vec2(1.0, 0.0);
  float s = aInk.w * (0.55 + 0.45 * smoothstep(0.0, 0.06, t)) * (uDrag > 0.0 ? 1.0 - smoothstep(0.55, 1.0, t / life) : 1.0);
  float pull = 1.0 + min(sp / 170.0, 2.4);
  vec2 q = vec2(position.x * s * pull, position.y * s / sqrt(pull));
  c.xy += vec2(q.x * dir.x - q.y * dir.y, q.x * dir.y + q.y * dir.x);
  vP = position.xy; vInk = aInk.rgb * (uDrag > 0.0 ? 1.0 - 0.75 * smoothstep(0.15, 0.7, t / life) : 1.0); vAge = t / life;
  gl_Position = projectionMatrix * c;
}`;

const GLOB_FRAG = /* glsl */`
precision highp float;
varying vec2 vP; varying vec3 vInk; varying float vAge;
void main() {
  // Fat at the front, drawn out behind.
  float w = mix(0.16, 0.92, smoothstep(-1.0, 0.45, vP.x)) * sqrt(max(0.0, 1.0 - pow(max(vP.x - 0.2, 0.0) / 0.8, 2.0)));
  float e = w - abs(vP.y);
  if (e < 0.0 || abs(vP.x) > 0.99) discard;
  vec3 c = vInk * (1.55 - 0.6 * vAge);
  c = mix(c * 0.12, c, step(0.13, e));
  c += vec3(1.3) * step(length((vP - vec2(0.42, 0.28)) * vec2(1.0, 1.5)), 0.16);
  gl_FragColor = vec4(c, 1.0);
}`;

const TOON_VERT = /* glsl */`
attribute vec4 aAt; attribute vec4 aHow; attribute vec4 aInk;
uniform float uNow; uniform vec3 uOrigin;
varying vec2 vP; varying vec4 vHow; varying vec3 vInk; varying float vT;
void main() {
  float born = aHow.z, life = aHow.w, t = (uNow - born) / life;
  if (t < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float held = floor((uNow - born) * 15.0) / 15.0 / life;
  float grow = aHow.x < 0.5 ? (held < 0.2 ? 0.72 : 1.0 + held * 0.22) : aHow.x < 1.5 ? 0.45 + 0.75 * (1.0 - pow(1.0 - held, 3.0)) : 1.0;
  vec4 c = viewMatrix * vec4(aAt.xyz - uOrigin + vec3(0.0, aHow.x > 0.5 && aHow.x < 1.5 ? held * 26.0 : 0.0, 0.0), 1.0);
  float a = aHow.y, s = aAt.w * grow; vec2 q = position.xy * s;
  if (aHow.x > 1.5) q.y *= 0.16 * (1.0 - held);
  c.xy += vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a));
  vP = position.xy; vHow = aHow; vInk = aInk.rgb; vT = held;
  gl_Position = projectionMatrix * c;
}`;

const TOON_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uNoise; uniform float uFlash;
varying vec2 vP; varying vec4 vHow; varying vec3 vInk; varying float vT;
void main() {
  float r = length(vP), a = atan(vP.y, vP.x) / 6.2831853, seed = fract(vHow.y * 0.159 + vHow.z * 3.7);
  vec3 c;
  if (vHow.x < 0.5) {
    // A drawn burst: long and short spikes, re-drawn on every held picture, hollowing out as it goes.
    float frame = floor(vT * vHow.w * 15.0), n = 13.0;
    float k = a * n + seed * 9.0 + frame * 0.37, id = floor(k), f = abs(fract(k) - 0.5) * 2.0;
    float len = 0.52 + 0.46 * fract(sin((id + frame * 3.0) * 91.7 + seed * 77.0) * 437.5);
    float edge = mix(len, 0.3, pow(f, 0.7));
    float hole = vT < 0.34 ? -1.0 : edge * (0.35 + vT * 0.85);
    if (r > edge || r < hole) discard;
    float in1 = (edge - r) / edge;
    c = vT < 0.3 ? mix(vInk * 2.2, vec3(2.6), step(0.3, in1)) * uFlash : vInk * 1.7;
    c = mix(vec3(0.012, 0.01, 0.02), c, step(0.1, in1));
  } else if (vHow.x < 1.5) {
    // A paint puff: lumps with a lit top and an inked rim, eaten away by noise.
    float lump = texture2D(uNoise, vec2(a * 0.5 + seed, seed)).r;
    float edge = 0.62 + 0.34 * lump;
    float eat = texture2D(uNoise, vP * 0.17 + seed).g;
    if (r > edge || eat < vT * 1.25 - 0.28) discard;
    float rim = min(edge - r, (eat - (vT * 1.25 - 0.28)) * 1.3);
    float lit = step(0.0, vP.y * 0.7 - vP.x * 0.4 + (lump - 0.5) * 0.7 - 0.05);
    c = vInk * mix(0.3, 1.05, lit) * (1.15 - vT * 0.5);
    c = mix(vec3(0.012, 0.01, 0.02), c, step(0.07, rim));
  } else {
    float e = 1.0 - abs(vP.x); if (abs(vP.y) > e * e) discard;
    c = mix(vInk * 1.6, vec3(2.2) * uFlash, step(abs(vP.y), e * e * 0.45));
  }
  gl_FragColor = vec4(c, 1.0);
}`;

// ---- The system ----------------------------------------------------------------------------------

function instanced(cap, names) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(QUAD, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const out = { g };
  for (const n of names) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(n, a);
    out[n] = a;
  }
  g.instanceCount = cap;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  return out;
}

/** Mark the ring slots written this frame for upload: one range, or everything when it wrapped. */
function publish(attrs, from, count, cap) {
  for (const a of attrs) {
    a.clearUpdateRanges();
    if (from + count <= cap) a.addUpdateRange(from * 4, count * 4);
    a.needsUpdate = true;
  }
}

export function createPaintSystem(scene, { renderer = null } = {}) {
  if (!renderer || typeof document === 'undefined') return null;
  let centerX = 0, centerZ = 0, floorY = -24, active = false, floor = false, dirtyStart = true;
  let now = 0, bus = null, state = null, seq = 1;
  const unsubs = [];
  const noise = noiseTexture(), tags = tagTexture();
  const uHalf = { value: new THREE.Vector2(FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z) };
  const uNow = { value: 0 }, uOrigin = { value: new THREE.Vector3() }, uNoise = { value: noise }, uFlash = { value: 1 };
  const rand = () => hash(seq = (seq + 0x6d2b79f5) | 0);
  const spread = () => rand() * 2 - 1;

  // The mural.
  let mural = null;
  const stamp = instanced(STAMP_CAP, ['aRect', 'aHow', 'aInk']);
  let stamps = 0;
  const stampMat = new THREE.RawShaderMaterial({
    name: 'SF_PaintStamp', vertexShader: STAMP_VERT, fragmentShader: STAMP_FRAG, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide,
    uniforms: { uHalf, uNoise, uTags: { value: tags } },
  });
  const stampMesh = new THREE.Mesh(stamp.g, stampMat); stampMesh.frustumCulled = false;
  const stampScene = new THREE.Scene(); stampScene.add(stampMesh);
  const stampCam = new THREE.Camera();

  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  deckGeo.setIndex([0, 2, 1, 0, 3, 2]);
  const deckMat = new THREE.ShaderMaterial({
    name: 'SF_PaintDeck', vertexShader: DECK_VERT, fragmentShader: DECK_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uMural: { value: null }, uNoise, uHalf, uTexel: { value: new THREE.Vector2(1 / 2048, 1 / 1576) }, uLight: { value: 0.85 } },
  });
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.name = 'SF_PaintDeck'; deck.frustumCulled = false; deck.renderOrder = -6;

  // The air.
  const glob = instanced(GLOB_CAP, ['aFrom', 'aFly', 'aInk']);
  const globMat = new THREE.ShaderMaterial({ name: 'SF_PaintGlob', vertexShader: GLOB_VERT, fragmentShader: GLOB_FRAG, side: THREE.DoubleSide,
    uniforms: { uNow, uOrigin, uG: { value: GRAVITY }, uDrag: { value: 0 } } });
  const globs = new THREE.Mesh(glob.g, globMat);
  globs.name = 'SF_PaintGlobs'; globs.frustumCulled = false;
  const toon = instanced(TOON_CAP, ['aAt', 'aHow', 'aInk']);
  const toonMat = new THREE.ShaderMaterial({ name: 'SF_PaintToon', vertexShader: TOON_VERT, fragmentShader: TOON_FRAG, side: THREE.DoubleSide,
    uniforms: { uNow, uOrigin, uNoise, uFlash } });
  const toons = new THREE.Mesh(toon.g, toonMat);
  toons.name = 'SF_PaintToons'; toons.frustumCulled = false;
  const root = new THREE.Group(); root.name = 'SF_Paint';
  root.add(deck, globs, toons); root.visible = deck.visible = false;
  for (const m of [deck, globs, toons]) { m.castShadow = m.receiveShadow = false; m.userData.floorMarksSystem = true; }
  scene.add(root);

  let globHead = 0, globFrom = 0, globNew = 0, globUntil = 0, toonHead = 0, toonFrom = 0, toonNew = 0, toonUntil = 0;
  const land = { at: new Float32Array(LAND_CAP), x: new Float32Array(LAND_CAP), z: new Float32Array(LAND_CAP), size: new Float32Array(LAND_CAP),
    ang: new Float32Array(LAND_CAP), tag: new Int8Array(LAND_CAP).fill(-1), ink: new Array(LAND_CAP).fill(null), n: 0 };
  // Bodies that paint as they go: the ship on boost, a thing on the line, a thing let go.
  const trail = Array.from({ length: TRAIL_CAP }, () => ({ id: null, x: 0, z: 0, until: 0, ink: null, seen: 0, wide: 0, seed: 0, run: 0 }));

  function put(kind, x, z, halfLen, halfWid, angle, seed, amount, ink) {
    if (!floor || stamps >= STAMP_CAP) return;
    const i = stamps++ * 4, r = stamp.aRect.array, h = stamp.aHow.array, c = stamp.aInk.array;
    r[i] = x - centerX; r[i + 1] = z - centerZ; r[i + 2] = halfLen; r[i + 3] = halfWid;
    h[i] = kind; h[i + 1] = angle; h[i + 2] = seed; h[i + 3] = amount;
    c[i] = ink[0]; c[i + 1] = ink[1]; c[i + 2] = ink[2]; c[i + 3] = 1;
  }

  function throwGlob(x, y, z, vx, vy, vz, size, ink, sticks) {
    if (!active) return;
    // Down to the deck: y + vy t - g t²/2 = floor.
    const drop = Math.max(0, y - floorY), t = floor ? (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAVITY * drop))) / GRAVITY : 0.8 + rand() * 1.5;
    if (!floor) { vx *= 1.5; vy *= 0.25; vz *= 1.5; }
    const i = globHead * 4, a = glob.aFrom.array, b = glob.aFly.array, c = glob.aInk.array;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = now;
    b[i] = vx; b[i + 1] = vy; b[i + 2] = vz; b[i + 3] = t;
    c[i] = ink[0]; c[i + 1] = ink[1]; c[i + 2] = ink[2]; c[i + 3] = size;
    if (!globNew) globFrom = globHead;
    globNew++; globHead = (globHead + 1) % GLOB_CAP; globUntil = Math.max(globUntil, now + t);
    if (sticks && floor && land.n < LAND_CAP) {
      const k = land.n++;
      land.at[k] = now + t; land.x[k] = x + vx * t; land.z[k] = z + vz * t; land.size[k] = size; land.ang[k] = Math.atan2(vz, vx); land.tag[k] = -1; land.ink[k] = ink;
    }
  }

  /** A stencil, sprayed `wait` seconds from now so it goes on over the splatter and not under it. */
  function tag(which, x, z, size, angle, wait, ink) {
    if (!floor || land.n >= LAND_CAP) return;
    const k = land.n++;
    land.at[k] = now + wait; land.x[k] = x; land.z[k] = z; land.size[k] = size; land.ang[k] = angle; land.tag[k] = which; land.ink[k] = ink;
  }

  function draw(kind, x, y, z, size, angle, life, ink) {
    if (!active) return;
    const i = toonHead * 4, a = toon.aAt.array, h = toon.aHow.array, c = toon.aInk.array;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = size;
    h[i] = kind; h[i + 1] = angle; h[i + 2] = now; h[i + 3] = life;
    c[i] = ink[0]; c[i + 1] = ink[1]; c[i + 2] = ink[2]; c[i + 3] = 1;
    if (!toonNew) toonFrom = toonHead;
    toonNew++; toonHead = (toonHead + 1) % TOON_CAP; toonUntil = Math.max(toonUntil, now + life);
  }

  /** A body bursts. (dx, dz) is the way the blow was going, `power` 0..1 how hard, `size` its radius. */
  function burst(x, z, dx, dz, power, size, ink) {
    const len = Math.hypot(dx, dz), aimed = len > 0.01, ang = aimed ? Math.atan2(dz, dx) : rand() * TAU;
    const big = Math.min(2.6, 0.7 + size / 22), y = 6;
    draw(TOON.star, x, y + 10, z, size * 2.1 + 26 * big * (0.6 + power), rand() * TAU, 0.27, ink);
    const puffs = 4 + Math.round(3 * big);
    for (let i = 0; i < puffs; i++) {
      const a = ang + spread() * (aimed ? 1.1 : 3.1), r = size * (0.3 + rand() * 1.2);
      draw(TOON.puff, x + Math.cos(a) * r, y + rand() * 12, z + Math.sin(a) * r, size * (0.55 + rand() * 0.6) + 6, rand() * TAU, 0.42 + rand() * 0.4, ink);
    }
    // Most of it goes the way the blow went.
    put(STAMP.splat, x, z, size * 2.9 + 16, size * 2.7 + 16, rand() * TAU, rand() * 9, 1, ink);
    if (aimed) {
      const l = (size * 2.4 + 24) * (1 + power * 1.6);
      put(STAMP.smear, x + Math.cos(ang) * l * 0.75, z + Math.sin(ang) * l * 0.75, l, size * 1.15 + 6, ang + Math.PI, rand() * 9, 0.95, ink);
    }
    const n = Math.round((16 + 20 * power) * big);
    for (let i = 0; i < n; i++) {
      const a = ang + (aimed ? spread() * spread() * 1.7 : spread() * Math.PI), v = (70 + 330 * rand() * (0.45 + power)) * (0.8 + 0.2 * big);
      const s = 1.5 + rand() * rand() * 5.5 * big;
      throwGlob(x + spread() * size * 0.5, y + rand() * 8, z + spread() * size * 0.5, Math.cos(a) * v, 50 + rand() * 170, Math.sin(a) * v, s, ink, s > 2.1);
    }
  }

  function trailFor(id, ink, until, wide) {
    let free = null;
    for (const t of trail) { if (t.id === id) { t.until = Math.max(t.until, until); return t; } if (!free && (t.id === null || t.seen < now - 1)) free = t; }
    if (!free) return null;
    free.id = id; free.ink = ink; free.until = until; free.wide = wide; free.seen = now; free.x = NaN; free.seed = rand(); free.run = 0;
    return free;
  }

  function layTrail(t, x, z, step, spray) {
    t.seen = now;
    if (!Number.isFinite(t.x)) { t.x = x; t.z = z; return; }
    const dx = x - t.x, dz = z - t.z, l = Math.hypot(dx, dz);
    if (l < step) return;
    if (l < 420) {
      const a = Math.atan2(dz, dx);
      if (spray) { const n = Math.min(6, Math.ceil(l / step)); for (let i = 0; i < n; i++) { const f = (i + 0.5) / n; put(STAMP.spray, t.x + dx * f, t.z + dz * f, t.wide, t.wide, 0, 0, 0.62, t.ink); } }
      else {
        // The brush loads up again every so often, so a long swing is a run of strokes and not a pipe.
        t.run += l;
        if (t.run > 620) { t.run = 0; t.seed = rand(); }
        put(STAMP.stroke, t.x + dx * 0.5, t.z + dz * 0.5, l * 0.5 + t.wide * 0.45, t.wide * 1.15, a, t.seed, 1 - t.run / 900, t.ink);
      }
    }
    t.x = x; t.z = z;
  }

  // ---- What it listens to ----

  const entity = (id) => (id != null && state?.entities?.get ? state.entities.get(id) : null);

  // The kill is told a moment before the ship lets go. What it was and which way it was going are kept
  // from the first, and the paint waits for the second (vfx.js _startKillFireball).
  const dying = new Map();
  function onKilled(p) {
    if (!active || !p || p.id === state?.playerId || (p.type && !/ship|drone|freighter|brood|boss/.test(p.type))) return;
    const e = entity(p.id), v = e?.vel, d = p.presentation?.direction;
    if (dying.size > 128) dying.clear();
    dying.set(p.id, { dx: fin(v?.x) + fin(d?.x) * 160, dz: fin(v?.z) + fin(d?.z) * 160, r: fin(p.radius, fin(e?.radius, 14)), ink: canFor(e, p) });
  }
  function kill(p) {
    const k = dying.get(p?.id), at = p?.pos;
    if (!k || !at || !active) return;
    dying.delete(p.id);
    const speed = Math.hypot(k.dx, k.dz), aimed = speed >= 25;
    burst(at.x, at.z, aimed ? k.dx : 0, aimed ? k.dz : 0, Math.min(1, speed / 420), Math.max(8, Math.min(70, k.r)), k.ink);
  }

  // A hit chips paint off the ship: a few drops off the struck side, more for a heavier blow. A round full
  // of guns is held to a few chips a frame.
  let chips = 0;
  function onHit(p) {
    if (!active || !p || chips >= 5) return;
    const id = p.targetId, hurt = fin(p.hullDamage) + fin(p.armorDamage) * 0.6;
    if (hurt <= 0 || id === state?.playerId) return;
    const e = entity(id), at = p.pos || e?.pos;
    if (!at || !e?.pos || !/ship|drone|freighter|brood/.test(e.type)) return;
    chips++;
    const by = entity(p.attackerId ?? p.sourceId)?.pos, ink = canFor(e), hard = Math.min(1, hurt / 60);
    const dx = by ? e.pos.x - by.x : at.x - e.pos.x, dz = by ? e.pos.z - by.z : at.z - e.pos.z, a = Math.atan2(dz, dx);
    if (hard > 0.25) draw(TOON.slash, at.x, 14, at.z, 18 + 34 * hard, -a, 0.13, ink);
    for (let i = 0, n = 2 + Math.round(5 * hard); i < n; i++) {
      const t = a + spread() * 0.8, v = 60 + rand() * 200;
      throwGlob(at.x, 6, at.z, Math.cos(t) * v, 40 + rand() * 90, Math.sin(t) * v, 1.3 + rand() * 2 * (0.5 + hard), ink, true);
    }
  }

  // Thrown into something solid: it leaves its shape on the floor at the foot of what it hit.
  function onSlam(p) {
    if (!active || !p || p.targetId === state?.playerId) return;
    const e = entity(p.targetId), at = p.pos || e?.pos, blow = Math.min(1, fin(p.exchangedMomentum) / 9000);
    if (!at || !e || blow < 0.12 || !/ship|drone|freighter|wreck/.test(e.type)) return;
    const n = p.normal, ink = canFor(e), a = n ? Math.atan2(fin(n.z), fin(n.x)) : rand() * TAU, size = fin(e.radius, 14);
    draw(TOON.star, at.x, 18, at.z, size * 1.2 + 30 * blow, rand() * TAU, 0.2, ink);
    put(STAMP.splat, at.x, at.z, size * 1.6 + 14 * blow, size * 1.4 + 12 * blow, rand() * TAU, rand() * 9, 1, ink);
    for (let i = 0; i < 4 + 8 * blow; i++) {
      const t = a + spread() * 1.4, v = 60 + rand() * 240 * (0.4 + blow);
      throwGlob(at.x, 8, at.z, Math.cos(t) * v, 60 + rand() * 120, Math.sin(t) * v, 1.5 + rand() * 3, ink, true);
    }
  }

  // Another wreck clangs onto the lump.
  function onGrew(p) {
    if (!active || !p) return;
    const ink = canFor(entity(p.memberId)), r = fin(p.radius, 12);
    draw(TOON.star, p.x, 20, p.z, r * 1.5 + 12, rand() * TAU, 0.18, ink);
    for (let i = 0; i < 3; i++) draw(TOON.puff, p.x + spread() * r, 12, p.z + spread() * r, r * 0.6 + 4, rand() * TAU, 0.35, ink);
    put(STAMP.splat, p.x, p.z, r * 1.5 + 6, r * 1.3 + 6, rand() * TAU, rand() * 9, 0.9, ink);
  }

  function onBurst(p) {
    if (!active || !p) return;
    const x = fin(p.x, p.pos?.x), z = fin(p.z, p.pos?.z), n = fin(p.count, 1);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const size = Math.min(150, 40 + n * 11);
    draw(TOON.star, x, 16, z, size * 1.9, rand() * TAU, 0.36, CANS.white);
    for (let i = 0; i < Math.min(5, 1 + n); i++) {
      const ink = CANS[CAN_CYCLE[(i + n) % CAN_CYCLE.length]], a = rand() * TAU, r = i ? size * (0.4 + rand() * 0.8) : 0;
      burst(x + Math.cos(a) * r, z + Math.sin(a) * r, Math.cos(a), Math.sin(a), 0.9, 20 + n * 2, ink);
    }
    if (n >= 3) tag(n >= 8 ? TAG.runOver : TAG.smiley, x, z, size * 0.95, spread() * 0.35, 1.15, CANS.white);
  }

  function clear() {
    stamps = 0; land.n = 0; dirtyStart = true;
    for (const t of trail) t.id = null;
  }

  function bindBus(nextBus, nextState) {
    unbindBus();
    bus = nextBus; state = nextState;
    if (!bus?.on) return;
    const sub = (n, f, o) => { const off = bus.on(n, f, o); if (typeof off === 'function') unsubs.push(off); };
    sub('entity:killed', onKilled, { committedPresentation: true });
    sub('haul:burst', onBurst);
    sub('haul:grew', onGrew);
    sub('combat:damage', onHit, { committedPresentation: true });
    sub('combat:collisionConsequence', onSlam);
    sub('massline:throw', (p) => { const e = entity(p?.payloadId ?? p?.targetId); if (e) trailFor(e.id, canFor(e), now + 2.4, Math.max(6, Math.min(26, fin(e.radius, 12) * 0.8))); });
    sub('tether:released', (p) => { const e = entity(p?.targetId ?? p?.payloadId); if (e) trailFor(e.id, canFor(e), now + 2.2, Math.max(6, Math.min(26, fin(e.radius, 12) * 0.8))); });
    // Between rounds the room wears a little: old paint thins and breaks up under the new.
    sub('wave:started', () => put(STAMP.wear, 0, 0, 1, 1, 0, 0, 0.14, CANS.white));
    for (const n of ['run:started', 'game:new', 'game:newGame', 'sector:enter', 'sector:exit', 'save:loaded']) sub(n, clear);
  }
  function unbindBus() { for (const off of unsubs) { try { off(); } catch (_) { /* gone */ } } unsubs.length = 0; bus = null; }

  // ---- A frame ----

  function setRoom(hx, hz) {
    uHalf.value.set(hx, hz);
    const h = Math.round(MURAL_W * hz / hx);
    if (!mural || mural.height !== h) {
      mural?.dispose();
      mural = new THREE.WebGLRenderTarget(MURAL_W, h, { depthBuffer: false, stencilBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
      mural.texture.name = 'SF_PaintMural';
      deckMat.uniforms.uMural.value = mural.texture;
      deckMat.uniforms.uTexel.value.set(1.6 / MURAL_W, 1.6 / h);
    }
    const p = deckGeo.attributes.position; p.setXYZ(0, -hx, 0, -hz); p.setXYZ(1, hx, 0, -hz); p.setXYZ(2, hx, 0, hz); p.setXYZ(3, -hx, 0, hz); p.needsUpdate = true;
    dirtyStart = true;
  }

  function flushStamps() {
    if (!stamps && !dirtyStart) return;
    const target = renderer.getRenderTarget(), auto = renderer.autoClear, alpha = renderer.getClearAlpha(), col = renderer.getClearColor(_clear);
    renderer.setRenderTarget(mural); renderer.autoClear = false;
    if (dirtyStart) { renderer.setClearColor(0x000000, 0); renderer.clear(true, false, false); renderer.setClearColor(col, alpha); dirtyStart = false; }
    if (stamps) {
      publish([stamp.aRect, stamp.aHow, stamp.aInk], 0, stamps, STAMP_CAP);
      stamp.g.instanceCount = stamps;
      renderer.render(stampScene, stampCam);
      stamps = 0;
    }
    renderer.setRenderTarget(target); renderer.autoClear = auto;
  }
  const _clear = new THREE.Color();

  function followTrails() {
    const me = entity(state?.playerId), line = state?.player?.tether;
    if (me?.pos && me.vel && Math.hypot(me.vel.x, me.vel.z) > 235) {
      const t = trailFor('me', CANS.cyan, now + 0.1, 13);
      if (t) layTrail(t, me.pos.x, me.pos.z, 9, true);
    }
    if (line?.active) {
      const e = entity(line.targetId);
      if (e?.vel && Math.hypot(e.vel.x, e.vel.z) > 190 && /ship|drone|wreck|brood/.test(e.type)) trailFor(e.id, canFor(e), now + 0.2, Math.max(6, Math.min(24, fin(e.radius, 12) * 0.7)));
    }
    for (const t of trail) {
      if (t.id === null || t.id === 'me') { if (t.id && t.seen < now - 0.2) t.id = null; continue; }
      const e = entity(t.id);
      if (t.until < now || !e?.pos || e.alive === false) { t.id = null; continue; }
      if (Math.hypot(fin(e.vel?.x), fin(e.vel?.z)) > 90) layTrail(t, e.pos.x, e.pos.z, 14, false); else t.x = NaN;
    }
  }

  function update(dt, ctx) {
    const on = state?.mode === undefined || state.mode === 'flight', deckOn = ctx.active === true && !ctx.apron && !!ctx.hallCenter;
    if (on !== active) { active = on; root.visible = on; }
    if (deckOn !== floor) { floor = deckOn; deck.visible = deckOn; globMat.uniforms.uG.value = deckOn ? GRAVITY : 0; globMat.uniforms.uDrag.value = deckOn ? 0 : 1.9; globUntil = 0; clear(); }
    if (!on) return;
    chips = 0;
    now += dt > 0 ? Math.min(dt, 0.1) : 0;
    uNow.value = now;
    const o = ctx.frameOrigin, ox = fin(o?.x), oz = fin(o?.z);
    uOrigin.value.set(ox, 0, oz);
    if (floor) {
      centerX = fin(ctx.hallCenter.x); centerZ = fin(ctx.hallCenter.z); floorY = fin(ctx.floorY, floorY);
      if (!mural) setRoom(FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z);
      deck.position.set(centerX - ox, floorY + 0.08, centerZ - oz);
    }
    uFlash.value = state?.settings?.accessibility?.flashReduce || state?.settings?.video?.flashReduce ? 0.42 : 1;
    if (floor) followTrails();
    for (let i = land.n - 1; i >= 0; i--) {
      if (land.at[i] > now || stamps >= STAMP_CAP - 8) continue;
      const s = land.size[i];
      if (land.tag[i] >= 0) put(STAMP.tag, land.x[i], land.z[i], s, s, land.ang[i], land.tag[i], 1, land.ink[i]);
      else put(STAMP.splat, land.x[i], land.z[i], s * 4.6 + 3, s * 3.1 + 2, land.ang[i], rand() * 9, 1, land.ink[i]);
      const l = --land.n;
      if (l !== i) { land.at[i] = land.at[l]; land.x[i] = land.x[l]; land.z[i] = land.z[l]; land.size[i] = land.size[l]; land.ang[i] = land.ang[l]; land.tag[i] = land.tag[l]; land.ink[i] = land.ink[l]; }
    }
    if (floor) flushStamps();
    if (globNew) { publish([glob.aFrom, glob.aFly, glob.aInk], globFrom, Math.min(globNew, GLOB_CAP), GLOB_CAP); globNew = 0; }
    if (toonNew) { publish([toon.aAt, toon.aHow, toon.aInk], toonFrom, Math.min(toonNew, TOON_CAP), TOON_CAP); toonNew = 0; }
    globs.visible = now < globUntil; toons.visible = now < toonUntil;
  }

  function dispose() {
    unbindBus(); root.removeFromParent();
    for (const g of [stamp.g, deckGeo, glob.g, toon.g]) g.dispose();
    for (const m of [stampMat, deckMat, globMat, toonMat]) m.dispose();
    noise.dispose(); tags.dispose(); mural?.dispose();
  }

  return { root, update, bindBus, unbindBus, clear, dispose, burst, kill, put, tag, draw, throwGlob, onBurst,
    get mural() { return mural; }, deckMat, getCompileSubjects: () => [deck, globs, toons] };
}
