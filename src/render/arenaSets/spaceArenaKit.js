// Zero-g space-arena visual kit — the shared A-list pieces both open-space levels mount.
//
// Presentation only: no collisions, no sim writes, no runtime THREE.PointLight mutations, no
// `RingGeometry`/`TorusGeometry` (owner ruling: no rings around anything). Every builder is
// deterministic, honours motionReduce/flashReduce, and registers its shader/material variants in
// `createSpaceArenaPrecompileGroup()` so the first live frame never compiles on glass (R27).
//
// The kit is deliberately declarative: a level file says where the planet, singularity, plume,
// gates and buoys are; `lagrangeSet.js` / `cryoSet.js` hand those numbers here.

import { createGravityHazardPrewarmGroup } from '../vfx/hazardGravityVfx.js';
import { createHeatHazardPrewarmGroup } from '../vfx/hazardHeatVfx.js';
import * as THREE from 'three';
import { ANISOTROPY_MAX } from '../canvasTextureStore.js';
import { PLANET_COLORS } from '../planetFactory.js';
import { sharedSimpleBoxGeometry, buildInstancedBlocks } from './stageDeckUtils.js';
import { markWideReceiver } from '../opaqueStateSort.js';
import { FOUNDRY_STENCIL_TEXTURE_PATH, MAX_SMILEY_TAGS, STENCIL_CELL, stencilCellUv } from './foundryStencils.js';
import { SMILEY_BONE } from '../smileyMark.js';
import { FOUNDRY_ARENA_ID } from '../../data/swarmArenaLayout.js';
import { SPACE_LEVEL_ARENA_IDS, spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { addLagrangeWellPrecompile } from './lagrangeWell.js';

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

  const source = PLANET_SURFACES[opts.planetType];
  const ready = source && typeof document !== 'undefined'
    ? new THREE.TextureLoader().loadAsync(source).then((texture) => {
      if (ctx.isActive?.() === false) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.anisotropy = ANISOTROPY_MAX;
      texture.needsUpdate = true;
      material.uniforms.uMap.value = ctx.own(texture);
    }).catch(() => {
      // The low-contrast neutral surface still preserves the playing field on a failed fetch.
    }) : Promise.resolve();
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

function warmIslandShimmerMaterial() {
  return new THREE.ShaderMaterial({
    name: 'SF_Cryo_Warm_Shimmer',
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uClock; uniform float uMotion; varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float edge = 1.0 - smoothstep(0.25, 1.0, length(p));
        float waves = 0.5 + 0.5 * sin(p.x * 24.0 + sin(p.y * 13.0 + uClock) * 2.0 - uClock * 1.4);
        float heat = edge * mix(0.16, 0.08 + waves * 0.16, uMotion);
        gl_FragColor = vec4(1.0, 0.42, 0.12, heat);
        #include <colorspace_fragment>
      }`,
    uniforms: { uClock: { value: 0 }, uMotion: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
}

/** Heat haze over the sheltered wrecks, kept inside their authored warm pockets. */
export function mountWarmIslandShimmer(ctx, islands) {
  const geometry = ctx.own(new THREE.PlaneGeometry(1, 1));
  geometry.rotateX(-Math.PI / 2);
  const material = ctx.own(warmIslandShimmerMaterial());
  for (const island of Object.values(islands || {})) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'cryo-warm-island-shimmer';
    mesh.position.set(island.x, 45, island.z);
    mesh.scale.setScalar(island.warmRadius * 1.25);
    ctx.root.add(mesh);
  }
  ctx.addFrame((dt, { motionReduce = false, flashReduce = false } = {}) => {
    material.uniforms.uClock.value += dt;
    material.uniforms.uMotion.value = motionReduce || flashReduce ? 0 : 1;
  });
}

// --- Kiln's circuit: whose floor this is -----------------------------------------------------------
// One blood sport on three floors. The Foundry hall opens the circuit (room 1) and the open-space rooms
// follow in ladder order. Every gate of a room carries its number, so the progression is something a pilot
// can read at the perimeter; each room keeps its own law, and nothing lands on a landmark.
//
// The chase camera never yaws: it looks along +z from above, so only an upright quad facing -z reads, and
// only where that face looks into the room — one gate in four. A flat quad facing up reads from every
// approach instead, like the Foundry's deck stencils, so each open-space numeral lies on a threshold sill
// spanning the gate pillars just inside the mouth, its top toward screen-up (+z) whatever way the gate
// faces. The marks are decals from the Foundry's stencil atlas (one load, shared by both open-space rooms)
// on one static mesh per arena, self-lit because no light reaches the perimeter. Rows are stage-local and
// shaped like the hall's own stencils, so the Foundry numbers its gatehouse wall (the one upright face the
// camera always reaches) through the same helper.

/** The circuit in fighting order: a room's number is its place here, from 1. */
const CIRCUIT_ORDER = Object.freeze([FOUNDRY_ARENA_ID, ...SPACE_LEVEL_ARENA_IDS]);

/**
 * The kit's gate frame: an 18-WU square pillar this far either side of the opening. It stands 150 WU tall
 * about the flight plane, so 75 of it rise above it.
 */
const GATE_PILLAR_OFFSET = 92;
const GATE_PILLAR_WIDTH = 18;
/**
 * The threshold sill a gate's numeral is painted on: a thin runway strip spanning pillar to pillar from the
 * gate plane into the room, below the flight plane, so hulls cross it and the number reads flat from any
 * approach. The strip itself runs from the gate (`NEAR`) to `FAR` inside it, ends embedded in the pillars.
 * Where the number sits on the strip depends on which side of the room the gate is on: at a near or side
 * gate it sits at the mouth, while at a far gate (its `dir` pointing away from the chase camera) it sits
 * deeper in, because the ring's bottom segment lies between the camera and the sill and would otherwise
 * cross the painted number — the same camera-aware placement as the Foundry's wall tag.
 */
const THRESHOLD_NEAR_WU = 0;
const THRESHOLD_FAR_WU = 132;
const THRESHOLD_WIDTH = 176;
const THRESHOLD_THICKNESS = 6;
const THRESHOLD_TOP_Y = -14;
const NUMERAL_NEAR_WU = 48;
const NUMERAL_FAR_EXTRA_WU = 52;
const NUMERAL_SIZE = 54;
const TAG_SIZE = 36;
const TAG_HEX = 0xd22f78;
/** Gap between the numeral quad and the crew tag quad beside it, along the sill. */
const TAG_GAP = 14;
/** Screen-up under the chase camera, which never yaws: a flat mark's top points along +z at every gate. */
const SIGNAGE_TOP = Object.freeze({ ux: 0, uz: 1 });
/** A mark stands this far off the face it is painted on, so it never z-fights the steel. */
const MARK_STANDOFF = 1.5;

/** A room's number on the circuit, or 0 for a room that is not on it. */
export function circuitRoomNumber(arenaId) {
  const index = CIRCUIT_ORDER.indexOf(arenaId);
  return index < 0 ? 0 : index + 1;
}

/**
 * The circuit room whose authored gates these are, matched by Jump-Ring id, or null for gates the circuit
 * does not know. The stage hands the kit gate descriptors rather than the level, so this is how a mount
 * learns which room it is dressing.
 */
export function circuitArenaForGates(gates) {
  const ids = new Set((Array.isArray(gates) ? gates : []).map((gate) => gate?.id));
  return SPACE_LEVEL_ARENA_IDS.find((arenaId) =>
    spaceLevelFor(arenaId).gates.some((authored) => ids.has(authored.id))) || null;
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

/**
 * The threshold sill at a gate: the runway strip `plate` (its long axis across the opening, the plate's
 * local +x after `yaw`, spanning into both pillars) and the point on it its numeral is painted (`x`, `z`).
 * Shared by the plate mount and the rows painted on it, so the number and the sill it sits on cannot
 * disagree.
 */
function thresholdForGate(gate) {
  const length = Math.hypot(gate.dir?.x || 0, gate.dir?.z || 0) || 1;
  const dir = { x: (gate.dir?.x || 0) / length, z: (gate.dir?.z || 0) / length };
  const perp = { x: -dir.z, z: dir.x };
  const inward = NUMERAL_NEAR_WU + NUMERAL_FAR_EXTRA_WU * Math.max(0, dir.z);
  const plateMid = (THRESHOLD_NEAR_WU + THRESHOLD_FAR_WU) / 2;
  return {
    x: gate.pos.x + dir.x * inward,
    z: gate.pos.z + dir.z * inward,
    plate: {
      x: gate.pos.x + dir.x * plateMid,
      z: gate.pos.z + dir.z * plateMid,
      y: THRESHOLD_TOP_Y - THRESHOLD_THICKNESS / 2,
      yaw: Math.atan2(-perp.z, perp.x),
    },
    dir,
    perp,
  };
}

/**
 * Kiln's numbers for one room, stage-local. `level` is the room's authored level: `arenaId`, `gates` and
 * `landmarks`. A gate may name the upright face it is stencilled on (`face`, the Foundry gatehouse wall);
 * otherwise its numeral lies flat, top toward screen-up, on the centre of its threshold sill. One gate per
 * room — the first that survives the landmark check — also carries the crews' tag on the same sill beside
 * its numeral, capped by the hall's shared `MAX_SMILEY_TAGS`. Rows are flat (`flat`, with `ux`/`uz` the
 * decal's top) or upright (`wall`), shaped like the hall's own stencils. Deterministic. No row lands on a
 * landmark.
 */
export function circuitSignageRows(level) {
  const rows = [];
  const room = circuitRoomNumber(level?.arenaId);
  const gates = Array.isArray(level?.gates) ? level.gates : [];
  if (!room || gates.length === 0) return rows;
  const landmarks = Array.isArray(level.landmarks) ? level.landmarks : [];
  const onLandmark = (x, z) => landmarks.some((mark) => Math.hypot(x - mark.x, z - mark.z) < (mark.radius || 0));
  let tagsLeft = Math.min(1, MAX_SMILEY_TAGS);
  for (const gate of gates) {
    if (gate.face) {
      const face = gate.face;
      if (onLandmark(face.x, face.z)) continue;
      rows.push({
        kind: 'numeral', wall: true, gateId: gate.id, cell: room, x: face.x, y: face.y,
        z: face.z - MARK_STANDOFF, size: face.size, hex: SMILEY_BONE,
      });
      continue;
    }
    const sill = thresholdForGate(gate);
    if (onLandmark(sill.x, sill.z)) continue;
    const y = THRESHOLD_TOP_Y + MARK_STANDOFF;
    rows.push({
      kind: 'numeral', flat: true, gateId: gate.id, cell: room, x: sill.x, y, z: sill.z,
      size: NUMERAL_SIZE, hex: SMILEY_BONE, ...SIGNAGE_TOP,
    });
    if (tagsLeft > 0) {
      const along = (NUMERAL_SIZE + TAG_SIZE) / 2 + TAG_GAP;
      const tagX = sill.x + sill.perp.x * along;
      const tagZ = sill.z + sill.perp.z * along;
      if (!onLandmark(tagX, tagZ)) {
        tagsLeft--;
        rows.push({
          kind: 'tag', flat: true, gateId: gate.id, cell: STENCIL_CELL.smiley, x: tagX, y, z: tagZ,
          size: TAG_SIZE, hex: TAG_HEX, ...SIGNAGE_TOP,
        });
      }
    }
  }
  return rows;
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
      : new THREE.TextureLoader().loadAsync(FOUNDRY_STENCIL_TEXTURE_PATH)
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
  const thresholdRows = [];
  const postHex = 0x2a3444;
  for (const gate of gates) {
    const perp = { x: -gate.dir.z, z: gate.dir.x };
    for (const side of [-1, 1]) {
      postRows.push([
        gate.pos.x + perp.x * GATE_PILLAR_OFFSET * side, 0, gate.pos.z + perp.z * GATE_PILLAR_OFFSET * side,
        GATE_PILLAR_WIDTH, 150, GATE_PILLAR_WIDTH, postHex,
      ]);
    }
    postRows.push([gate.pos.x, 140, gate.pos.z, 200, 18, 18, postHex]);
    hdrRows.push([gate.pos.x, 150, gate.pos.z, 150, 4, 4, accentHex]);
    const sill = thresholdForGate(gate);
    thresholdRows.push([sill.plate.x, sill.plate.y, sill.plate.z, THRESHOLD_WIDTH, THRESHOLD_THICKNESS,
      THRESHOLD_FAR_WU - THRESHOLD_NEAR_WU, null, sill.plate.yaw]);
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
  if (thresholdRows.length) {
    // Unlit steel: no light reaches the perimeter, and the sill must read as the surface its number is
    // painted on, not as a hole in the dark. The numeral decal above it is unlit for the same reason.
    const sillMat = ctx.own(new THREE.MeshBasicMaterial({ color: 0x2e394b, fog: false }));
    buildInstancedBlocks(group, 'space-arena-gate-thresholds', sharedSimpleBoxGeometry(),
      sillMat, thresholdRows,
      { receiveShadow: false, castShadow: false, colored: false, own: ctx.own });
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
    const buoyPipMat = ctx.own(hdrMaterial(accentHex, 2.1));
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
  add('SF_Precompile_CryoWarmShimmer', new THREE.PlaneGeometry(1, 1), warmIslandShimmerMaterial());
  addLagrangeWellPrecompile(add);
  add('SF_Precompile_SpaceArenaBuoyPip', sharedSimpleBoxGeometry(), hdrMaterial(0x6ad4ff, 2.1), { instanced: true });
  add('SF_Precompile_SpaceArenaCircuitSignage', new THREE.PlaneGeometry(1, 1), circuitSignageMaterial());
  add('SF_Precompile_SpaceArenaFrame', sharedSimpleBoxGeometry(), greyMaterial(0x3b4658, 0.62, 0.35), { instanced: true });
  // The towable cores' own programs (hazardGravityVfx.js, hazardHeatVfx.js) share this stage entry.
  group.add(createGravityHazardPrewarmGroup(), createHeatHazardPrewarmGroup());
  return group;
}
