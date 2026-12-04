// Zero-g space-arena visual kit — the shared A-list pieces both open-space levels mount.
//
// Presentation only: no collisions, no sim writes, no runtime THREE.PointLight mutations, no
// `RingGeometry`/`TorusGeometry` (owner ruling: no rings around anything). Every builder is
// deterministic, honours motionReduce/flashReduce, and registers its shader/material variants in
// `createSpaceArenaPrecompileGroup()` so the first live frame never compiles on glass (R27).
//
// The kit is deliberately declarative: a level file says where the planet, singularity, plume,
// gates and buoys are; `lagrangeSet.js` / `cryoSet.js` hand those numbers here.

import * as THREE from 'three';
import { PLANET_COLORS } from '../planetFactory.js';
import { sharedSimpleBoxGeometry, buildInstancedBlocks } from './stageDeckUtils.js';

const TAU = Math.PI * 2;
const PLANET_SURFACES = Object.freeze({
  ice: 'assets/ships/release/surfaces/planet-detail/arena-ice.webp',
  scorched: 'assets/ships/release/surfaces/planet-detail/arena-scorched.webp',
});

let _neutralPlanetMap = null;
function neutralPlanetMap() {
  if (_neutralPlanetMap) return _neutralPlanetMap;
  const tex = new THREE.DataTexture(new Uint8Array([40, 34, 30, 255]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  tex.userData = { spacefaceSharedAsset: true };
  _neutralPlanetMap = tex;
  return tex;
}

const PLANET_VERT = /* glsl */`
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const PLANET_FRAG = /* glsl */`
uniform sampler2D uMap;
uniform vec3 uAtmColor;
uniform vec3 uSunDir;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 terrain = texture2D(uMap, vUv).rgb;
  float daylight = dot(N, uSunDir);
  float lit = smoothstep(-0.18, 0.62, daylight);
  vec3 colour = terrain * mix(0.12, 0.76, lit);
  float edge = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  float rim = edge * edge * edge * edge * mix(0.12, 0.34, lit);
  float heat = max(0.0, terrain.r - terrain.g * 2.0) * 0.36;
  gl_FragColor = vec4(colour + uAtmColor * rim + vec3(1.0, 0.31, 0.07) * heat, 1.0);
}
`;

function planetSurfaceMaterial(atm) {
  return new THREE.ShaderMaterial({
    vertexShader: PLANET_VERT,
    fragmentShader: PLANET_FRAG,
    uniforms: {
      uMap: { value: neutralPlanetMap() },
      uAtmColor: { value: new THREE.Vector3(atm[0], atm[1], atm[2]) },
      uSunDir: { value: new THREE.Vector3(60, 140, 40).normalize() },
    },
    fog: false,
  });
}

function hdrMaterial(hex, scalar) {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(hex).multiplyScalar(scalar),
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
}

function greyMaterial(hex, roughness = 0.55, metalness = 0.45) {
  return new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
}

/** Mount the below-plane planet, with its atmospheric rim shaded on the same sphere. */
export function mountBelowPlanePlanet(ctx, opts = {}) {
  const radius = Math.max(1, Number.isFinite(opts.radius) ? opts.radius : 900);
  const centerY = Number.isFinite(opts.centerY) ? opts.centerY : -640;
  const centerX = Number.isFinite(opts.x) ? opts.x : 0;
  const centerZ = Number.isFinite(opts.z) ? opts.z : 0;
  const pal = PLANET_COLORS[opts.planetType] || PLANET_COLORS.rocky;
  const atm = pal.atm;
  const group = new THREE.Group();
  group.name = 'space-arena-planet';
  const material = ctx.own(planetSurfaceMaterial(atm));
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), material);
  ctx.own(body.geometry);
  body.name = 'space-arena-planet-body';
  body.scale.setScalar(radius);
  body.position.set(centerX, centerY, centerZ);
  group.add(body);
  ctx.root.add(group);

  const source = PLANET_SURFACES[opts.planetType];
  const ready = source && typeof document !== 'undefined'
    ? new THREE.TextureLoader().loadAsync(source).then((texture) => {
      if (ctx.isActive?.() === false) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      material.uniforms.uMap.value = ctx.own(texture);
    }).catch(() => {
      // The low-contrast neutral surface still preserves the playing field on a failed fetch.
    }) : Promise.resolve();
  return { group, body, ready };
}

// Three static profiles distinguish the compact inner rubble, broken plate and outer splinters.
// Every profile fits the existing four-face instanced geometry and opaque vertex-colour shader.
const SINGULARITY_SHARD_PROFILES = [
  {
    corners: [[0.67, 0.42, 0.48], [-0.50, 0.40, -0.54], [-0.58, -0.48, 0.70], [0.45, -0.38, -0.49]],
    faces: [0x546a7a, 0x34414f, 0x5b707f, 0x253341],
    fracture: 0.34,
  },
  {
    corners: [[0.76, 0.13, 0.43], [-0.68, 0.18, -0.42], [-0.53, -0.23, 0.66], [0.39, -0.12, -0.70]],
    faces: [0x57686c, 0x344951, 0x7b807c, 0x2d3b43],
    fracture: 0.22,
  },
  {
    corners: [[0.20, 0.27, 0.93], [-0.30, 0.15, -0.48], [-0.22, -0.22, 0.53], [0.27, -0.28, -0.94]],
    faces: [0x62717a, 0x445761, 0x454a4e, 0x7b888d],
    fracture: 0.10,
  },
];

function singularityShardGeometry(accentHex, tier = 0) {
  const profile = SINGULARITY_SHARD_PROFILES[tier % SINGULARITY_SHARD_PROFILES.length];
  const geometry = new THREE.TetrahedronGeometry(1, 0);
  const position = geometry.getAttribute('position');
  const colours = new Float32Array(position.count * 3);
  const fracture = new THREE.Color(accentHex).multiplyScalar(0.56);
  const colour = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const corner = (position.getY(i) > 0 ? 0 : 2) + (position.getZ(i) > 0 ? 0 : 1);
    position.setXYZ(i, ...profile.corners[corner]);
    colour.setHex(profile.faces[Math.floor(i / 3)]);
    if (corner === 0) colour.lerp(fracture, profile.fracture);
    colour.toArray(colours, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function singularityShardMaterial() {
  return new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
}

/**
 * Mount the dark lensing core and its multi-tier 3D shard vortex. `ctx.frameHandlers` receives a
 * deterministic rotator; motionReduce drops the orbit speed to a quarter.
 */
export function mountSingularityVortex(ctx, opts = {}) {
  const radius = Math.max(40, Number.isFinite(opts.radius) ? opts.radius : 340);
  const group = new THREE.Group();
  group.name = 'space-arena-singularity';
  group.position.set(
    Number.isFinite(opts.x) ? opts.x : 0,
    Number.isFinite(opts.y) ? opts.y : 0,
    Number.isFinite(opts.z) ? opts.z : 0,
  );
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x03060d, fog: false });
  ctx.own(coreMat);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 0.30, 3), coreMat);
  ctx.own(core.geometry);
  core.name = 'space-arena-singularity-core';
  group.add(core);

  const tiers = [];
  const shardMat = singularityShardMaterial();
  ctx.own(shardMat);
  const tierCount = Math.max(1, Math.min(4, Number.isInteger(opts.shardTiers) ? opts.shardTiers : 3));
  for (let tier = 0; tier < tierCount; tier++) {
    const ring = new THREE.Group();
    ring.name = `space-arena-singularity-tier-${tier}`;
    const count = 14 + tier * 9;
    const orbit = radius * (0.62 + tier * 0.22);
    const shardGeo = ctx.own(singularityShardGeometry(opts.accentHex ?? 0x6ad4ff, tier));
    const shards = new THREE.InstancedMesh(shardGeo, shardMat, count);
    const pose = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU + tier * 0.7 + Math.sin(i * 2.37) * 0.11;
      const band = orbit + Math.sin(angle * 3 + tier) * radius * 0.07;
      const lift = Math.sin(i * 2.3999 + tier) * radius * (0.12 + tier * 0.045);
      pose.position.set(Math.cos(angle) * band, lift, Math.sin(angle) * band);
      const size = radius * (0.025 + ((i * 37 + tier * 11) % 9) * 0.004);
      const width = 0.42 + ((i * 7 + tier * 3) % 5) * 0.065;
      const depth = 0.36 + ((i + tier * 3) % 4) * 0.11;
      pose.scale.set(size * width, size * depth, size * (0.76 + (i % 5) * 0.13));
      pose.rotation.set(Math.sin(i * 1.7) * 0.7, -angle + Math.sin(i) * 0.6, i * 0.9);
      pose.updateMatrix();
      shards.setMatrixAt(i, pose.matrix);
    }
    shards.instanceMatrix.needsUpdate = true;
    ring.add(shards);
    group.add(ring);
    tiers.push({ ring, rate: (tier % 2 === 0 ? 1 : -1) * (0.16 + tier * 0.07) });
  }
  ctx.root.add(group);
  if (typeof ctx.addFrame === 'function') {
    ctx.addFrame((dt, { motionReduce = false } = {}) => {
      const scale = motionReduce ? 0.25 : 1;
      for (const tier of tiers) tier.ring.rotation.y += tier.rate * scale * dt;
    });
  }
  return { group, core, tiers };
}

const THERMAL_PLUME_VERTEX = /* glsl */`
varying vec3 vLocal;
varying vec3 vView;
varying vec3 vNormal;
void main() {
  vLocal = position;
  vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
  vView = -viewPosition.xyz;
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * viewPosition;
}
`;

const THERMAL_PLUME_FRAGMENT = /* glsl */`
uniform vec3 uAmber;
uniform float uHalfLength;
uniform float uRadius;
uniform float uClock;
uniform float uFlicker;
varying vec3 vLocal;
varying vec3 vView;
varying vec3 vNormal;
void main() {
  float crosswind = vLocal.x / uRadius;
  float capOffset = (vLocal.z - clamp(vLocal.z, -uHalfLength, uHalfLength)) / uRadius;
  float footprint = length(vec2(crosswind, capOffset));
  float along = clamp(0.5 + vLocal.z / (2.0 * uHalfLength), 0.0, 1.0);
  float roll = sin(along * 9.5 - uClock * 1.4) * mix(0.06, 0.24, along);
  float streamDistance = abs(crosswind - roll);
  float tongueWidth = mix(0.48, 0.22, along);
  float flow = 1.0 - smoothstep(0.025, tongueWidth, streamDistance);
  float streak = 0.74 + 0.26 * sin(along * 22.0 - uClock * 2.2 + crosswind * 6.0);
  float outside = smoothstep(0.78, 1.0, footprint);
  float facing = smoothstep(0.05, 0.75, dot(normalize(vNormal), normalize(vView)));
  float thermal = flow * mix(1.0, 0.58, along) * mix(1.0, streak, uFlicker);
  vec3 light = mix(uAmber, vec3(1.0, 0.60, 0.19), thermal * 0.86);
  float radiance = 1.05 + 1.8 * thermal;
  float coverage = (0.14 + thermal * 0.42) * (1.0 - outside) * (0.35 + 0.65 * facing);
  gl_FragColor = vec4(light * radiance, coverage);
  #include <colorspace_fragment>
}
`;

function thermalPlumeGeometry(length, radius) {
  const geometry = new THREE.CapsuleGeometry(radius, length, 3, 16);
  geometry.rotateX(Math.PI / 2);
  geometry.scale(1, 0.24, 1);
  return geometry;
}

function thermalPlumeMaterial(color, length, radius) {
  return new THREE.ShaderMaterial({
    name: 'SF_Cryo_Thermal_Exhaust',
    vertexShader: THERMAL_PLUME_VERTEX,
    fragmentShader: THERMAL_PLUME_FRAGMENT,
    uniforms: {
      uAmber: { value: new THREE.Color(color) },
      uHalfLength: { value: length / 2 },
      uRadius: { value: radius },
      uClock: { value: 0 },
      uFlicker: { value: 1 },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
}

/** Draw the reactor exhaust within the same rounded footprint used by the thermal law. */
export function mountThermalPlume(ctx, opts = {}) {
  const from = opts.from || { x: 0, z: 0 };
  const to = opts.to || { x: 0, z: 200 };
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.max(1, Math.hypot(dx, dz));
  const radius = Number.isFinite(opts.width) && opts.width > 0 ? opts.width / 2 : 75;
  const group = new THREE.Group();
  group.name = 'space-arena-thermal-plume';
  group.position.set((from.x + to.x) / 2, Number.isFinite(opts.y) ? opts.y : 8, (from.z + to.z) / 2);
  group.rotation.y = Math.atan2(dx, dz);
  const geometry = thermalPlumeGeometry(length, radius);
  const material = thermalPlumeMaterial(opts.accentHex ?? 0xff7b38, length, radius);
  ctx.own(geometry);
  ctx.own(material);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'space-arena-thermal-plume-layer';
  group.add(mesh);
  ctx.root.add(group);
  if (typeof ctx.addFrame === 'function') {
    ctx.addFrame((dt, { flashReduce = false, motionReduce = false } = {}) => {
      material.uniforms.uClock.value += dt * (motionReduce ? 0.3 : 1);
      const flicker = flashReduce ? 0 : motionReduce ? 0.35 : 1;
      material.uniforms.uFlicker.value = flicker;
    });
  }
  return { group, length };
}

/**
 * Mount the Jump-Ring gates and perimeter interdiction buoys.
 * `opts.gates`: [{ pos, dir, id }] — authored GLBs are mounted when `ctx.loadAuthored` exists;
 * otherwise a composed industrial lintel (two posts + crossbeam) stands in, never a flat ring.
 * `opts.markedCorridor` is an authored passage with two endpoints; `opts.approachChevrons`
 * are optional stage-local tips `{ x, z, yaw, lengthWu }` pointing along their rotated local +X.
 */
export function mountPerimeterGatesAndBuoys(ctx, opts = {}) {
  const gates = Array.isArray(opts.gates) ? opts.gates : [];
  const halfX = Number.isFinite(opts.halfX) ? opts.halfX : 2000;
  const halfZ = Number.isFinite(opts.halfZ) ? opts.halfZ : 1500;
  const accentHex = Number.isFinite(opts.accentHex) ? opts.accentHex : 0x6ad4ff;
  const group = new THREE.Group();
  group.name = 'space-arena-perimeter';
  ctx.root.add(group);
  const loads = [];

  if (typeof ctx.loadAuthored === 'function' && gates.length > 0) {
    loads.push(ctx.loadAuthored('place_gate_jump_ring', gates.map((gate) => ({
      x: gate.pos.x,
      z: gate.pos.z,
      yaw: Math.atan2(-gate.dir.z, gate.dir.x),
      fit: 190,
      maxHeight: 260,
      height: 180,
    })), 'space-arena-gates'));
  }

  // Fallback / accent architecture: a heavy doorway the authored ring can dress.
  const postRows = [];
  const hdrRows = [];
  const postHex = 0x2a3444;
  for (const gate of gates) {
    const perp = { x: -gate.dir.z, z: gate.dir.x };
    for (const side of [-1, 1]) {
      postRows.push([
        gate.pos.x + perp.x * 92 * side, 0, gate.pos.z + perp.z * 92 * side,
        18, 150, 18, postHex,
      ]);
    }
    postRows.push([gate.pos.x, 140, gate.pos.z, 200, 18, 18, postHex]);
    hdrRows.push([gate.pos.x, 150, gate.pos.z, 150, 4, 4, accentHex]);
  }
  const corridor = opts.markedCorridor;
  if (corridor) {
    const dx = corridor.b.x - corridor.a.x;
    const dz = corridor.b.z - corridor.a.z;
    const length = Math.hypot(dx, dz);
    if (length > 0 && corridor.halfWidth > 0) {
      const offset = corridor.halfWidth * 0.75 / length;
      const yaw = Math.atan2(-dz, dx);
      for (const endpoint of [corridor.a, corridor.b]) {
        for (const side of [-1, 1]) {
          hdrRows.push([endpoint.x - dz * offset * side, 34, endpoint.z + dx * offset * side,
            22, 5, 5, accentHex, yaw]);
        }
      }
    }
  }
  if (postRows.length) {
    const frameMat = ctx.own(greyMaterial(0x3b4658, 0.62, 0.35));
    buildInstancedBlocks(group, 'space-arena-gate-frames', sharedSimpleBoxGeometry(),
      frameMat, postRows,
      { receiveShadow: true, castShadow: false, colored: true, own: ctx.own });
  }
  if (hdrRows.length) {
    const gatePipMat = ctx.own(hdrMaterial(accentHex, 2.4));
    buildInstancedBlocks(group, 'space-arena-gate-pips', sharedSimpleBoxGeometry(),
      gatePipMat, hdrRows,
      { receiveShadow: false, castShadow: false, colored: false, own: ctx.own });
  }

  const buoyPoints = [];
  const stepX = halfX * 1.02;
  const stepZ = halfZ * 1.02;
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    buoyPoints.push({ x: -stepX + t * 2 * stepX, z: -stepZ });
    buoyPoints.push({ x: -stepX + t * 2 * stepX, z: stepZ });
  }
  for (let i = 1; i < 5; i++) {
    const t = i / 5;
    buoyPoints.push({ x: -stepX, z: -stepZ + t * 2 * stepZ });
    buoyPoints.push({ x: stepX, z: -stepZ + t * 2 * stepZ });
  }
  if (typeof ctx.loadAuthored === 'function' && buoyPoints.length > 0) {
    loads.push(ctx.loadAuthored('place_interdiction_buoy', buoyPoints.map((point) => ({
      x: point.x, z: point.z, yaw: 0, fit: 52, maxHeight: 80,
    })), 'space-arena-buoys'));
  }
  const pipRows = buoyPoints.map((point) => [point.x, 34, point.z, 7, 7, 7, accentHex]);
  for (const tip of opts.approachChevrons || []) {
    const length = tip.lengthWu ?? 24;
    for (const side of [-1, 1]) {
      const yaw = tip.yaw + side * Math.PI / 5;
      // The forward ends meet at the supplied tip. Both arms stay in the buoy instance batch.
      pipRows.push([tip.x - Math.cos(yaw) * length / 2, 34, tip.z + Math.sin(yaw) * length / 2,
        length, length * 5 / 24, length / 6, accentHex, yaw]);
    }
  }
  if (pipRows.length) {
    const buoyPipMat = ctx.own(hdrMaterial(accentHex, 2.1));
    buildInstancedBlocks(group, 'space-arena-buoy-pips', sharedSimpleBoxGeometry(),
      buoyPipMat, pipRows,
      { receiveShadow: false, castShadow: false, colored: false, own: ctx.own });
  }
  return { group, gates, buoyPoints, loads };
}

/**
 * Every shader/material variant the kit can mint, on dummy geometry. Added to the loading veil's
 * arena stage precompile group so live entry links nothing (R27).
 */
export function createSpaceArenaPrecompileGroup() {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_SpaceArenaKit_KeepAlive';
  const atm = PLANET_COLORS.scorched.atm;
  const sphere = new THREE.IcosahedronGeometry(1, 1);
  const add = (name, geo, mat, opts = {}) => {
    const mesh = opts.instanced ? new THREE.InstancedMesh(geo, mat, 1) : new THREE.Mesh(geo, mat);
    if (opts.instanced) mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.name = name;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  add('SF_Precompile_SpaceArenaPlanet', sphere, planetSurfaceMaterial(atm));
  add('SF_Precompile_SpaceArenaShards', singularityShardGeometry(0x6ad4ff), singularityShardMaterial(), { instanced: true });
  add('SF_Precompile_SpaceArenaPlume', thermalPlumeGeometry(1, 0.2), thermalPlumeMaterial(0xff7b38, 1, 0.2));
  add('SF_Precompile_SpaceArenaBuoyPip', sharedSimpleBoxGeometry(), hdrMaterial(0x6ad4ff, 2.1), { instanced: true });
  add('SF_Precompile_SpaceArenaFrame', sharedSimpleBoxGeometry(), greyMaterial(0x3b4658, 0.62, 0.35), { instanced: true });
  return group;
}
