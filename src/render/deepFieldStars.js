// Region-shaped populations of genuinely distant stars, not clouds/rocks drawn as glow cards.
// One static, interleaved point buffer; one draw; no textures, lights, raymarch or frame uploads.
import * as THREE from 'three';
import { readWorldRasterSize } from './worldRaster.js';

// One entry per deep-field structure recipe (src/render/deepFieldStructureRecipes.js). Every
// authored recipe has a formation so no region's sky is silently dark: `core_trade_constellation`
// is the DEFAULT_STRUCTURE fallback and the core-class sectors, `galactic_spur` is the galactic
// band. Anchor/span are NDC at the shipping camera; parallax is the sky's slide per WU flown.
export const STELLAR_FORMATIONS = Object.freeze([
  Object.freeze({ recipe: 'helios_orbital_void', name: 'distant-edge-on-spiral', shape: 'spiral',
    anchor: [-0.49, 0.42], span: 0.53, tilt: -0.20, flatten: 0.28,
    cool: '#7698c9', warm: '#e9c796', intensity: 0.48, parallax: 0.012 }),
  Object.freeze({ recipe: 'belt_broken_dust_lane', name: 'amber-stellar-river', shape: 'stream',
    anchor: [-0.16, 0.52], span: 0.76, tilt: 0.13, flatten: 0.58,
    cool: '#b29c82', warm: '#eed0a0', intensity: 0.40, parallax: 0.016 }),
  Object.freeze({ recipe: 'fringe_tidal_filament', name: 'blue-flocculent-spiral', shape: 'spiral',
    anchor: [0.38, 0.47], span: 0.49, tilt: -0.42, flatten: 0.62,
    cool: '#709dcf', warm: '#ded1b4', intensity: 0.62, parallax: 0.010 }),
  Object.freeze({ recipe: 'anomaly_electromagnetic_scar', name: 'divided-stellar-stream', shape: 'fork',
    anchor: [-0.38, 0.44], span: 0.61, tilt: 0.42, flatten: 0.70,
    cool: '#668ac5', warm: '#abb9d9', intensity: 0.54, parallax: 0.014 }),
  // The trade core: a populous spiral seen nearly face-on, warm-white, opposite the flight corridor.
  Object.freeze({ recipe: 'core_trade_constellation', name: 'populous-core-spiral', shape: 'spiral',
    anchor: [0.46, 0.40], span: 0.50, tilt: 0.62, flatten: 0.84,
    cool: '#8ea4c9', warm: '#f1ddb6', intensity: 0.46, parallax: 0.011 }),
  // The galactic band: one wide, gently tilted stellar stream across the top of the glass.
  Object.freeze({ recipe: 'galactic_spur', name: 'wide-galactic-band', shape: 'stream',
    anchor: [0.04, 0.50], span: 0.88, tilt: -0.09, flatten: 0.52,
    cool: '#9db0d0', warm: '#e6d8bf', intensity: 0.44, parallax: 0.013 }),
  // Inside the Bolus: a short, low, flesh-warm stream. Not the face-on trade spiral.
  Object.freeze({ recipe: 'viscera_wet_throat', name: 'close-wet-throat', shape: 'stream',
    anchor: [0.02, -0.18], span: 0.28, tilt: 0.04, flatten: 0.22,
    cool: '#6a3040', warm: '#e0a090', intensity: 0.28, parallax: 0.009 }),
]);
const FAMILIES = STELLAR_FORMATIONS.length;
export const STELLAR_CAPACITY_PER_FORMATION = 8192;
const SKY_DEPTH = -160;
const WEIGHT_DARK = 1e-4;
const STELLAR_TIER_COUNTS = Object.freeze([8192, 4096, 2048]);
const PAINT_VERTICES_PER_FAMILY = 96 * 3;

// Static tier-specific family blocks address the original interleaved attributes. This lets a
// stable region draw its existing quality prefix without submitting six completely dark families.
function makeFormationIndices() {
  const length = STELLAR_TIER_COUNTS.reduce((sum, count) => sum + count * FAMILIES, 0);
  const IndexArray = STELLAR_CAPACITY_PER_FORMATION * FAMILIES <= 65536 ? Uint16Array : Uint32Array;
  const indices = new IndexArray(length);
  let at = 0;
  for (const count of STELLAR_TIER_COUNTS) {
    for (let family = 0; family < FAMILIES; family++) {
      for (let i = 0; i < count; i++) indices[at++] = i * FAMILIES + family;
    }
  }
  return indices;
}

