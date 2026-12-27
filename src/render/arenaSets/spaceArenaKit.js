// Zero-g space-arena visual kit — the shared A-list pieces both open-space levels mount.
//
// Presentation only: no collisions, no sim writes or runtime THREE.PointLight mutations. Every builder is
// deterministic, honours motionReduce/flashReduce, and registers its shader/material variants in
// `createSpaceArenaPrecompileGroup()` so the first live frame never compiles on glass (R27).
//
// The kit is deliberately declarative: a level file says where the planet, singularity, plume,
// gates and buoys are; `lagrangeSet.js` / `cryoSet.js` hand those numbers here.

import {
  THRESHOLD_NEAR_WU, THRESHOLD_FAR_WU, THRESHOLD_WIDTH, THRESHOLD_THICKNESS, THRESHOLD_TOP_Y,
  circuitArenaForGates, thresholdForGate, circuitSignageRows,
} from './circuitSignage.js';
export { circuitRoomNumber, circuitArenaForGates, circuitSignageRows } from './circuitSignage.js';
import { createGravityHazardPrewarmGroup } from '../vfx/hazardGravityVfx.js';
import { createHeatHazardPrewarmGroup } from '../vfx/hazardHeatVfx.js';
import { createLaunchTotemPrewarmGroup } from '../vfx/launchTotemVfx.js';
import * as THREE from 'three';
import { ANISOTROPY_MAX } from '../canvasTextureStore.js';
import { PLANET_COLORS } from '../planetFactory.js';
import { sharedSimpleBoxGeometry, buildInstancedBlocks } from './stageDeckUtils.js';
import { markWideReceiver } from '../opaqueStateSort.js';
import { FOUNDRY_STENCIL_TEXTURE_PATH, stencilCellUv } from './foundryStencils.js';

import { spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { addCryoIcePrecompile } from './cryoIce.js';
import { addCryoCathedralPrecompile } from './cryoCathedral.js';
import { addLagrangeWellPrecompile } from './lagrangeWell.js';

const PLANET_SURFACES = Object.freeze({
  ice: 'assets/ships/release/surfaces/planet-detail/arena-ice.webp',
  scorched: 'assets/ships/release/surfaces/planet-detail/arena-scorched.webp',
});

// A room can retire while its surfaces decode. Only install the texture on
// the room that asked for it. The loader owns no per-room state.
const surfaceLoader = new THREE.TextureLoader();
export async function loadSpaceSurface(ctx, source, anisotropy = ANISOTROPY_MAX) {
  if (!source || typeof document === 'undefined' || typeof Image === 'undefined') return null;
  const map = await surfaceLoader.loadAsync(source).catch(() => null);
  if (!map) return null;
  if (ctx.isActive?.() === false) { map.dispose(); return null; }
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(ANISOTROPY_MAX, anisotropy);
  map.needsUpdate = true;
  return ctx.own(map);
}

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

function planetSurfaceMaterial(atm, sun = [60, 140, 40]) {
  // The lit planet disc is a wide receiver: drawn after the hulls that cross it (see
  // markWideReceiver in opaqueStateSort.js), so early depth rejects the hidden hemisphere.
  return markWideReceiver(new THREE.ShaderMaterial({
    vertexShader: PLANET_VERT,
    fragmentShader: PLANET_FRAG,
    uniforms: {
      uMap: { value: neutralPlanetMap() },
      uAtmColor: { value: new THREE.Vector3(...atm) },
      uSunDir: { value: new THREE.Vector3(...sun).normalize() },
    },
    fog: false,
  }));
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

/** Mount the below-plane planet, with its atmospheric rim shaded on the same sphere. */
export function mountBelowPlanePlanet(ctx, opts = {}) {
  const radius = Math.max(1, Number.isFinite(opts.radius) ? opts.radius : 900);
  const centerY = Number.isFinite(opts.centerY) ? opts.centerY : -640;
  const centerX = Number.isFinite(opts.x) ? opts.x : 0;
  const centerZ = Number.isFinite(opts.z) ? opts.z : 0;
  const pal = PLANET_COLORS[opts.planetType] || PLANET_COLORS.rocky;
  const group = new THREE.Group();
  group.name = 'space-arena-planet';
  const material = ctx.own(planetSurfaceMaterial(opts.atm || pal.atm, opts.sun));
  // Its limb crosses the picture at launch, so the outline has to be a curve.
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 24), material);
  ctx.own(body.geometry);
  body.name = 'space-arena-planet-body';
  body.scale.setScalar(radius);
  body.position.set(centerX, centerY, centerZ);
  group.add(body);
  ctx.root.add(group);

  const ready = loadSpaceSurface(ctx, PLANET_SURFACES[opts.planetType]).then(texture => {
    if (!texture) return;
    texture.wrapS = THREE.RepeatWrapping;
    material.uniforms.uMap.value = texture;
  });
  return { group, body, ready };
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
  // One hot jet inside a torn sheet of licks that reach the edge of the heat, so the edge still shows.
  float jet = pow(1.0 - smoothstep(0.0, mix(0.30, 0.16, along), abs(crosswind - roll)), 1.6)
    * smoothstep(-0.95, -0.15, capOffset);
  float bend = sin(along * 13.0 - uClock * 1.9) * 1.5 + sin(along * 5.3 - uClock * 0.8) * 2.1;
  float licks = pow(0.5 + 0.5 * sin(crosswind * 13.0 + bend), 5.0)
    + 0.7 * pow(0.5 + 0.5 * sin(crosswind * 23.0 - bend * 1.4 + along * 9.0), 7.0);
  float flow = jet + licks * (0.16 + 0.22 * sin(along * 17.0 - uClock * 2.6 + crosswind * 4.0) * sin(along * 7.0 + crosswind * 3.0));
  float streak = 0.74 + 0.26 * sin(along * 22.0 - uClock * 2.2 + crosswind * 6.0);
  float outside = smoothstep(0.78, 1.0, footprint);
  float facing = smoothstep(0.05, 0.75, dot(normalize(vNormal), normalize(vView)));
  float thermal = flow * mix(1.0, 0.58, along) * mix(1.0, streak, uFlicker);
  vec3 light = mix(uAmber, vec3(1.0, 0.60, 0.19), thermal * 0.86);
  float radiance = 0.30 + 0.75 * thermal;
  float coverage = (0.05 + thermal * 0.52) * (1.0 - outside) * (0.35 + 0.65 * facing);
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

/** The buoy lattice round a room: six along the top and bottom edges, four along each side. */
export function perimeterBuoyPoints(halfX, halfZ) {
  const points = [];
  const stepX = halfX * 1.02;
  const stepZ = halfZ * 1.02;
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    points.push({ x: -stepX + t * 2 * stepX, z: -stepZ });
    points.push({ x: -stepX + t * 2 * stepX, z: stepZ });
  }
  for (let i = 1; i < 5; i++) {
    const t = i / 5;
    points.push({ x: -stepX, z: -stepZ + t * 2 * stepZ });
    points.push({ x: stepX, z: -stepZ + t * 2 * stepZ });
  }
  return points;
}

/** One static geometry for every row: each mark flat facing up (or upright for a named wall face), cut from
 * the stencil atlas and tinted per vertex. */
