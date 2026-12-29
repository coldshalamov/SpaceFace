// The launch totem's picture (sim: systems/launchTotem.js). A machined post with a gear crown and a column of
// white light standing on it, bolted to a scorched plate as wide as the spin's reach. While a pilot is on it the
// post sinks into the floor, the plate's teeth light one by one, a comet runs round the rim until it is one
// smooth ring, light climbs the Rope into his ship, and the grains of his pointer line up into the way he will go.
//
// Reads state.player.launchTotem and which posts are dark: runLaunchDark, and launchTotem:dark, which arrives
// first. Four programs, all built once and listed for the loading table by createLaunchTotemPrewarmGroup.

import * as THREE from 'three';
import { runLaunchDark } from '../../core/runState.js';
import { LAUNCH_TOTEM } from '../../data/launchTotems.js';
import { mergeCompatibleGeometries } from '../geometryMerge.js';
import { canonicalizeObjectSurfaceProgramKeys, installIllustratedSurface } from '../illustratedSurface.js';
import { presentedAnchorXZ } from '../presentedAnchor.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from '../sharedMaterialRoles.js';

const TAU = Math.PI * 2;
const FLOOR_Y = -24, CROWN_Y = FLOOR_Y + LAUNCH_TOTEM.height, SINK = LAUNCH_TOTEM.height - 5;
const PLATE = LAUNCH_TOTEM.sweep + 6;
/** The ring he will come down in is as wide as the lane he clears. */
const LAND = LAUNCH_TOTEM.lane * 1.05;
const POINTS = 48;
const STREAK_S = 0.55;

const posts = new Map();   // entity id -> { root, axle, spot, totem, lit, sink, plate, beam, motes }
let shared = null, fx = null, boundBus = null, unsubs = [], clock = 0;
const at = { x: 0, z: 0 };

