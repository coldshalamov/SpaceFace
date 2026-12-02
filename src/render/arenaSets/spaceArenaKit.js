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

function hash2(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 962287);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

function fbm(x, y, seed) {
  let value = 0;
  let amp = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < 5; i++) {
    value += amp * vnoise(px, py, seed + i * 101);
    px = px * 2.03 + 1.7;
    py = py * 2.03 + 3.1;
    amp *= 0.5;
  }
  return value;
}

/** Bake a 512×256 surface once; deterministic, no Math.random, no per-fragment fbm. */
function bakePlanetTexture(planetType, seed) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const pal = PLANET_COLORS[planetType] || PLANET_COLORS.rocky;
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(W, H);
  const data = img.data;
  const cloudAmt = planetType === 'scorched' ? 0.06 : planetType === 'ice' ? 0.5 : 0.38;
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const warp = fbm(u * 3, v * 3, seed);
      const land = fbm(u * 4 + warp * 0.8, v * 4 + warp * 0.7, seed + 7);
      const t = Math.min(1, Math.max(0, (land - 0.38) / 0.24));
      const s = t * t * (3 - 2 * t);
      let r = pal.c2[0] + (pal.c1[0] - pal.c2[0]) * s;
      let gg = pal.c2[1] + (pal.c1[1] - pal.c2[1]) * s;
      let b = pal.c2[2] + (pal.c1[2] - pal.c2[2]) * s;
      let cloud = fbm(u * 5.5 + 2.1, v * 5.5 + 4.7, seed + 13);
      cloud = Math.min(1, Math.max(0, (cloud - 0.52) / 0.18)) * cloudAmt;
      r += (pal.cloud[0] - r) * cloud;
      gg += (pal.cloud[1] - gg) * cloud;
      b += (pal.cloud[2] - b) * cloud;
      const i = (y * W + x) * 4;
      data[i] = Math.round(r * 255);
      data[i + 1] = Math.round(gg * 255);
      data[i + 2] = Math.round(b * 255);
      data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { spacefaceSharedAsset: true };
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
uniform float uHaveMap;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 surface = uHaveMap > 0.5 ? texture2D(uMap, vUv).rgb : vec3(0.24, 0.20, 0.18);
  float daylight = dot(N, normalize(uSunDir));
  float lit = smoothstep(-0.14, 0.20, daylight);
  surface *= (0.10 + 0.90 * lit);
  float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.6);
  float rim = smoothstep(-0.32, 0.62, daylight) * 0.72 + 0.28;
  gl_FragColor = vec4(surface + uAtmColor * fresnel * 0.85 * rim, 1.0);
}
`;

const SKIRT_FRAG = /* glsl */`
uniform vec3 uAtmColor;
uniform float uOpacity;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.2);
  gl_FragColor = vec4(uAtmColor * fresnel * uOpacity, fresnel * uOpacity);
}
`;

function planetSurfaceMaterial(map, atm) {
  return new THREE.ShaderMaterial({
    vertexShader: PLANET_VERT,
    fragmentShader: PLANET_FRAG,
    uniforms: {
      uMap: { value: map || neutralPlanetMap() },
      uAtmColor: { value: new THREE.Vector3(atm[0], atm[1], atm[2]) },
      uSunDir: { value: new THREE.Vector3(60, 140, 40).normalize() },
      uHaveMap: { value: map ? 1 : 0 },
    },
    fog: false,
  });
}

function planetSkirtMaterial(atm, opacity) {
  return new THREE.ShaderMaterial({
    vertexShader: PLANET_VERT,
    fragmentShader: SKIRT_FRAG,
    uniforms: {
      uAtmColor: { value: new THREE.Vector3(atm[0], atm[1], atm[2]) },
      uOpacity: { value: opacity },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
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

/**
 * Mount the below-plane baked planet and its conical limb skirt.
 * `opts`: { x, z, radius, centerY, planetType, seed, skirtOpacity }
 */
export function mountBelowPlanePlanet(ctx, opts = {}) {
  const radius = Math.max(1, Number.isFinite(opts.radius) ? opts.radius : 900);
  const centerY = Number.isFinite(opts.centerY) ? opts.centerY : -640;
  const centerX = Number.isFinite(opts.x) ? opts.x : 0;
  const centerZ = Number.isFinite(opts.z) ? opts.z : 0;
  const pal = PLANET_COLORS[opts.planetType] || PLANET_COLORS.rocky;
  const atm = pal.atm;
  const group = new THREE.Group();
  group.name = 'space-arena-planet';
  const map = bakePlanetTexture(opts.planetType || 'rocky', Number.isFinite(opts.seed) ? opts.seed : 1);
  const mat = planetSurfaceMaterial(map, atm);
  ctx.own(mat);
  if (map) ctx.own(map);
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat);
  ctx.own(body.geometry);
  body.name = 'space-arena-planet-body';
  body.scale.setScalar(radius);
  body.position.set(centerX, centerY, centerZ);
  body.frustumCulled = false;
  group.add(body);

  const skirtMat = planetSkirtMaterial(atm, Number.isFinite(opts.skirtOpacity) ? opts.skirtOpacity : 0.24);
  ctx.own(skirtMat);
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.985, radius * 1.16, radius * 0.22, 72, 1, true),
    skirtMat,
  );
  ctx.own(skirt.geometry);
  skirt.name = 'space-arena-planet-limb';
  // The cone's top crosses the play plane at the planet's widest visible limb.
  skirt.position.set(centerX, centerY + radius * 0.65, centerZ);
  skirt.frustumCulled = false;
  group.add(skirt);
  ctx.root.add(group);
  return { group, body, skirt, radius, centerX, centerZ, centerY };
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
  const shardGeo = new THREE.TetrahedronGeometry(1, 0);
  const shardMat = hdrMaterial(opts.accentHex ?? 0x6ad4ff, 1.7);
  ctx.own(shardGeo);
  ctx.own(shardMat);
  const tierCount = Math.max(1, Math.min(4, Number.isInteger(opts.shardTiers) ? opts.shardTiers : 3));
  for (let tier = 0; tier < tierCount; tier++) {
    const ring = new THREE.Group();
    ring.name = `space-arena-singularity-tier-${tier}`;
    const count = 14 + tier * 9;
    const orbit = radius * (0.62 + tier * 0.22);
    const shards = new THREE.InstancedMesh(shardGeo, shardMat, count);
    const pose = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU + tier * 0.7;
      const lift = Math.sin(i * 2.3999 + tier) * radius * (0.12 + tier * 0.045);
      pose.position.set(Math.cos(angle) * orbit, lift, Math.sin(angle) * orbit);
      const size = radius * (0.025 + ((i * 37 + tier * 11) % 9) * 0.004);
      pose.scale.setScalar(size * (0.45 + ((i * 17) % 7) * 0.12));
      pose.rotation.set(i * 1.7, angle * 1.3, i * 0.9);
      pose.updateMatrix();
      shards.setMatrixAt(i, pose.matrix);
    }
    shards.instanceMatrix.needsUpdate = true;
    shards.frustumCulled = false;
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

/**
 * Mount a layered tapered exhaust plume from `opts.from` to `opts.to`. Additive HDR layers; the
 * outer cone is the readable danger volume, the inner core is the hot centreline.
 */
export function mountThermalPlume(ctx, opts = {}) {
  const from = opts.from || { x: 0, z: 0 };
  const to = opts.to || { x: 0, z: 200 };
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.max(1, Math.hypot(dx, dz));
  const mid = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
  const group = new THREE.Group();
  group.name = 'space-arena-thermal-plume';
  group.position.set(mid.x, Number.isFinite(opts.y) ? opts.y : 64, mid.z);
  group.rotation.y = Math.atan2(dx, dz);
  const layers = [];
  const layerDefs = [
    { color: opts.accentHex ?? 0xff7b38, scalar: 2.2, top: 0.22, bottom: 1, opacity: 0.30, lift: 0 },
    { color: 0xffc06a, scalar: 2.8, top: 0.10, bottom: 0.62, opacity: 0.40, lift: 8 },
    { color: 0xfff2c8, scalar: 3.4, top: 0.045, bottom: 0.26, opacity: 0.55, lift: 14 },
  ];
  for (const def of layerDefs) {
    const mat = hdrMaterial(def.color, def.scalar);
    mat.opacity = def.opacity;
    ctx.own(mat);
    const geo = new THREE.CylinderGeometry(def.top * length, def.bottom * length, length, 24, 1, true);
    ctx.own(geo);
    // Cylinder axis is +Y; rotate it onto the plume's +Z run, then the group yaw aims it.
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'space-arena-thermal-plume-layer';
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = def.lift;
    group.add(mesh);
    layers.push({ mesh, mat, base: def.opacity });
  }
  ctx.root.add(group);
  let clock = 0;
  if (typeof ctx.addFrame === 'function') {
    ctx.addFrame((dt, { flashReduce = false, motionReduce = false } = {}) => {
      clock += dt * (motionReduce ? 0.3 : 1);
      for (let i = 0; i < layers.length; i++) {
        const layer = layers[i];
        layer.mat.opacity = flashReduce ? layer.base
          : layer.base * (0.82 + 0.18 * Math.sin(clock * (2.2 + i * 0.7) + i * 1.7));
      }
    });
  }
  return { group, layers, length };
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
  const skirtGeo = new THREE.CylinderGeometry(0.9, 1.1, 0.2, 12, 1, true);
  const add = (name, geo, mat, opts = {}) => {
    const mesh = opts.instanced ? new THREE.InstancedMesh(geo, mat, 1) : new THREE.Mesh(geo, mat);
    if (opts.instanced) mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.name = name;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  add('SF_Precompile_SpaceArenaPlanet', sphere, planetSurfaceMaterial(null, atm));
  add('SF_Precompile_SpaceArenaLimb', skirtGeo, planetSkirtMaterial(atm, 0.24));
  const shardMat = hdrMaterial(0x6ad4ff, 1.7);
  add('SF_Precompile_SpaceArenaShards', new THREE.TetrahedronGeometry(1, 0), shardMat, { instanced: true });
  const plumeMat = hdrMaterial(0xff7b38, 2.2);
  add('SF_Precompile_SpaceArenaPlume', new THREE.CylinderGeometry(0.2, 1, 1, 8, 1, true), plumeMat);
  add('SF_Precompile_SpaceArenaBuoyPip', sharedSimpleBoxGeometry(), hdrMaterial(0x6ad4ff, 2.1), { instanced: true });
  add('SF_Precompile_SpaceArenaFrame', sharedSimpleBoxGeometry(), greyMaterial(0x3b4658, 0.62, 0.35), { instanced: true });
  return group;
}