export function buildCircuitSignageGeometry(rows) {
  const position = [];
  const normal = [];
  const uv = [];
  const color = [];
  const index = [];
  const tint = new THREE.Color();
  rows.forEach((row, i) => {
    const { u0, u1, v0, v1 } = stencilCellUv(row.cell);
    const uvs = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]; // top-left, top-right, bottom-right, bottom-left
    tint.setHex(row.hex);
    if (row.wall) {
      const corners = [[row.x + row.size / 2, row.y + row.size / 2], [row.x - row.size / 2, row.y + row.size / 2],
        [row.x - row.size / 2, row.y - row.size / 2], [row.x + row.size / 2, row.y - row.size / 2]];
      corners.forEach(([x, y], k) => {
        position.push(x, y, row.z);
        normal.push(0, 0, -1);
        uv.push(...uvs[k]);
        color.push(tint.r, tint.g, tint.b);
      });
      index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2); // faces -z
      return;
    }
    // Flat on a horizontal face: (ux, uz) is where the decal's top points; the right runs a half-turn from
    // it (screen-right is -x for a +z top), exactly as the Foundry's floor stencils lay.
    const ux = row.ux ?? 0;
    const uz = row.uz ?? 1;
    const rx = -uz;
    const rz = ux;
    const half = row.size / 2;
    const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]]
      .map(([r, u]) => [row.x + rx * r * half + ux * u * half, row.z + rz * r * half + uz * u * half]);
    corners.forEach(([x, z], k) => {
      position.push(x, row.y, z);
      normal.push(0, 1, 0);
      uv.push(...uvs[k]);
      color.push(tint.r, tint.g, tint.b);
    });
    // Wind the quad so its face points up whichever way the decal is turned.
    const e1 = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
    const e2 = [corners[2][0] - corners[0][0], corners[2][1] - corners[0][1]];
    const up = e1[1] * e2[0] - e1[0] * e2[1] > 0; // (e2 x e1).y of the (x, z) edges: +y facing for 0,1,2
    index.push(...(up ? [i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3]
      : [i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2]));
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'space-arena-circuit-signage';
  return geometry;
}

let _pendingStencilMap = null;
/** 1 x 1 and fully clear: the marks are USE_MAP from frame 0 and draw nothing before the atlas is in. */
function pendingStencilMap() {
  if (!_pendingStencilMap) {
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1, THREE.RGBAFormat);
    texture.needsUpdate = true;
    texture.userData = { spacefaceSharedAsset: true };
    _pendingStencilMap = texture;
  }
  return _pendingStencilMap;
}

let _stencilAtlasPromise = null;
/** The Foundry stencil atlas, decoded once for every open-space room. Resolves null where nothing can load. */
function loadStencilAtlas() {
  if (!_stencilAtlasPromise) {
    _stencilAtlasPromise = typeof document === 'undefined' || typeof Image === 'undefined'
      ? Promise.resolve(null)
      : surfaceLoader.loadAsync(FOUNDRY_STENCIL_TEXTURE_PATH)
        .then((texture) => {
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = ANISOTROPY_MAX;
          texture.needsUpdate = true;
          texture.userData = { spacefaceSharedAsset: true };
          return texture;
        })
        .catch(() => null);
  }
  return _stencilAtlasPromise;
}

function circuitSignageMaterial() {
  // Unlit: no light reaches the perimeter, and lit paint there would read black.
  return new THREE.MeshBasicMaterial({
    map: pendingStencilMap(), vertexColors: true, transparent: true, depthWrite: false, fog: false,
    name: 'space-arena-circuit-signage',
  });
}

function mountCircuitSignage(ctx, parent, rows) {
  if (rows.length === 0) return null;
  const material = ctx.own(circuitSignageMaterial());
  const mesh = new THREE.Mesh(ctx.own(buildCircuitSignageGeometry(rows)), material);
  mesh.name = 'space-arena-circuit-signage';
  parent.add(mesh);
  loadStencilAtlas().then((texture) => {
    if (!texture || ctx.isActive?.() === false) return;
    material.map = texture;
    material.needsUpdate = true;
  });
  return mesh;
}