const COMMON = `
  uniform float uClock, uGain, uCalm;
  vec3 rainbow(float h) { return .5 + .5 * cos(6.2832 * (h + vec3(0., .33, .67))); }
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

function glowMaterial(name, vertexShader, fragment, uniforms, extra = {}) {
  const material = new THREE.ShaderMaterial({
    name, vertexShader, fragmentShader: COMMON + fragment,
    uniforms: { uClock: { value: 0 }, uGain: { value: 1 }, uCalm: { value: 0 }, ...uniforms },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false, ...extra,
  });
  material.forceSinglePass = true;
  return material;
}

/** White in the middle, every colour at the rim. `uMode` 1 is the loose grains round it. */
const beamMaterial = mode => glowMaterial('SF_Launch_Beam', `
  varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 view = modelViewMatrix * vec4(position, 1.);
    // Seen square on, whatever the camera's tilt: only what is across the column counts.
    vec3 axis = normalize(normalMatrix * vec3(0., 1., 0.)), eye = -view.xyz;
    vN = normalize(normalMatrix * normal); vV = eye - axis * dot(eye, axis);
    gl_Position = projectionMatrix * view;
  }`, `
  uniform float uMode; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  void main() {
    float face = abs(dot(normalize(vN), normalize(vV)));
    float up = 1. - vUv.y;
    vec3 col;
    if (uMode < .5) {
      float rim = (1.0 - smoothstep(.3, .62, face)) * smoothstep(0., .22, face);
      col = vec3(1.) * smoothstep(.35, .8, face) * 1.7 + rainbow(vUv.y * 1.1 - uClock * .16 + vN.x * .2) * rim * 1.3;
      col *= .35 + .65 * pow(up, .8);
      col *= smoothstep(0., .35, up);
    } else {
      vec2 g = vec2(vUv.x * 26., vUv.y * 15. - uClock * .9);
      vec2 cell = floor(g), f = fract(g) - .5;
      float h = hash(cell);
      float dot_ = (1.0 - smoothstep(.04, .17, length(f + vec2(hash(cell + 7.) - .5, hash(cell + 3.) - .5) * .6))) * step(.62, h);
      col = mix(vec3(1.), rainbow(h * 7. + uClock * .1), .75) * dot_ * smoothstep(0., .5, up) * 1.6;
    }
    gl_FragColor = vec4(col * uGain, 1.);
    #include <colorspace_fragment>
  }`, { uMode: { value: mode } }, { side: THREE.FrontSide });

/** The floor: burnt black out to the reach, and what is lit on it. Premultiplied, so that it can do both. */
const plateMaterial = () => glowMaterial('SF_Launch_Plate', `
  varying vec2 vP; void main() { vP = position.xz * 2.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
  uniform float uSpin, uAngle, uWay, uSmooth, uCharge; varying vec2 vP;
  void main() {
    vec2 p = vP * ${PLATE.toFixed(1)};
    float r = length(p), a = atan(p.y, p.x), turn = a / 6.2832 + .5;
    float ragged = ${LAUNCH_TOTEM.sweep.toFixed(1)} + 5. * (noise(vec2(a * 7., 1.)) - .5) + 3. * (noise(vec2(a * 23., 4.)) - .5);
    float inside = smoothstep(ragged + 1.5, ragged - 3., r);
    // Scorch: streaks thrown outward, and the grooves of everything that ever went round it.
    float streak = noise(vec2(a * 16., r * .05)) * .6 + noise(vec2(a * 46., r * .09)) * .4;
    float burn = inside * (.42 + .4 * smoothstep(.35, .8, streak)) * smoothstep(16., 30., r) + inside * .25;
    float groove = smoothstep(.72, .95, noise(vec2(r * 1.7 + cos(a + r * .02) * .9, sin(a) * 1.1 + 5.))) * inside * smoothstep(24., 34., r);
    vec3 col = vec3(.16, .17, .2) * groove;
    // Teeth let into the floor. They light one after another as he winds up.
    float n = 36., tooth = fract(turn * n), id = floor(turn * n) / n;
    float gear = smoothstep(.12, .2, tooth) * (1.0 - smoothstep(.8, .88, tooth)) * smoothstep(42., 42.8, r) * (1.0 - smoothstep(49.2, 50., r));
    float on = step(id, uCharge) * step(.001, uCharge);
    col += gear * mix(vec3(.05, .055, .065) + .10 * uGain, mix(vec3(1.), rainbow(id + uClock * .12), .45) * 1.7, on);
    burn = max(burn, gear * .8);
    // Its own light on the floor, white with the colours at the edge.
    col += uGain * (vec3(1.) * exp(-r * .075) * .55 + rainbow(r * .03 - uClock * .16) * (1.0 - smoothstep(3., 12., abs(r - 30.))) * .1);
    // Him going round: a comet, then one ring.
    float behind = fract((uAngle - a) * uWay / 6.2832);
    float comet = pow(1. - behind, 3.) * 1.9;
    float band = (1.0 - smoothstep(.5, 4.5, abs(r - 56.))) + .35 * (1.0 - smoothstep(0., 16., abs(r - 54.)));
    vec3 tint = mix(vec3(1.), rainbow(turn + uClock * .2), .35 + .3 * smoothstep(1., 4., abs(r - 56.)));
    col *= smoothstep(${PLATE.toFixed(1)}, ${(PLATE - 4).toFixed(1)}, r);
    col += smoothstep(${PLATE.toFixed(1)}, ${(PLATE - 7).toFixed(1)}, r) * uSpin * band * tint * mix(comet, 1.15, uSmooth) * (1. - .35 * uCalm);
    gl_FragColor = vec4(col, clamp(burn, 0., .88));
    #include <colorspace_fragment>
  }`, { uSpin: { value: 0 }, uAngle: { value: 0 }, uWay: { value: 1 }, uSmooth: { value: 0 }, uCharge: { value: 0 } },
{ blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });

/** Light along a line: 0 up the Rope, 1 the grains of the arrow, 2 the streak behind a shot. */
const ribbonMaterial = mode => glowMaterial('SF_Launch_Ribbon', `
  attribute vec3 aRib; varying vec3 vRib;
  void main() { vRib = aRib; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
  uniform float uMode; varying vec3 vRib;
  void main() {
    float u = vRib.x, v = abs(vRib.y), k = vRib.z;
    vec3 edge = rainbow(u * .004 - uClock * .25 + vRib.y * .12);
    vec3 col;
    if (uMode < .5) {
      float pulse = pow(.5 + .5 * sin(u * .16 - uClock * 21.), 5.);
      col = vec3(1.) * (1.0 - smoothstep(0., .45, v)) * (.5 + 1.5 * pulse) + edge * (1.0 - smoothstep(.3, 1., v)) * (.18 + .5 * pulse);
    } else if (uMode < 1.5) {
      // Chevrons made of grains, marching the way he will go.
      float s = u + v * 18. - uClock * 95., c = fract(s / 26.);
      float mark = smoothstep(0., .08, c) * (1.0 - smoothstep(.3, .42, c)) * (1.0 - smoothstep(.94, 1., v)) * smoothstep(.06, .14, v);
      vec2 g = vec2(u * .28, vRib.y * 5.), cell = floor(g);
      float grain = .1 + 1.2 * (1.0 - smoothstep(.22, .62, length(fract(g) - .5))) * (.45 + .55 * step(.35, hash(cell)));
      col = mix(vec3(1.), edge, smoothstep(.4, 1., v)) * mark * grain * 1.5;
      col *= smoothstep(0., 40., u) * k;
    } else {
      float w = v / max(.05, k);
      col = (vec3(1.) * (1.0 - smoothstep(0., .5, w)) * 1.7 + edge * (1.0 - smoothstep(.35, 1., w)) * 1.1) * k * k;
      col *= .75 + .25 * noise(vec2(u * .06, vRib.y * 5.));
    }
    gl_FragColor = vec4(col * uGain, 1.);
    #include <colorspace_fragment>
  }`, { uMode: { value: mode } });

/** Round the ship: 0 electricity off the hull, 1 the ring where he will come down. */
const auraMaterial = mode => glowMaterial('SF_Launch_Aura', `
  varying vec2 vP; void main() { vP = position.xz * 2.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
  uniform float uMode, uCharge; varying vec2 vP;
  void main() {
    float r = length(vP), a = atan(vP.y, vP.x);
    if (r > 1.) discard;
    vec3 col = vec3(0.);
    if (uMode < .5) {
      float t = uClock * mix(2.4, 1., uCalm);
      for (float i = 0.; i < 5.; i++) {
        float along = a + i * 1.2566 + sin(t * .7 + i * 2.1) * .7;
        along = atan(sin(along), cos(along));
        float path = .34 + .11 * i / 5. + .32 * (noise(vec2(along * 4. + i * 9., t + i * 4.)) - .5) + .16 * (abs(fract(along * 3.1 + noise(vec2(along * 3., t)) + i * .3) - .5) - .25);
        float reach = smoothstep(.35 + .75 * uCharge, 0., abs(along));
        float d = abs(r - path * (1. + .5 * uCharge));
        col += (vec3(1.) * (1.0 - smoothstep(.0, .022, d)) * 1.7 + rainbow(i * .2 + along * .3 + uClock * .2) * (1.0 - smoothstep(0., .11, d)) * .4) * reach;
      }
      col += vec3(.75, .85, 1.) * exp(-r * r * 9.) * .22 * uCharge;
      col *= (1.0 - smoothstep(.7, 1., r));
    } else {
      float n = 24., tooth = fract((a + uClock * .8) / 6.2832 * n);
      float gear = smoothstep(.15, .25, tooth) * (1.0 - smoothstep(.75, .85, tooth)) * smoothstep(.80, .82, r) * (1.0 - smoothstep(.93, .95, r));
      col = mix(vec3(1.), rainbow(a / 6.2832 + uClock * .15), .6) * (gear + (1.0 - smoothstep(0., .03, abs(r - .76))) + .04 * (1.0 - smoothstep(.2, .76, r))) * 1.1;
    }
    gl_FragColor = vec4(col * uGain, 1.);
    #include <colorspace_fragment>
  }`, { uMode: { value: mode }, uCharge: { value: 0 } });

const flat = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

function ribbonGeometry() {
  const g = new THREE.BufferGeometry(), index = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aRib', new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  for (let i = 0; i < POINTS - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  g.setIndex(index);
  g.setDrawRange(0, 3);
  return g;
}

/** `line` is [x, z, k, ...] in the drawn frame; `width` is half of it, narrowed by k where the shader does so. */
function layRibbon(mesh, line, y, width) {
  const n = Math.min(POINTS, line.length / 3), { position, aRib } = mesh.geometry.attributes;
  let u = 0;
  for (let i = 0; i < n; i++) {
    const p = i * 3, a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3;
    let tx = line[b] - line[a], tz = line[b + 1] - line[a + 1];
    const d = Math.hypot(tx, tz) || 1;
    tx /= d; tz /= d;
    if (i) u += Math.hypot(line[p] - line[p - 3], line[p + 1] - line[p - 2]);
    for (let side = 0; side < 2; side++) {
      const s = side ? 1 : -1;
      position.setXYZ(i * 2 + side, line[p] - tz * width * s, y, line[p + 1] + tx * width * s);
      aRib.setXYZ(i * 2 + side, u, s, line[p + 2]);
    }
  }
  position.needsUpdate = aRib.needsUpdate = true;
  mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
  mesh.visible = n > 1;
}

// ---- the post ----

function steel(color, roughness, metalness) {
  const material = stampSharedMaterialRole(new THREE.MeshStandardMaterial({ color, roughness, metalness }), SHARED_MATERIAL_ROLE.HULL);
  installIllustratedSurface(material);
  material.dispose = () => {};
  return material;
}

const place = (g, x, y, z, ry = 0, rz = 0) => g.rotateZ(rz).rotateY(ry).translate(x, y, z);
const ring = (n, make) => Array.from({ length: n }, (_, i) => make(i / n * TAU, i));
const merged = list => { const g = mergeCompatibleGeometries(list); g.dispose = () => {}; return g; };
const drum = (top, bottom, height, y, sides = 28) => new THREE.CylinderGeometry(top, bottom, height, sides, 1).translate(0, y, 0);
const block = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const out = (g, r, y, angle) => place(g, Math.cos(angle) * r, y, -Math.sin(angle) * r, angle);

function resources() {
  if (shared) return shared;
  const F = FLOOR_Y;
  const base = {
    dark: merged([drum(23, 24.5, 4, F + 2, 32), drum(13, 21, 2.4, F + 5.2, 32),
      ...ring(4, a => out(block(9, 11, 3), 13.5, F + 9, a + 0.4))]),
    trim: merged([...ring(8, a => out(new THREE.CylinderGeometry(2, 2, 2.6, 6), 20.5, F + 5, a)),
      ...ring(4, a => out(new THREE.CylinderGeometry(1.3, 1.3, 4.4, 8).rotateX(Math.PI / 2), 14.5, F + 10, a + 0.4))]),
    hazard: merged(ring(4, a => out(block(2.2, 3.4, 11), 23, F + 2.2, a + 0.4 + TAU / 8))),
  };
  const winding = (y, height, turns, r) => Array.from({ length: turns }, (_, i) => (
    new THREE.TorusGeometry(r, height / turns * 0.52, 6, 28).rotateX(Math.PI / 2).translate(0, y + (i + 0.5) * height / turns, 0)));
  const totem = {
    dark: merged([drum(9.6, 10.4, 30, F + 19), drum(12, 11, 5, CROWN_Y - 3.5, 32),
      ...ring(12, a => out(block(4.6, 6.4, 3.4), 12.4, CROWN_Y - 3.2, a))]),
    trim: merged([drum(9, 9, 1.4, CROWN_Y - 0.5), ...winding(F + 17, 10, 7, 10.2)]),
    hazard: merged(ring(3, a => out(block(0.8, 5, 6), 10.1, F + 13, a))),
  };
  // Nobody's idea of a machine: the same casting with its top sheared off and the rope worn into it.
  const old = {
    dark: merged([drum(9.4, 10.6, 24, F + 16), drum(11.4, 10, 4, F + 29, 18), drum(5, 10.4, 3, F + 32.4, 9)]),
    trim: merged(winding(F + 16.5, 8, 4, 9.1)),
    hazard: merged(ring(3, a => out(block(0.8, 4, 5), 10.2, F + 10, a))),
  };
  const beam = new THREE.CylinderGeometry(5, 7, 120, 32, 1, true).translate(0, 60, 0);
  const geo = { base, totem, old, beam, flat: flat() };
  beam.dispose = geo.flat.dispose = () => {};
  shared = { geo,
    lit: { dark: steel(0x34383d, 0.6, 0.72), trim: steel(0xb9c2ca, 0.26, 0.94), hazard: steel(0xd39a1c, 0.62, 0.25) },
    worn: { dark: steel(0x4a3b32, 0.82, 0.5), trim: steel(0x8d8f90, 0.4, 0.85), hazard: steel(0x8a6a24, 0.8, 0.2) } };
  return shared;
}

export function buildLaunchPostVisual(entity) {
  posts.get(entity.id)?.root.userData.disposeOwned();
  const s = resources(), totem = entity.data.launchPost === 'totem';
  const root = new THREE.Group(), axle = new THREE.Group(), made = [];
  root.name = totem ? 'LaunchTotem' : 'SwingPost';
  const steelwork = (parent, parts, finish) => {
    for (const part of Object.keys(parts)) {
      const mesh = new THREE.Mesh(parts[part], finish[part]);
      mesh.name = `launch-post-${part}`;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.borrowedGeometryMaterial = true;
      parent.add(mesh);
    }
  };
  steelwork(root, s.geo.base, totem ? s.lit : s.worn);
  steelwork(axle, totem ? s.geo.totem : s.geo.old, totem ? s.lit : s.worn);
  root.add(axle);
  const light = (geometry, material, order) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    mesh.userData.borrowedGeometryMaterial = true;
    made.push(material);
    root.add(mesh);
    return mesh;
  };
  let plate = null, beam = null, motes = null;
  if (totem) {
    plate = light(s.geo.flat, plateMaterial(), 1);
    plate.position.y = FLOOR_Y + 0.6;
    plate.scale.set(PLATE * 2, 1, PLATE * 2);
    beam = light(s.geo.beam, beamMaterial(0), 6);
    motes = light(s.geo.beam, beamMaterial(1), 6);
    beam.position.y = motes.position.y = CROWN_Y;
    motes.scale.set(2.1, 0.9, 2.1);
  }
  root.userData.kind = 'prop';
  // Camera queries also run without the entity. Keep the beam and plate
  // out of the post's horizontal interaction footprint.
  root.userData.launchPost = entity.data.launchPost;
  root.userData.generatedVisualProducer = 'visual-factory-procedural';
  const post = { root, axle, plate, beam, motes, totem, spot: entity.data.launchSpot, lit: 1, sink: 0, spin: 0, darkUntil: 0 };
  let gone = false;
  root.userData.disposeOwned = () => {
    if (gone) return;
    gone = true;
    for (const material of made) material.dispose();
    if (posts.get(entity.id) === post) posts.delete(entity.id);
  };
  canonicalizeObjectSurfaceProgramKeys(root);
  posts.set(entity.id, post);
  return root;
}

// ---- what is drawn round the pilot ----

function ensureFx(scene) {
  if (fx?.root.parent === scene) return fx;
  if (!fx) {
    const root = new THREE.Group();
    root.name = 'SF_LaunchTotem_FX';
    const add = (geometry, material, order) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = order; mesh.frustumCulled = false; mesh.visible = false;
      root.add(mesh);
      return mesh;
    };
    fx = { root, rope: add(ribbonGeometry(), ribbonMaterial(0), 7), arrow: add(ribbonGeometry(), ribbonMaterial(1), 5),
      streak: add(ribbonGeometry(), ribbonMaterial(2), 6), aura: add(flat(), auraMaterial(0), 8), land: add(flat(), auraMaterial(1), 5),
      trail: [], auraGain: 0, path: null };
  }
  scene.add(fx.root);
  return fx;
}

function bind(bus) {
  if (!bus || bus === boundBus) return;
  for (const off of unsubs) if (typeof off === 'function') off();
  boundBus = bus;
  const clear = () => { if (fx) { fx.trail.length = 0; fx.auraGain = 0; } };
  unsubs = [bus.on('game:started', clear), bus.on('save:loaded', clear), bus.on('sector:exit', clear),
    bus.on('launchTotem:dark', p => { const post = posts.get(p?.entityId); if (post) post.darkUntil = p.until; })];
}

const inScene = (node, scene) => { for (let o = node; o; o = o.parent) if (o === scene) return true; return false; };
const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-dt * rate));

/** The path the sim walked, cut into short lengths so that the grains keep their size. */
function arrowLine(path, x, z, origin, line) {
  line.length = 0;
  let fromX = x, fromZ = z, total = 0;
  for (let i = 2; i < path.length; i += 2) total += Math.hypot(path[i] - path[i - 2], path[i + 1] - path[i - 1]);
  const step = Math.max(14, total / (POINTS - 6));
  for (let i = 2; i < path.length && line.length < (POINTS - 2) * 3; i += 2) {
    const dx = path[i] - fromX, dz = path[i + 1] - fromZ, d = Math.hypot(dx, dz), n = Math.max(1, Math.round(d / step));
    for (let j = line.length ? 1 : 0; j <= n && line.length < POINTS * 3; j++) {
      line.push(fromX + dx * j / n - origin.x, fromZ + dz * j / n - origin.z, 1);
    }
    fromX = path[i]; fromZ = path[i + 1];
  }
  return line;
}

const line = [], HOME = { x: 0, z: 0 };

/** Once per drawn frame, from the renderer's world pass. Free when the room has no posts. */
export function updateLaunchTotemVisuals(host, simNow, dt, a11y) {
  if (!host?.scene || (!posts.size && !fx?.root.parent)) return;
  if (!posts.size) { host.scene.remove(fx.root); fx.trail.length = 0; return; }
  bind(host.bus);
  const step = Math.min(0.1, Math.max(0, Number(dt) || 0));
  const now = Number.isFinite(simNow) ? simNow : clock + step;
  clock = now;
  const state = host.state, ride = state.player?.launchTotem || null;
  const calm = a11y?.reducedMotion || a11y?.reducedFlash ? 1 : 0;
  // A calm picture keeps every shape and stops them running.
  const t = calm ? now * 0.25 : now;
  for (const [id, post] of posts) {
    if (!inScene(post.root, host.scene)) { if (post.seen) post.root.userData.disposeOwned(); continue; }
    post.seen = true;
    if (!post.totem) continue;
    const on = ride?.id === id, spinning = on && ride.phase === 'spin';
    const out = post.darkUntil > now && post.darkUntil - now <= LAUNCH_TOTEM.darkS + 1
      || runLaunchDark(state.run, post.spot, now, LAUNCH_TOTEM.darkS) > 0;
    post.lit = ease(post.lit, out ? 0 : 1, out ? 14 : 7, step);
    post.sink = ease(post.sink, on ? 1 : 0, on ? 16 : 5, step);
    post.spin = ease(post.spin, spinning ? 1 : 0, spinning ? 10 : 14, step);
    post.axle.position.y = -SINK * post.sink;
    const breathe = calm ? 1 : 0.94 + 0.06 * Math.sin(now * 2.1);
    const light = post.lit * breathe;
    post.beam.position.y = post.motes.position.y = CROWN_Y - SINK * post.sink;
    // The light goes out of the column and into him, and he can see past it.
    const left = 1 - (spinning ? 0.8 * ride.charge : 0), wide = 0.3 + 0.7 * left;
    post.beam.scale.set(wide, 1, wide);
    for (const [mesh, gain] of [[post.beam, 1], [post.motes, 0.9]]) {
      mesh.material.uniforms.uClock.value = t;
      mesh.material.uniforms.uGain.value = light * gain * left;
      mesh.visible = light > 0.01;
    }
    const u = post.plate.material.uniforms;
    u.uClock.value = t; u.uGain.value = light; u.uCalm.value = calm; u.uSpin.value = post.spin;
    if (spinning) {
      u.uAngle.value = ride.angle; u.uWay.value = ride.way; u.uCharge.value = ride.charge;
      u.uSmooth.value = calm || Math.min(1, Math.max(0, (ride.turns - 1.2) / 0.9));
    } else u.uCharge.value *= Math.exp(-step * 6);
  }
  const f = ensureFx(host.scene), origin = host._frameMembrane?.origin || HOME;
  const pilot = state.entities.get(state.playerId);
  if (!pilot?.pos) { f.root.visible = false; return; }
  f.root.visible = true;
  presentedAnchorXZ(pilot, 1, at, -1, state);
  const x = at.x - origin.x, z = at.z - origin.z, charge = ride?.charge || 0, spinning = ride?.phase === 'spin';
  for (const mesh of [f.rope, f.arrow, f.streak, f.aura, f.land]) {
    mesh.material.uniforms.uClock.value = t;
    mesh.material.uniforms.uCalm.value = calm;
  }
  f.rope.visible = f.arrow.visible = f.land.visible = false;
  if (spinning) {
    const px = ride.x - origin.x, pz = ride.z - origin.z;
    line.length = 0;
    for (let i = 0; i < 12; i++) line.push(px + (x - px) * i / 11, pz + (z - pz) * i / 11, 1);
    layRibbon(f.rope, line, 3, 5);
    f.rope.material.uniforms.uGain.value = 0.45 + 0.75 * charge;
    if (ride.path) {
      arrowLine(ride.path, at.x, at.z, origin, line);
      layRibbon(f.arrow, line, 5, 18);
      const end = line.length - 3, gain = 0.35 + 0.65 * charge;
      f.arrow.material.uniforms.uGain.value = gain;
      f.land.visible = true;
      f.land.position.set(line[end], 5, line[end + 1]);
      f.land.scale.set(LAND * 2, 1, LAND * 2);
      f.land.material.uniforms.uGain.value = gain;
    }
  }
  f.auraGain = ease(f.auraGain, ride ? 0.35 + 0.65 * charge : 0, ride ? 9 : 5, step);
  f.aura.visible = f.auraGain > 0.01;
  f.aura.position.set(x, 9, z);
  const span = (pilot.radius || 10) * 6.5;
  f.aura.scale.set(span, 1, span);
  f.aura.material.uniforms.uGain.value = f.auraGain;
  f.aura.material.uniforms.uCharge.value = f.auraGain;
  // The streak: where he has just been, from the post on.
  if (ride?.phase === 'shot') {
    if (!f.trail.length) f.trail.push({ x: ride.x, z: ride.z, at: now });
    const last = f.trail[f.trail.length - 1];
    if (Math.hypot(at.x - last.x, at.z - last.z) > 12) f.trail.push({ x: at.x, z: at.z, at: now });
  }
  while (f.trail.length && (now - f.trail[0].at > STREAK_S || now < f.trail[0].at)) f.trail.shift();
  line.length = 0;
  const skip = Math.max(0, f.trail.length - POINTS + 1);
  for (let i = skip; i < f.trail.length; i++) {
    const p = f.trail[i];
    line.push(p.x - origin.x, p.z - origin.z, Math.max(0.02, 1 - (now - p.at) / STREAK_S));
  }
  if (ride?.phase === 'shot' && line.length) line.push(x, z, 1);
  f.streak.material.uniforms.uGain.value = 1.1;
  layRibbon(f.streak, line, 2, 21);
}

/**
 * Winding up, the pilot's hull is drawn going round as fast as the light does. The body itself turns the
 * same way, but the solver lets no hull past one turn a second.
 */
export function spinLaunchedHull(mesh, pilot, ride, calm) {
  if (ride?.phase !== 'spin' || calm) return;
  const rot = Number(pilot.rot) || 0;
  const off = ride.angle + ride.way * Math.PI / 2 - rot;
  const turn = Math.atan2(Math.sin(off), Math.cos(off));
  mesh.rotation.y = -(rot + turn * Math.min(1, ride.charge * 4));
}

/** Take the drawing of the launch posts off the visual factory. */
export function installLaunchTotemVisuals(factory) {
  if (typeof factory?.build !== 'function') return;
  const inner = factory.build.bind(factory);
  factory.build = entity => (entity?.data?.launchPost ? buildLaunchPostVisual(entity) : inner(entity));
}

/** Its programs, for the loading table: the first totem arrives in the break before round seven. */
export function createLaunchTotemPrewarmGroup() {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_LaunchTotem';
  const ribbon = ribbonGeometry();
  group.add(new THREE.Mesh(resources().geo.beam, beamMaterial(0)), new THREE.Mesh(flat(), plateMaterial()),
    new THREE.Mesh(ribbon, ribbonMaterial(0)), new THREE.Mesh(flat(), auraMaterial(0)));
  for (const mesh of group.children) {
    mesh.frustumCulled = false;
    mesh.userData.precompileBorrowedResources = true;
  }
  return group;
}