export function stellarFormationIndex(recipeId) {
  return STELLAR_FORMATIONS.findIndex((entry) => entry.recipe === recipeId);
}

function randomStream(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Seeded stellar population sampling, not a noise texture or an animated density field.
// The explicit arm/stream trajectories own the large-scale form; individual stars fill them.
export function sampleStellarFormation(shape, random, out) {
  const a = Math.max(1e-7, random());
  const gaussian = Math.min(3, Math.sqrt(-2 * Math.log(a))) * Math.cos(2 * Math.PI * random());
  let x, y, radius;
  if (shape === 'spiral') {
    const family = random();
    if (family < 0.16) {
      radius = Math.min(0.40, -Math.log(Math.max(1e-7, random())) * 0.12);
      const angle = random() * Math.PI * 2;
      x = Math.cos(angle) * radius; y = Math.sin(angle) * radius * 0.86;
    } else {
      radius = Math.pow(random(), 1.10) * 0.97;
      const branch = random() < 0.5 ? 0 : Math.PI;
      // Two open, winding arms, with a small diffuse disk population between them.
      const angle = family < 0.73
        ? branch + 2.25 * Math.log(1 + radius * 5) + gaussian * (0.14 + radius * 0.24)
        : random() * Math.PI * 2;
      const breadth = (random() - 0.5) * 0.055;
      x = Math.cos(angle) * radius + breadth;
      y = Math.sin(angle) * radius + breadth * 0.6;
    }
  } else {
    const t = random();
    x = t * 2 - 1;
    const branch = random() < 0.66 ? 1 : -1;
    const envelope = Math.sin(Math.PI * t);
    y = shape === 'fork'
      ? branch * (0.06 + 0.32 * Math.pow(1 - t, 1.55)) + 0.10 * Math.sin(t * 4.5)
      : 0.15 * Math.sin(t * 5.2) + branch * 0.055 * envelope;
    y += gaussian * (0.025 + 0.037 * envelope);
    // Ends lose stars/radiance gradually; no shared rectangular or circular cut-off.
    radius = 0.35 + Math.abs(x) * 0.65;
  }
  out[0] = x; out[1] = y; out[2] = radius;
  return out;
}

// Per-family weight and phase live in float arrays indexed by the star's family attribute. Uniform
// arrays may be indexed dynamically in a vertex shader (GLSL ES 1.00 App. A and ES 3.00), so the
// family count is a data fact, not a vec4 ceiling.
const VERTEX = /* glsl */`
  #define SF_FAMILIES ${FAMILIES}
  attribute vec3 aStellarColor;
  attribute float aStellarSize;
  attribute float aStellarFamily;
  uniform float uWeights[SF_FAMILIES];
  uniform float uPhaseX[SF_FAMILIES];
  uniform float uPhaseZ[SF_FAMILIES];
  uniform vec2 uRootOffset;
  uniform float uPixelScale, uDensity;
  uniform float uTime;
  varying vec3 vColor;
  varying float vFlux;
  void main() {
    int family = int(aStellarFamily + 0.5);
    float weight = uWeights[family];
    vColor = aStellarColor;
    vFlux = 0.0;
    if (weight < 0.00001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
    // Subtle per-star flux flicker, hashed from the frozen raw position (the attribute is
    // pre-uRootOffset and only rewritten on a rebuild), so no extra attributes, uploads or
    // per-frame allocation. Periods 20-60 s at 1.8 percent amplitude keep the deep field a
    // steady painted identity - L3 owns the strong, fast twinkle. SF_STAR_FLICKER is compiled
    // out on the low/software tier (createFormationRecord) so the budget tiers pay neither the
    // ~10 vertex ALU ops nor the uTime dependency.
#ifdef SF_STAR_FLICKER
    vec3 sfHash = fract(vec3(position.x, position.z, aStellarFamily * 43.7) * 0.1031);
    sfHash += dot(sfHash, sfHash.yzx + 33.33);
    float sfSeed = fract((sfHash.x + sfHash.y) * sfHash.z);
    float sfFlicker = 1.0 + 0.018 * sin(uTime * (0.105 + sfSeed * 0.21) + sfSeed * 6.2831853);
#else
    float sfFlicker = 1.0;
#endif
    vec3 p = position;
    p.x += uRootOffset.x - uPhaseX[family];
    p.z += uRootOffset.y - uPhaseZ[family];
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float projected = aStellarSize * uPixelScale / max(1.0, -mv.z);
    gl_PointSize = clamp(projected * sqrt(uDensity), 0.8, 4.5);
    vFlux = weight * min(1.0, projected * projected) * sfFlicker;
  }
`;
const FRAGMENT = /* glsl */`
  precision highp float;
  varying vec3 vColor;
  varying float vFlux;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 >= 1.0 || vFlux < 0.00001) discard;
    // Tiny distant stars are the explicit sky-only point-sprite exception.
    float aperture = 1.0 - smoothstep(0.04, 1.0, r2);
    gl_FragColor = vec4(vColor, aperture * vFlux);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const sizeScratch = new THREE.Vector2();

// Unresolved stellar light joins the resolved stars into a painted formation. These bounded
// sky-depth discs share the stars' projection, parallax and crossfade; no screen-wide haze,
// texture bake, light, extra target, or animated noise. One combined mesh for all six regions.
const PAINT_VERTEX = /* glsl */`
  attribute vec2 aFormationUv;
  attribute float aStellarFamily;
  uniform float uWeights[${FAMILIES}];
  uniform float uPhaseX[${FAMILIES}];
  uniform float uPhaseZ[${FAMILIES}];
  uniform vec2 uRootOffset;
  varying vec2 vFormationUv;
  varying float vWeight;
  varying float vFamily;
  void main() {
    int f = int(aStellarFamily + 0.5);
    vWeight = uWeights[f]; vFamily = aStellarFamily;
    vFormationUv = aFormationUv;
    vec3 p = position;
    p.xz += uRootOffset - vec2(uPhaseX[f], uPhaseZ[f]);
    gl_Position = vWeight < 0.00001 ? vec4(2.0, 2.0, 2.0, 1.0)
      : projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const PAINT_FRAGMENT = /* glsl */`
  varying vec2 vFormationUv;
  varying float vWeight;
  varying float vFamily;
  void main() {
    vec2 p = vFormationUv;
    float r = length(p);
    float angle = atan(p.y, p.x);
    bool spiral = vFamily < 0.5 || abs(vFamily - 2.0) < 0.5 || abs(vFamily - 4.0) < 0.5;
    float curl = angle * 2.0 - 4.5 * log(1.0 + r * 5.0);
    float stroke = pow(0.5 + 0.5 * cos(curl), 5.0);
    float grain = 0.84 + 0.10 * sin(p.x * 31.0 + sin(p.y * 23.0))
      + 0.06 * sin(p.y * 57.0 + p.x * 19.0);
    float edge = 1.0 - smoothstep(0.60, 1.0, r);
    float nucleus = exp(-r * 17.0);
    float diskD = (p.y - 0.12 * sin(p.x * 4.0)) * 8.0;
    float disk = spiral ? (0.14 + stroke * 0.40) * exp(-r * 2.8)
      : exp(-diskD * diskD) * 0.36;
    // A broken ink-coloured lane crosses the light. Its asymmetry makes the disc a place,
    // not a radial glow. Broad value shoulders read as gouache at the shipping camera.
    float dust = smoothstep(0.02, 0.08, abs(p.y + 0.025 + 0.025 * sin(p.x * 13.0)));
    float pigment = (disk * mix(0.34, 1.0, dust) + nucleus * 0.85) * edge * grain;
    float painted = mix(pigment, floor(pigment * 16.0) / 16.0, 0.05);
    // These pigments are authored as display (sRGB) values, but the fragment writes into the linear
    // working space that the output transform then encodes: without this they were encoded twice
    // (washed, sticker-bright). pow 2.2 brings them to linear so the galaxy sits back as distant light.
    vec3 cold = pow(vec3(0.19, 0.34, 0.56), vec3(2.2));
    vec3 warm = pow(vec3(0.87, 0.62, 0.34), vec3(2.2));
    if (abs(vFamily - 1.0) < 0.5) cold = pow(vec3(0.38, 0.24, 0.16), vec3(2.2));
    // The divided stream (Cryo's sky, the anomaly sectors) is cold through its knot: an ice-white
    // core, never the shared amber nucleus, which read as a warm blob over the ice shelf.
    if (abs(vFamily - 3.0) < 0.5) {
      cold = pow(vec3(0.32, 0.24, 0.53), vec3(2.2));
      warm = pow(vec3(0.64, 0.74, 0.92), vec3(2.2));
    }
    vec3 colour = mix(cold, warm, smoothstep(0.15, 0.80, nucleus));
    float opacity = min(0.92, painted * vWeight * 2.2);
    if (opacity < 0.001) discard;
    gl_FragColor = vec4(colour, opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createPaintedFormation(uniforms) {
  const geometry = new THREE.BufferGeometry();
  const vertices = FAMILIES * PAINT_VERTICES_PER_FAMILY;
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  geometry.setAttribute('aFormationUv', new THREE.BufferAttribute(new Float32Array(vertices * 2), 2));
  geometry.setAttribute('aStellarFamily', new THREE.BufferAttribute(new Float32Array(vertices), 1));
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    name: 'SpaceFace_PaintedStellarLight', uniforms, vertexShader: PAINT_VERTEX,
    fragmentShader: PAINT_FRAGMENT, transparent: true, depthTest: true, depthWrite: false,
    side: THREE.DoubleSide, fog: false,
  }));
  mesh.name = 'DeepField_PaintedStellarLight';
  mesh.renderOrder = -84;
  mesh.frustumCulled = false;
  return mesh;
}

function retireFormation(record) {
  if (!record) return;
  if (record.points.parent) record.points.parent.remove(record.points);
  record.points.geometry.dispose();
  record.points.material.dispose();
  record.paint.removeFromParent();
  record.paint.geometry.dispose();
  record.paint.material.dispose();
}

/** What the placement depends on. Same signature → the existing buffers are exactly right. */
function placementSignature(background, camera, bufferHeight) {
  return [
    background.seed >>> 0, background.tierName || '', background.lowTier ? 1 : 0,
    camera.aspect.toFixed(5), camera.fov, Number(background.bgY) || 0, Number(background.H) || 0,
    bufferHeight,
  ].join('|');
}

function createFormationRecord(background) {
  const count = STELLAR_CAPACITY_PER_FORMATION * FAMILIES;
  const geometry = new THREE.BufferGeometry();
  const indices = makeFormationIndices();
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aStellarColor', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aStellarSize', new THREE.BufferAttribute(new Float32Array(count), 1));
  geometry.setAttribute('aStellarFamily', new THREE.BufferAttribute(new Float32Array(count), 1));
  const uniforms = {
    uWeights: { value: new Array(FAMILIES).fill(0) },
    uPhaseX: { value: new Array(FAMILIES).fill(0) },
    uPhaseZ: { value: new Array(FAMILIES).fill(0) },
    uRootOffset: { value: new THREE.Vector2() },
    uPixelScale: { value: 1 }, uDensity: { value: 1 },
    uTime: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'SpaceFace_ResolvedStellarFormation', vertexShader: VERTEX, fragmentShader: FRAGMENT,
    // Tier gate compiled in at record creation: genuine low-class hardware (software GL,
    // particleQuality low at boot) never compiles the flicker ALU. A later particleQuality or
    // lab force-tier flip refills this record in place without recompiling, so the define
    // freezes at the boot tier — the only flip paths run on hardware that can afford the term.
    defines: background.lowTier ? {} : { SF_STAR_FLICKER: 1 },
    uniforms, transparent: true, depthTest: true, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'DeepField_ResolvedStellarFormation';
  points.renderOrder = -85;
  points.frustumCulled = false;
  const record = {
    points, paint: createPaintedFormation(uniforms), family: -1, lastTime: null, activeStars: 0, attributeBytes: count * 8 * 4,
    paintAttributeBytes: FAMILIES * PAINT_VERTICES_PER_FAMILY * 6 * 4, indexBytes: indices.byteLength,
    signature: null, anchorX: 0, anchorZ: 0, phasePeriod: 4000, rebuilds: 0, refills: 0,
  };
  points.add(record.paint);
  function phase(value) {
    const period = record.phasePeriod;
    return ((value + period * 0.5) % period + period) % period - period * 0.5;
  }
  points.onBeforeRender = (renderer, scene, renderCamera) => {
    const next = stellarFormationIndex(background.deepFieldRecipe?.id);
    const now = Number(background.bgTime) || 0;
    uniforms.uTime.value = now;
    const dt = record.lastTime == null ? 0 : Math.max(0, Math.min(0.1, now - record.lastTime));
    const ease = record.lastTime == null ? 1 : 1 - Math.exp(-dt / 0.32);
    record.lastTime = now;
    record.family = next;
    const frameOrigin = background.state?.world?.frameOrigin;
    const globalX = renderCamera.position.x + (Number(frameOrigin?.x) || 0);
    const globalZ = renderCamera.position.z + (Number(frameOrigin?.z) || 0);
    const weights = uniforms.uWeights.value;
    const phaseX = uniforms.uPhaseX.value;
    const phaseZ = uniforms.uPhaseZ.value;
    let firstLit = FAMILIES, lastLit = -1;
    for (let i = 0; i < FAMILIES; i++) {
      const focus = Number.isFinite(background.arenaFocus) ? background.arenaFocus : 1;
      const target = i === next ? STELLAR_FORMATIONS[i].intensity * focus : 0;
      weights[i] += (target - weights[i]) * ease;
      if (weights[i] < WEIGHT_DARK) weights[i] = 0;
      else { firstLit = Math.min(firstLit, i); lastLit = i; }
      phaseX[i] = phase((globalX - record.anchorX) * STELLAR_FORMATIONS[i].parallax);
      phaseZ[i] = phase((globalZ - record.anchorZ) * STELLAR_FORMATIONS[i].parallax);
    }
    const perFamily = background.lowTier ? 2048 : background.tierName === 'mid' ? 4096 : 8192;
    // Include all still-visible crossfade families, including any dark gaps between them.
    // In steady state the span is one family; an unknown region still submits nothing.
    const litSpan = lastLit < 0 ? 0 : lastLit - firstLit + 1;
    const tierOffset = perFamily === 8192 ? 0 : perFamily === 4096
      ? 8192 * FAMILIES : (8192 + 4096) * FAMILIES;
    geometry.setDrawRange(litSpan ? tierOffset + firstLit * perFamily : 0, litSpan * perFamily);
    record.paint.geometry.setDrawRange(litSpan ? firstLit * PAINT_VERTICES_PER_FAMILY : 0,
      litSpan * PAINT_VERTICES_PER_FAMILY);
    record.activeStars = next < 0 ? 0 : perFamily;
    uniforms.uDensity.value = STELLAR_CAPACITY_PER_FORMATION / perFamily;
    uniforms.uRootOffset.value.set(renderCamera.position.x - background.group.position.x,
      renderCamera.position.z - background.group.position.z);
    readWorldRasterSize(renderer, sizeScratch);
    uniforms.uPixelScale.value = sizeScratch.y * renderCamera.projectionMatrix.elements[5] * 0.5;
  };
  return record;
}

// The arrays one fill writes: the live attributes, or a staging copy an idle-time refill swaps in.
function liveFormationTargets(record) {
  const geometry = record.points.geometry;
  const paint = record.paint.geometry.attributes;
  return {
    positions: geometry.getAttribute('position').array,
    colors: geometry.getAttribute('aStellarColor').array,
    sizes: geometry.getAttribute('aStellarSize').array,
    families: geometry.getAttribute('aStellarFamily').array,
    paintPosition: paint.position.array,
    paintUv: paint.aFormationUv.array,
    paintFamily: paint.aStellarFamily.array,
  };
}

function stagingFormationTargets(record) {
  const live = liveFormationTargets(record);
  const out = {};
  for (const key of Object.keys(live)) out[key] = new Float32Array(live[key].length);
  return out;
}

const FILL_YIELD_EVERY = 1024;

/**
 * The formation fill for this camera, as steps. Positions are relative to the camera. The one
 * synchronous fill runs it to completion; an idle-time refill runs it in slices. Same streams,
 * same order, same values either way.
 */
function* fillFormationSteps(out, background, camera, pixelScale) {
  const { positions, colors, sizes, families, paintPosition, paintUv, paintFamily } = out;
  const point = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const sample = [0, 0, 0];
  const depth = background.bgY + SKY_DEPTH;
  for (let family = 0; family < FAMILIES; family++) {
    const spec = STELLAR_FORMATIONS[family];
    const random = randomStream((background.seed ^ (0x193f17 * (family + 1))) >>> 0);
    const cool = new THREE.Color(spec.cool), warm = new THREE.Color(spec.warm);
    const ct = Math.cos(spec.tilt), st = Math.sin(spec.tilt);
    for (let i = 0; i < STELLAR_CAPACITY_PER_FORMATION; i++) {
      if (i > 0 && i % FILL_YIELD_EVERY === 0) yield;
      // Interleaving makes every low-quality prefix retain every regional population.
      const index = i * FAMILIES + family;
      sampleStellarFormation(spec.shape, random, sample);
      // A galaxy's central population is thicker than its disk. A single flattened nucleus
      // reads like a white needle; diffuse arms need width, not closed concentric point rings.
      const roundCore = spec.shape === 'spiral' ? Math.exp(-sample[2] * 11) : 0;
      const sx = sample[0], sy = sample[1] * (spec.flatten + (0.80 - spec.flatten) * roundCore);
      const nx = spec.anchor[0] + (sx * ct - sy * st) * spec.span;
      const ny = spec.anchor[1] + (sx * st + sy * ct) * spec.span * camera.aspect;
      point.set(nx, ny, 0.5).unproject(camera).sub(camera.position);
      const t = (depth - camera.position.y) / Math.min(-1e-5, point.y);
      point.multiplyScalar(t).add(camera.position);
      projected.copy(point).applyMatrix4(camera.matrixWorldInverse);
      positions[index * 3] = point.x - camera.position.x;
      positions[index * 3 + 1] = SKY_DEPTH;
      positions[index * 3 + 2] = point.z - camera.position.z;
      const central = Math.pow(Math.max(0, 1 - sample[2]), 3.2);
      const end = spec.shape === 'spiral' ? 1 - 0.75 * Math.pow(sample[2], 4)
        : Math.pow(Math.max(0, 1 - Math.abs(sample[0])), 0.45);
      const energy = (0.10 + random() * 0.27 + central * 0.06) * end;
      colors[index * 3] = (cool.r + (warm.r - cool.r) * central) * energy;
      colors[index * 3 + 1] = (cool.g + (warm.g - cool.g) * central) * energy;
      colors[index * 3 + 2] = (cool.b + (warm.b - cool.b) * central) * energy;
      sizes[index] = (0.75 + random() * 0.95) * Math.max(1, -projected.z) / Math.max(1, pixelScale);
      families[index] = family;
    }
    for (let segment = 0; segment < 96; segment++) {
      for (let corner = 0; corner < 3; corner++) {
        const angle = (segment + (corner === 2 ? 1 : 0)) / 96 * Math.PI * 2;
        const sx = corner === 0 ? 0 : Math.cos(angle);
        const sy = corner === 0 ? 0 : Math.sin(angle);
        const nx = spec.anchor[0] + (sx * ct - sy * spec.flatten * st) * spec.span;
        const ny = spec.anchor[1] + (sx * st + sy * spec.flatten * ct) * spec.span * camera.aspect;
        point.set(nx, ny, 0.5).unproject(camera).sub(camera.position);
        point.multiplyScalar((depth - camera.position.y) / Math.min(-1e-5, point.y)).add(camera.position);
        const index = (family * 96 + segment) * 3 + corner;
        paintPosition[index * 3] = point.x - camera.position.x;
        paintPosition[index * 3 + 1] = SKY_DEPTH - 0.2;
        paintPosition[index * 3 + 2] = point.z - camera.position.z;
        paintUv[index * 2] = sx;
        paintUv[index * 2 + 1] = sy;
        paintFamily[index] = family;
      }
    }
    yield;
  }
}

function runFillSteps(iter) {
  let step = iter.next();
  while (!step.done) step = iter.next();
}

function markFormationFilled(record, pixelScale) {
  const geometry = record.points.geometry;
  for (const name of ['position', 'aStellarColor', 'aStellarSize', 'aStellarFamily']) {
    geometry.getAttribute(name).needsUpdate = true;
  }
  record.points.material.uniforms.uPixelScale.value = pixelScale;
  for (const attribute of Object.values(record.paint.geometry.attributes)) attribute.needsUpdate = true;
}

/** Fill the record's buffers in place for this camera. Positions are relative to the camera. */
function fillFormation(record, background, camera, pixelScale) {
  runFillSteps(fillFormationSteps(liveFormationTargets(record), background, camera, pixelScale));
  markFormationFilled(record, pixelScale);
}

function formationAnchor(background, camera) {
  const origin = background.state?.world?.frameOrigin || {};
  // The coordinate bridge temporarily projects in global camera space during resize/sector work.
  const globalProjection = background._spaceBackgroundGlobalProjection === true;
  return {
    x: camera.position.x + (globalProjection ? 0 : Number(origin.x) || 0),
    z: camera.position.z + (globalProjection ? 0 : Number(origin.z) || 0),
  };
}

// HITCH-HUNT-2: idle-time refills. A resize or fullscreen at the title used to leave the formation
// stale until the next bake — the session's first sector entry, inside the launch press — which
// then reprojected 8 x 8192 stars synchronously (85-95 ms of that press). A placement change now
// refills into a staging copy in idle slices (<= 4 ms) and swaps it in whole when done; the bake
// finds the placement already current, or finishes only the remaining slices of a matching refill.
const REFILL_SLICE_MS = 4;
const refillNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? performance.now() : Date.now());

function currentPlacement(background) {
  const camera = background.camera;
  if (!camera?.isPerspectiveCamera || !background.renderer) return null;
  camera.updateMatrixWorld(true);
  readWorldRasterSize(background.renderer, sizeScratch);
  return { camera, bufferHeight: sizeScratch.y, signature: placementSignature(background, camera, sizeScratch.y) };
}

function commitRefill(record, background, job) {
  const live = liveFormationTargets(record);
  for (const key of Object.keys(live)) live[key].set(job.out[key]);
  record.anchorX = job.anchorX;
  record.anchorZ = job.anchorZ;
  record.phasePeriod = job.phasePeriod;
  markFormationFilled(record, job.pixelScale);
  record.signature = job.signature;
  record.refills += 1;
  record.pendingRefill = null;
  background.stellarFormation = record;
}

/** Start (or keep) an idle-time refill for the current placement. True while one is pending. */
export function scheduleDeepFieldStarsRefill(background) {
  const record = background && background.stellarFormation;
  if (!record || record.points.parent !== background.group) return false;
  const placement = currentPlacement(background);
  if (!placement) return false;
  if (record.signature === placement.signature) { record.pendingRefill = null; return false; }
  if (record.pendingRefill && record.pendingRefill.signature === placement.signature) return true;
  // The fill reads the camera at every step: refill against a snapshot so a camera that moves
  // between slices cannot mix two poses into one formation.
  const snapshot = placement.camera.clone();
  snapshot.updateMatrixWorld(true);
  const anchor = formationAnchor(background, snapshot);
  const out = stagingFormationTargets(record);
  const pixelScale = placement.bufferHeight * snapshot.projectionMatrix.elements[5] * 0.5;
  record.pendingRefill = {
    signature: placement.signature, out, pixelScale, anchorX: anchor.x, anchorZ: anchor.z,
    phasePeriod: Math.max(4000, (Number(background.H) || 0) * 80),
    iter: fillFormationSteps(out, background, snapshot, pixelScale), done: false, scheduled: false,
  };
  scheduleRefillSlice(background, record);
  return true;
}

/** Advance a pending refill for up to budgetMs; commits it when complete. True while work remains. */
export function pumpDeepFieldStarsRefill(background, budgetMs = REFILL_SLICE_MS) {
  const record = background && background.stellarFormation;
  const job = record && record.pendingRefill;
  if (!job) return false;
  const started = refillNow();
  while (!job.done) {
    if (job.iter.next().done) job.done = true;
    else if (refillNow() - started >= budgetMs) return true;
  }
  // Commit only if the placement is still the one this refill was made for.
  const placement = currentPlacement(background);
  if (placement && placement.signature === job.signature && record.points.parent === background.group) {
    commitRefill(record, background, job);
    return false;
  }
  record.pendingRefill = null;
  if (placement) scheduleDeepFieldStarsRefill(background);
  return !!record.pendingRefill;
}

function scheduleRefillSlice(background, record) {
  const job = record.pendingRefill;
  if (!job || job.scheduled) return;
  job.scheduled = true;
  const host = globalThis;
  const tick = (deadline) => {
    job.scheduled = false;
    if (record.pendingRefill !== job) return;
    let budget = REFILL_SLICE_MS;
    try {
      if (deadline && typeof deadline.timeRemaining === 'function') {
        budget = Math.max(1, Math.min(REFILL_SLICE_MS, deadline.timeRemaining() - 1));
      }
    } catch (_) { budget = REFILL_SLICE_MS; }
    if (pumpDeepFieldStarsRefill(background, budget) && record.pendingRefill) scheduleRefillSlice(background, record);
  };
  if (typeof host.requestIdleCallback === 'function') { host.requestIdleCallback(tick); return; }
  if (typeof host.setTimeout === 'function') {
    const timer = host.setTimeout(tick, 16);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return;
  }
  job.scheduled = false;
}

/**
 * Attach (or refresh) a resident, region-shaped stellar population on the existing background root.
 * A stellar formation fades between regional identities, but its star positions never morph.
 * This follows the actual render camera, independently of whether the game passes focus or eye
 * position to SpaceBackground.update. Galactic phase is reduced in JS doubles before upload.
 *
 * Rebuild contract: called from `_buildLayers` (first bake, sector bakes, every resize). When the
 * placement inputs are unchanged the call returns the existing record untouched. When they change
 * (aspect, tier, camera height) the same typed arrays and material are refilled in place — no
 * allocation, no shader recompile, and the crossfade weights survive — so a window drag cannot
 * feed the GC wall. Only a missing camera retires the layer.
 */
export function rebuildDeepFieldStars(background) {
  const previous = background.stellarFormation;
  const camera = background.camera;
  if (!camera?.isPerspectiveCamera) {
    retireFormation(previous);
    background.stellarFormation = null;
    return null;
  }
  camera.updateMatrixWorld(true);
  readWorldRasterSize(background.renderer, sizeScratch);
  const bufferHeight = sizeScratch.y;
  const signature = placementSignature(background, camera, bufferHeight);
  const reusable = !!previous && previous.points.parent === background.group;
  if (reusable && previous.signature === signature) {
    previous.pendingRefill = null;
    return previous;
  }
  // HITCH-HUNT-2: an idle-time refill for exactly this placement is finished (its remaining
  // slices only) and swapped in, instead of refilling the whole formation inside this bake.
  if (reusable && previous.pendingRefill && previous.pendingRefill.signature === signature) {
    const job = previous.pendingRefill;
    if (!job.done) { runFillSteps(job.iter); job.done = true; }
    commitRefill(previous, background, job);
    return previous;
  }
  if (previous) previous.pendingRefill = null;
  const record = reusable ? previous : createFormationRecord(background);
  if (!reusable) {
    retireFormation(previous);
    background.group.add(record.points);
    record.rebuilds += 1;
  } else {
    record.refills += 1;
  }
  const anchor = formationAnchor(background, camera);
  record.anchorX = anchor.x;
  record.anchorZ = anchor.z;
  record.phasePeriod = Math.max(4000, (Number(background.H) || 0) * 80);
  const pixelScale = bufferHeight * camera.projectionMatrix.elements[5] * 0.5;
  fillFormation(record, background, camera, pixelScale);
  record.signature = signature;
  background.stellarFormation = record;
  return record;
}