/**
 * Mount the Jump-Ring gates and perimeter interdiction buoys, each gate numbered for Kiln's circuit.
 * `opts.gates`: [{ pos, dir, id }] — the authored Jump-Ring hangs over a riveted sill whose toothed
 * lip and light bar face the room. Nothing stands in the opening: nothing there would stop a ship.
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

  const hdrRows = [];
  const thresholdRows = [];
  const platingRows = [];
  for (const gate of gates) {
    const { plate, dir, perp } = thresholdForGate(gate);
    thresholdRows.push([plate.x, plate.y, plate.z, THRESHOLD_WIDTH, THRESHOLD_THICKNESS,
      THRESHOLD_FAR_WU - THRESHOLD_NEAR_WU, null, plate.yaw]);
    const lay = (rows, across, inward, y, w, h, d) => rows.push([
      gate.pos.x + perp.x * across + dir.x * inward, y, gate.pos.z + perp.z * across + dir.z * inward,
      w, h, d, null, plate.yaw]);
    // Deck plates with dark seams between them, then one gear tooth to each half plate along the lip.
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) lay(platingRows, (i - 1.5) * 44, 21 + j * 42, THRESHOLD_TOP_Y, 41, 1, 39);
    }
    for (let i = 0; i < 8; i++) lay(platingRows, (i - 3.5) * 22, THRESHOLD_FAR_WU + 5, plate.y, 11, THRESHOLD_THICKNESS, 10);
    lay(hdrRows, 0, THRESHOLD_FAR_WU - 3, THRESHOLD_TOP_Y + 1, 168, 1, 2);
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
            20, 2.1, 1.85, accentHex, yaw]);
        }
      }
    }
  }
  if (thresholdRows.length) {
    // Unlit steel: no light reaches the perimeter, and the sill must read as the surface its number is
    // painted on, not as a hole in the dark. The numeral decal above it is unlit for the same reason.
    for (const [name, hex, rows] of [['thresholds', 0x070a0e, thresholdRows], ['plating', 0x161d26, platingRows]]) {
      buildInstancedBlocks(group, `space-arena-gate-${name}`, sharedSimpleBoxGeometry(),
        ctx.own(new THREE.MeshBasicMaterial({ color: hex, fog: false })), rows,
        { receiveShadow: false, castShadow: false, colored: false, own: ctx.own });
    }
  }
  if (hdrRows.length) {
    const gatePipMat = ctx.own(hdrMaterial(accentHex, 2.4));
    buildInstancedBlocks(group, 'space-arena-gate-pips', sharedSimpleBoxGeometry(),
      gatePipMat, hdrRows,
      { receiveShadow: false, castShadow: false, colored: false, own: ctx.own });
  }

  const buoyPoints = perimeterBuoyPoints(halfX, halfZ);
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
    const buoyPipMat = ctx.own(hdrMaterial(accentHex, opts.pipGlow ?? 2.1));
    buildInstancedBlocks(group, 'space-arena-buoy-pips', sharedSimpleBoxGeometry(),
      buoyPipMat, pipRows,
      { receiveShadow: false, castShadow: false, colored: false, own: ctx.own });
  }

  // Kiln's circuit: this room's number on every gate.
  const room = circuitArenaForGates(gates);
  if (room) {
    mountCircuitSignage(ctx, group, circuitSignageRows({
      arenaId: room, gates, landmarks: spaceLevelFor(room).landmarks,
    }));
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
  add('SF_Precompile_SpaceArenaPlume', thermalPlumeGeometry(1, 0.2), thermalPlumeMaterial(0xff7b38, 1, 0.2));
  addCryoIcePrecompile(add);
  addCryoCathedralPrecompile(add);
  addLagrangeWellPrecompile(add);
  add('SF_Precompile_SpaceArenaBuoyPip', sharedSimpleBoxGeometry(), hdrMaterial(0x6ad4ff, 2.1), { instanced: true });
  add('SF_Precompile_SpaceArenaCircuitSignage', new THREE.PlaneGeometry(1, 1), circuitSignageMaterial());
  add('SF_Precompile_SpaceArenaSill', sharedSimpleBoxGeometry(), new THREE.MeshBasicMaterial({ fog: false }), { instanced: true });
  // The towable cores' own programs (hazardGravityVfx.js, hazardHeatVfx.js) share this stage entry, and so
  // do the launch totem's (launchTotemVfx.js), which stands in every room.
  group.add(createGravityHazardPrewarmGroup(), createHeatHazardPrewarmGroup(), createLaunchTotemPrewarmGroup());
  return group;
}
