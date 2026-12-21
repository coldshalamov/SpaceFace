// Shared construction kit for bespoke ship builders (the gold standard set by kestrelHero.js).
//
// Before this module, every bespoke faction ship (concordPatrol, reaverPirate, meridianTrader,
// driftBarge, quietRaider, vaelSniper) redefined its own inline stdMat/addBox/addCylX closures and
// built flat colored boxes with bare MeshStandardMaterial — no normal maps, no bevels, no greeble,
// no drive motion, no LOD, no damage. The Kestrel hero had a real procedural toolkit
// (loftXGeometry, extrudeXZGeometry, mergeStaticByMaterial, ...) but it was module-private. This
// module lifts that toolkit into a shared sibling so the faction ships can compose at the same
// craft level instead of duplicating primitives 6×.
//
// Contract honored by every helper: +X forward, +Y up, +Z starboard, metres (matches the renderer,
// which sets mesh.rotation.y = -entity.rot so +X points forward). Build never throws from geometry.
// Materials from pbrHullMaterial() use the already-shared canvasTextures.js generators (so texture
// caching is global and deterministic per seed) and are noDispose()'d so the renderer's per-entity
// disposer can't free buffers still referenced by other live ships.
import * as THREE from 'three';
import { attachLodState } from '../lod.js';
import {
  makeHullPanelTexture, makeHullNormalMap, makeNoiseTexture,
  makeGreebleDetailTexture, makeGrimeTexture, makeDecalSheet, makeNoseArtTexture,
} from '../canvasTextures.js';
import { attachDamageStateDriver } from './shipDamage.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from '../sharedMaterialRoles.js';
import { installIllustratedSurface } from '../illustratedSurface.js';
import { SHIELD_SHELL_GLSL, SHIELD_FLEX_GLSL, shieldShellUniforms } from '../weapons/shieldShell.js';

const TAU = Math.PI * 2;
const DRIVE_POSE_KEY = 'spacefaceDrivePose';
const DRIVE_BBOX_CORNERS = [
  [0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1],
  [1, 0, 0], [1, 0, 1], [1, 1, 0], [1, 1, 1],
];
const DRIVE_TMP_VECTOR = new THREE.Vector3();

function finiteScale(value) {
  return Number.isFinite(value) && Math.abs(value) > 1e-6 ? value : 1;
}

function driveMeshMaxParentX(mesh, scale) {
  if (!mesh || !mesh.isMesh || !mesh.geometry || typeof mesh.geometry.computeBoundingBox !== 'function') return 0;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  if (!box) return 0;
  let maxX = -Infinity;
  for (const corner of DRIVE_BBOX_CORNERS) {
    DRIVE_TMP_VECTOR.set(
      corner[0] ? box.max.x : box.min.x,
      corner[1] ? box.max.y : box.min.y,
      corner[2] ? box.max.z : box.min.z,
    );
    DRIVE_TMP_VECTOR.x *= scale.x;
    DRIVE_TMP_VECTOR.y *= scale.y;
    DRIVE_TMP_VECTOR.z *= scale.z;
    DRIVE_TMP_VECTOR.applyQuaternion(mesh.quaternion);
    maxX = Math.max(maxX, DRIVE_TMP_VECTOR.x);
  }
  return Number.isFinite(maxX) ? maxX : 0;
}

export function captureDrivePose(object) {
  if (!object) return null;
  const userData = object.userData || (object.userData = {});
  if (userData[DRIVE_POSE_KEY]) return userData[DRIVE_POSE_KEY];
  const scale = object.scale.clone();
  const pose = {
    position: object.position.clone(),
    scale,
    frontOffsetX: driveMeshMaxParentX(object, scale),
    _nextScale: new THREE.Vector3(),
  };
  userData[DRIVE_POSE_KEY] = pose;
  return pose;
}

export function readDrivePoseScaleFactors(object, pose, target = new THREE.Vector3()) {
  if (!object || !pose) return target.set(1, 1, 1);
  return target.set(
    object.scale.x / finiteScale(pose.scale.x),
    object.scale.y / finiteScale(pose.scale.y),
    object.scale.z / finiteScale(pose.scale.z),
  );
}

export function applyDrivePoseScale(object, pose, factors, options = {}) {
  if (!object || !pose) return;
  const sx = typeof factors === 'number' ? factors : factors && Number.isFinite(factors.x) ? factors.x : 1;
  const sy = typeof factors === 'number' ? factors : factors && Number.isFinite(factors.y) ? factors.y : sx;
  const sz = typeof factors === 'number' ? factors : factors && Number.isFinite(factors.z) ? factors.z : sx;
  const next = pose._nextScale || (pose._nextScale = new THREE.Vector3());
  next.set(pose.scale.x * sx, pose.scale.y * sy, pose.scale.z * sz);
  object.scale.copy(next);
  object.position.copy(pose.position);
  if (options.lockForwardEdgeX) {
    const currentFrontOffsetX = driveMeshMaxParentX(object, next);
    object.position.x = pose.position.x + pose.frontOffsetX - currentFrontOffsetX;
  }
}

// ---------------------------------------------------------------------------------------------
// Stable hash → small int, for deterministic per-ship texture seeds (so the same hull color always
// bakes the same panel layout). Mirrors visualFactory.hashId.
// ---------------------------------------------------------------------------------------------
export function hashSeed(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0);
}

// ---------------------------------------------------------------------------------------------
// GEOMETRY — the hull loft + profile extrude (lifted verbatim from kestrelHero.js where they were
// module-private). These are the single biggest craft levers: a lofted hull reads as a real
// pressure shell with curvature, not a crate.
// ---------------------------------------------------------------------------------------------

// Loft a tube along +X from a series of elliptical cross-sections. sections = [{x, halfY, halfZ, y?}]
// where x is the station along the hull axis, halfY/halfZ are the half-extents of the ellipse at
// that station, and optional y offsets the centerline (for a dorsal hump or ventral keel). The belly
// is flattened slightly (sy < -0.25) so it reads as a working hull, not a perfect aircraft ellipse.
// Both ends are capped. radialSegments controls tube smoothness (6 = faceted/crystalline, 12 = smooth).
export function loftXGeometry(sections, radialSegments = 12) {
  const positions = [];
  const indices = [];
  for (const section of sections) {
    const { x, halfY, halfZ, y = 0 } = section;
    for (let i = 0; i < radialSegments; i++) {
      const a = TAU * i / radialSegments;
      const sy = Math.sin(a);
      const belly = sy < -0.25 ? (Math.abs(sy) - 0.25) * halfY * 0.12 : 0;
      positions.push(x, y + sy * halfY + belly, Math.cos(a) * halfZ);
    }
  }
  for (let s = 0; s < sections.length - 1; s++) {
    const a = s * radialSegments;
    const b = (s + 1) * radialSegments;
    for (let i = 0; i < radialSegments; i++) {
      const j = (i + 1) % radialSegments;
      indices.push(a + i, b + i, b + j, a + i, b + j, a + j);
    }
  }
  const aftCenter = positions.length / 3;
  positions.push(sections[0].x, sections[0].y || 0, 0);
  const foreCenter = positions.length / 3;
  const last = sections[sections.length - 1];
  positions.push(last.x, last.y || 0, 0);
  for (let i = 0; i < radialSegments; i++) {
    const j = (i + 1) % radialSegments;
    indices.push(aftCenter, j, i);
    const off = (sections.length - 1) * radialSegments;
    indices.push(foreCenter, off + i, off + j);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Painted hulls use UV-mapped panel textures. Duplicate the radial seam so the final
  // side quad wraps from v=(segments-1)/segments to v=1 instead of stretching to v=0.
  // Copy the already-computed normals to preserve the original hull shading at that seam.
  const normals = Array.from(geometry.getAttribute('normal').array);
  const uvs = [];
  const span = sections[sections.length - 1].x - sections[0].x || 1;
  for (const section of sections) {
    for (let i = 0; i < radialSegments; i++) uvs.push((section.x - sections[0].x) / span, i / radialSegments);
  }
  uvs.push(0.5, 0.5, 0.5, 0.5); // cap centres
  const seamStart = positions.length / 3;
  for (let s = 0; s < sections.length; s++) {
    const original = s * radialSegments;
    positions.push(...positions.slice(original * 3, original * 3 + 3));
    normals.push(...normals.slice(original * 3, original * 3 + 3));
    uvs.push((sections[s].x - sections[0].x) / span, 1);
  }
  for (let s = 0; s < sections.length - 1; s++) {
    // Each strip has six indices per segment; the final segment references the seam twice.
    const offset = (s * radialSegments + radialSegments - 1) * 6;
    indices[offset + 2] = seamStart + s + 1;
    indices[offset + 4] = seamStart + s + 1;
    indices[offset + 5] = seamStart + s;
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

// Linear station on a loft authored as { x, halfY, halfZ } in increasing x.
// Parts that must sit on the skin (lights, decals, ridges) sample this instead of
// using one rectangular box for the whole taper.
export function sectionAt(sections, x) {
  if (!sections || !sections.length) return { x, halfY: 0, halfZ: 0 };
  if (x <= sections[0].x) return sections[0];
  const last = sections[sections.length - 1];
  if (x >= last.x) return last;
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1];
    const b = sections[i];
    if (x > b.x) continue;
    const t = (x - a.x) / ((b.x - a.x) || 1);
    return {
      x,
      halfY: a.halfY + (b.halfY - a.halfY) * t,
      halfZ: a.halfZ + (b.halfZ - a.halfZ) * t,
    };
  }
  return last;
}

// Extrude an XZ outline (array of [x,z] points) along Y by `thickness`, centered at yCenter. Used
// for shoulder pods, radiator fins, wing planforms — any flat-ish extruded profile. Caps both faces.
export function extrudeXZGeometry(points, thickness = 0.3, yCenter = 0) {
  const positions = [];
  const indices = [];
  const n = points.length;
  const y0 = yCenter - thickness * 0.5;
  const y1 = yCenter + thickness * 0.5;
  for (const [x, z] of points) positions.push(x, y0, z);
  for (const [x, z] of points) positions.push(x, y1, z);
  for (let i = 1; i < n - 1; i++) {
    indices.push(0, i + 1, i);
    indices.push(n, n + i, n + i + 1);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(i, j, n + j, i, n + j, n + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

// Mirror an XZ outline across the centerline (Z→-Z), reversing winding so the result is a valid
// closed outline when concatenated. Pairs with extrudeXZGeometry for symmetric pods/fins.
export function mirroredXZ(points) {
  return points.map(([x, z]) => [x, -z]).reverse();
}

// ---------------------------------------------------------------------------------------------
// MATERIALS — Kestrel-grade PBR. standardMaterial/emissiveMaterial/glowMaterial match the Kestrel's
// signatures exactly; pbrHullMaterial composes the shared canvas-texture generators so faction
// hulls get real beveled-panel normal maps + albedo variation (the thing they were entirely missing).
//
// Every opaque hull/machinery material also installs the shared illustrated surface so procedural
// faction ships inherit the same Lacquer & Starlight light language (blue-violet shadow pools,
// warm light, geometric ink contour) as the remastered GLB fleet. Fleet pigment is deliberately NOT
// applied here: these palettes are already baked into the panel albedo, so recolouring low-chroma
// texels would double-paint the hull. Emitters, decals and grime stay on their own response.
// ---------------------------------------------------------------------------------------------
export function standardMaterial(color, roughness = 0.55, metalness = 0.45, options = {}) {
  const material = stampSharedMaterialRole(
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...options }),
    SHARED_MATERIAL_ROLE.HULL,
  );
  installIllustratedSurface(material);
  return material;
}

export function emissiveMaterial(color, intensity = 1.5, opacity = 1) {
  const driveLike = intensity >= 3;
  return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color,
    emissive: new THREE.Color(color),
    emissiveIntensity: intensity,
    roughness: 0.22,
    metalness: 0.05,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  }), driveLike ? SHARED_MATERIAL_ROLE.PLUME : SHARED_MATERIAL_ROLE.HULL);
}

// Large lit surfaces (veins, cargo faces, hazard blocks). A full-bright base color plus
// a high emissiveIntensity tone-maps to a solid white polygon. Keep a dark base and a
// capped emissive so the part still reads as a colored light and still shades.
export function shadedSignal(color, intensity = 0.45) {
  const base = new THREE.Color(color);
  return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: base.clone().multiplyScalar(0.26),
    emissive: base,
    emissiveIntensity: intensity,
    roughness: 0.42,
    metalness: 0.16,
  }), SHARED_MATERIAL_ROLE.HULL);
}

export function glowMaterial(color, opacity = 0.55) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// Dark dielectric "machinery" material for internal/exposed structure (gun breeches, drive housings,
// keel beams). Reads as bare metal against the painted hull, carrying the material hierarchy.
export function machineryMaterial(color = '#10161b', roughness = 0.42, metalness = 0.78) {
  const material = stampSharedMaterialRole(
    new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    SHARED_MATERIAL_ROLE.HULL,
  );
  installIllustratedSurface(material);
  return material;
}

// Module-level texture cache shared across ALL ships (canvas generation is the costly part; textures
// are pure given a seed so caching is safe). Keyed by the full arg signature. noDispose stops the
// renderer's per-entity disposer from freeing buffers still used by other live ships.
const _shipTextures = new Map();
function noDispose(obj) { obj.dispose = () => {}; return obj; }
function shipTexture(key, build) {
  let t = _shipTextures.get(key);
  if (!t) { t = build(); _shipTextures.set(key, t); }
  return t;
}

// The headline material upgrade: a painted pressure-shell PBR material with a paneled albedo, a
// tangent-space normal map of beveled panel seams, and a value-noise roughness map. This is what
// makes a hull surface catch the key/rim/fill lights instead of reading as a flat colored box.
// Per the graphics spec (§4.5/§11.1) the hull is primarily dielectric (low metalness) so it reads
// as paint, not bare metal — the contrast with exposed hardware (high metalness) carries hierarchy.
export function pbrHullMaterial({ hull, accent, seed, panelCount = 12, metalness = 0.16, roughness = 0.62, emissive }) {
  const key = `shipKitHull:${hull}:${accent}:${panelCount}:${seed}`;
  return shipTexture(key, () => {
    // GR-3: hull-defining textures at 1024² so procedural ships match the authored GLB resolution.
    // Panel seams, bevels and the roughness variation all read sharply under the key/rim/fill lights.
    const albedo = makeHullPanelTexture({ size: 1024, seed, hull, accent, panelCount, wear: 0.5 });
    const normal = makeHullNormalMap({ size: 1024, seed: seed + 1, panelCount, bevel: 0.55 });
    const rough = makeNoiseTexture({ size: 1024, seed: 99, octaves: 4, baseCells: 5, contrast: 1.1, brightness: 0.1 });
    // aoMap is intentionally omitted: procedural geometries have only uv0, so AO would be silently ignored.
    const mat = new THREE.MeshStandardMaterial({
      map: albedo,
      roughnessMap: rough,
      normalMap: normal,
      color: 0xffffff,
      roughness,
      metalness,
      normalScale: new THREE.Vector2(0.7, 0.7),
      emissive: new THREE.Color(emissive || accent),
      emissiveIntensity: 0.04,
    });
    const material = stampSharedMaterialRole(noDispose(mat), SHARED_MATERIAL_ROLE.HULL);
    installIllustratedSurface(material);
    return material;
  });
}

// Transparent overlay material for greeble-detail / livery decal sheets (faction stripes, warning
// chevrons, vent micro-detail). Used on a slightly-larger shell mesh floating above the hull.
export function decalMaterial({ hull, accent, seed, kind = 'greeble' }) {
  const key = `shipKitDecal:${hull}:${accent}:${kind}:${seed}`;
  return shipTexture(key, () => {
    const tex = kind === 'greeble'
      ? makeGreebleDetailTexture({ size: 256, seed, density: 1.0, accent })
      : makeDecalSheet({ size: 256, seed: seed + 3, accent, stripe: true, chevron: true, warning: true });
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false,
      color: 0xffffff, roughness: 0.7, metalness: 0.2,
      emissive: new THREE.Color(accent), emissiveIntensity: 0.04,
    });
    return stampSharedMaterialRole(noDispose(mat), SHARED_MATERIAL_ROLE.HULL);
  });
}

// Transparent grime overlay (oil/rust/soot/dust). intensity 0..1 = how filthy. The core of the
// dirty-outlaw vs clean-authority contrast per the faction paint profiles.
export function grimeMaterial({ hull, seed, intensity = 0.5 }) {
  const key = `shipKitGrime:${hull}:${Math.round(intensity * 20)}:${seed}`;
  return shipTexture(key, () => {
    const tex = makeGrimeTexture({ size: 256, seed, intensity });
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false,
      color: 0xffffff, roughness: 0.9, metalness: 0.0,
    });
    return stampSharedMaterialRole(noDispose(mat), SHARED_MATERIAL_ROLE.HULL);
  });
}

// Build a faction nose-art / crest decal texture (bomber shark-mouth, punk spray tag, or crisp
// insignia crest) and return a transparent material for a flank decal plane.
export function noseArtMaterial({ style, accent, seed, motto, mascot, tally }) {
  const key = `shipKitNose:${style}:${accent}:${seed}:${motto || ''}`;
  return shipTexture(key, () => {
    const tex = makeNoseArtTexture({ size: 256, seed, style, accent, motto, mascot, tally });
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false,
      color: 0xffffff, roughness: 0.6, metalness: 0.1,
      emissive: new THREE.Color(accent), emissiveIntensity: 0.05,
      side: THREE.DoubleSide,
    });
    return stampSharedMaterialRole(noDispose(mat), SHARED_MATERIAL_ROLE.HULL);
  });
}

// Chrome foil shell for authority/corporate hulls that should mirror the nebula. envMap injected by
// the renderer (setEnvMapForShips); if null it falls back to a shiny-matte read, still clean.
export function chromeFoilMaterial(envMap, intensity = 0.7) {
  const key = `shipKitChrome:${Math.round(intensity * 20)}:${envMap ? 'env' : 'noenv'}`;
  return shipTexture(key, () => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 1.0, roughness: 0.12 - intensity * 0.06,
      envMap, envMapIntensity: intensity,
      transparent: true, opacity: 0.45 + intensity * 0.35, depthWrite: false,
    });
    return stampSharedMaterialRole(noDispose(mat), SHARED_MATERIAL_ROLE.HULL);
  });
}

// ---------------------------------------------------------------------------------------------
// PLACEMENT HELPERS — add a named, positioned mesh to a parent. Match the Kestrel's addBox/
// addCylinderX/addTorusX signatures so builders read identically across files.
// ---------------------------------------------------------------------------------------------
export function addMesh(parent, geometry, material, name, position = null, rotation = null) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  if (position) mesh.position.set(position[0], position[1], position[2]);
  if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  parent.add(mesh);
  return mesh;
}

export function addBox(parent, material, name, size, position, rotation = null) {
  return addMesh(parent, new THREE.BoxGeometry(size[0], size[1], size[2]), material, name, position, rotation);
}

export function addCylinderX(parent, material, name, radius, length, position, segments = 12) {
  const geometry = new THREE.CylinderGeometry(radius, radius, length, segments, 1, false);
  geometry.rotateZ(Math.PI / 2);
  return addMesh(parent, geometry, material, name, position);
}

export function addTorusX(parent, material, name, major, tube, position, radial = 6, tubular = 18) {
  const geometry = new THREE.TorusGeometry(major, tube, radial, tubular);
  geometry.rotateY(Math.PI / 2);
  return addMesh(parent, geometry, material, name, position);
}

// A weapon/engine/cargo/sensor hardpoint marker the VFX + combat systems look up by name.
//
// Emitter contract: a socket is OWNED BY THE PART it fires from. Put it inside the part's node —
// for anything that articulates, inside the gimbal pivot alongside the nozzle meshes — so the
// vfx layer's per-frame world-matrix read makes the exhaust track the hardware it exits. Never
// plant a firing point on the hull root beside a moving part: the instant the part swings, the
// jet decouples from its nozzle. Procedural reference: Retro_Thruster_* in retroMounts.js.
export function addSocket(parent, name, position, role, forward = [1, 0, 0]) {
  const socket = new THREE.Object3D();
  socket.name = name;
  socket.position.set(position[0], position[1], position[2]);
  socket.userData = { spacefaceSocket: true, role, forward };
  parent.add(socket);
  return socket;
}

// GR-5: persistent 3D shield bubble. Shared geometry + per-instance shader material so each ship
// carries its own fresnel flash state. The renderer toggles visibility from e.shield and punches
// uFlash on combat:damage.

/**
 * Shared shell construction for BOTH shield lanes: the per-ship fallback material below and the
 * pooled instanced material in `renderer.js` compose their fragment from these pure functions, so
 * the two cannot drift into different-looking shields.
 *
 * The shell is a segmented energetic membrane, not a translucent marble. Its light lives on the
 * panel walls, on the grazing limb, and wherever a contact is actually landing — never as a flat
 * alpha over the silhouette, which is what filled the hull with an opaque pastel disc on every hit.
 */
export { SHIELD_SHELL_GLSL };

const SHIELD_VERT = /* glsl */`
  ${SHIELD_FLEX_GLSL}
  uniform vec4 uHit0, uHit1, uHit2, uHit3;
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vObjDir;
  void main() {
    vNormal = normalize(mat3(modelMatrix) * normal);
    float radius = sfMembraneRadius(vNormal,uHit0,uHit1,uHit2,uHit3);
    vec4 wp = modelMatrix * vec4(position * radius, 1.0);
    vWorldPos = wp.xyz;
    vObjDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const SHIELD_FRAG = /* glsl */`
  precision highp float;
  ${SHIELD_SHELL_GLSL}
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vObjDir;
  uniform vec3  uColor;
  uniform float uFlash;
  uniform float uBase;
  uniform vec4  uHit0;
  uniform vec4  uHit1;
  uniform vec4  uHit2;
  uniform vec4  uHit3;
  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    // The fallback lane sums its seated shield contacts exactly like the pooled lane does, so a
    // hull worked from one side scars on that side whichever lane draws it.
    vec2 contact = sfShieldContact(N, uHit0) + sfShieldContact(N, uHit1)
      + sfShieldContact(N, uHit2) + sfShieldContact(N, uHit3);
    gl_FragColor = sfShieldShellResponse(
      sfShieldPanels(normalize(vObjDir)), sfShieldRim(N, V), uFlash, uBase, contact, uColor);
  }
`;
let _shieldGeo = null;
export function shieldBubbleGeometry() {
  if (!_shieldGeo) _shieldGeo = noDispose(new THREE.IcosahedronGeometry(1, 2));
  return _shieldGeo;
}
export function createShieldBubble(color = '#5fd0ff', radius = 12) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SHIELD_VERT,
    fragmentShader: SHIELD_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uFlash: { value: 0 },
      uBase:  { value: 0.0 },
      uHit0:  { value: new THREE.Vector4() },
      uHit1:  { value: new THREE.Vector4() },
      uHit2:  { value: new THREE.Vector4() },
      uHit3:  { value: new THREE.Vector4() },
      ...shieldShellUniforms(),
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
  });
  const bubble = new THREE.Mesh(shieldBubbleGeometry(), mat);
  bubble.name = 'Ship_Shield_Bubble';
  bubble.scale.setScalar(radius);
  bubble.frustumCulled = false;
  bubble.visible = false;
  bubble.renderOrder = 2;
  bubble.userData.sharedShieldGeo = true;
  bubble.userData.spacefaceTags = { vfxRole: 'shieldBubble' };
  return bubble;
}

// A canvas decal plane on a hull face. Returns the mesh (kept out of static batching so the LOD
// reaction can hide it at distance, matching the Kestrel's decal handling).
export function addDecal(parent, material, name, size, position, rotation) {
  const decal = addMesh(parent, new THREE.PlaneGeometry(size[0], size[1]), material, name, position, rotation);
  decal.userData.keepSeparate = true;
  decal.renderOrder = 3;
  return decal;
}

// ---------------------------------------------------------------------------------------------
// GREEBLE SCATTER — distilled from visualFactory's private surfaceDetail(). Scatters vents,
// access hatches, frame ribs, pipe runs and RCS thruster quads across a hull deck on a jittered
// grid, plus optional coolant fins and armored scallop plates. Density 0..1 controls sparseness.
// materials = { primary, dark, glow } — the builder passes its own material set so greeble tints
// match the hull faction palette. Reads as real machinery surface, not decorative noise.
// ---------------------------------------------------------------------------------------------
export function scatterGreeble(parent, opts) {
  const {
    R, length, halfWidth, height, density = 0.5, seed = 1, armored = false,
    materials, xMin = -0.40, xMax = 0.30,
  } = opts;
  if (!materials) return;
  const L = length, W = halfWidth, H = height;
  const rnd = mulberryLite(seed ^ 0x9e37);
  const span = xMax - xMin;
  const cellsX = Math.max(3, Math.round(span * 6));
  const cellsZ = Math.max(2, Math.round(W * 2 * 6));
  const deckY = H * 0.5 * R;

  const ventGeo = smallGeo('skg:vent', () => new THREE.BoxGeometry(0.12, 0.03, 0.06));
  const hatchGeo = smallGeo('skg:hatch', () => new THREE.BoxGeometry(0.1, 0.025, 0.1));
  const ribGeo = smallGeo('skg:rib', () => new THREE.BoxGeometry(0.05, 0.05, 0.32));
  const pipeGeo = smallGeo('skg:pipe', () => new THREE.CylinderGeometry(0.018, 0.018, 0.4, 5).rotateZ(Math.PI / 2));
  const rcsGeo = smallGeo('skg:rcs', () => new THREE.CylinderGeometry(0.035, 0.05, 0.06, 6));
  const finGeo = smallGeo('skg:fin', () => new THREE.BoxGeometry(0.04, 0.12, 0.08));

  for (let ix = 0; ix < cellsX; ix++) {
    for (let iz = 0; iz < cellsZ; iz++) {
      if (rnd() > density * 0.55) continue;
      const fx = xMin + (ix + 0.5) / cellsX * span;
      const fz = (iz + 0.5) / cellsZ - 0.5;
      const z = fz * 2 * W;
      const edgeFade = 1 - Math.min(1, Math.abs(fz) * 1.4);
      if (rnd() > edgeFade + 0.15) continue;
      const px = fx * R, py = deckY, pz = z * R;
      const roll = rnd();
      if (roll < 0.34) {
        const v = new THREE.Mesh(ventGeo, materials.dark); v.position.set(px, py, pz); v.scale.setScalar(R); parent.add(v);
        const v2 = v.clone(); v2.position.z = pz + 0.08 * R; parent.add(v2);
      } else if (roll < 0.55) {
        const h = new THREE.Mesh(hatchGeo, materials.primary); h.position.set(px, py, pz); h.scale.setScalar(R); parent.add(h);
      } else if (roll < 0.72) {
        const r = new THREE.Mesh(ribGeo, materials.primary); r.position.set(px, py, pz); r.scale.setScalar(R); parent.add(r);
      } else if (roll < 0.85) {
        const p = new THREE.Mesh(pipeGeo, materials.dark); p.position.set(px, py, pz); p.scale.setScalar(R); parent.add(p);
      } else {
        const t = new THREE.Mesh(rcsGeo, materials.glow); t.position.set(px, py, pz); t.scale.setScalar(R); parent.add(t);
      }
    }
  }
  if (density > 0.55) {
    const finCount = Math.round(density * 5);
    for (let i = 0; i < finCount; i++) {
      for (const sgn of [1, -1]) {
        const f = new THREE.Mesh(finGeo, materials.primary);
        f.position.set((xMin + 0.1 + i * 0.12) * R, H * 0.35 * R, sgn * W * 0.95 * R);
        f.rotation.y = sgn * 0.3; f.scale.setScalar(R); parent.add(f);
      }
    }
  }
  if (armored) {
    const plateGeo = smallGeo('skg:plate', () => new THREE.BoxGeometry(0.16, 0.04, 0.5));
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Mesh(plateGeo, materials.primary);
      p.position.set((xMin + 0.15 + i * 0.14) * R, H * 0.52 * R, 0);
      p.scale.setScalar(R); parent.add(p);
    }
  }
}

// tiny seeded RNG (mulberry32) — local copy so scatterGreeble is self-contained
function mulberryLite(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// cached small greeble geometry (bounded set of keys; noDispose so the per-entity disposer is safe)
const _smallGeo = new Map();
function smallGeo(key, build) {
  let g = _smallGeo.get(key);
  if (!g) { g = noDispose(build()); _smallGeo.set(key, g); }
  return g;
}

// ---------------------------------------------------------------------------------------------
// STATIC BATCH MERGE — lifted from kestrelHero.js. Groups a parent's opaque child meshes by
// material and merges each group into one draw call (cloning + transforming + concatenating
// positions/normals/UVs). Meshes in `keepSeparate` or with userData.keepSeparate survive the merge
// (animated drive parts, alpha-tested decals, damage-modulated parts).
// ---------------------------------------------------------------------------------------------
export function mergeStaticByMaterial(parent, keepSeparate) {
  const keep = keepSeparate instanceof Set ? keepSeparate : new Set(keepSeparate || []);
  const groups = new Map();
  for (const child of [...parent.children]) {
    if (!child.isMesh || keep.has(child) || child.userData.keepSeparate) continue;
    const key = child.material && child.material.uuid;
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(child);
  }
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    // Do not discard UVs or invent coordinates for a mesh that has none. Mixed groups stay
    // separate so their existing material mapping remains unchanged.
    const hasUvs = meshes.map((mesh) => !!mesh.geometry.getAttribute('uv'));
    if (hasUvs.some(Boolean) && !hasUvs.every(Boolean)) continue;
    const positions = [];
    const normals = [];
    const uvs = [];
    for (const mesh of meshes) {
      mesh.updateMatrix();
      let geometry = mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrix);
      if (geometry.index) geometry = geometry.toNonIndexed();
      const p = geometry.getAttribute('position');
      const n = geometry.getAttribute('normal');
      const uv = geometry.getAttribute('uv');
      for (let i = 0; i < p.array.length; i++) positions.push(p.array[i]);
      if (n) for (let i = 0; i < n.array.length; i++) normals.push(n.array[i]);
      if (uv) for (let i = 0; i < uv.count; i++) uvs.push(uv.getX(i), uv.getY(i));
      geometry.dispose();
    }
    const mergedGeometry = new THREE.BufferGeometry();
    mergedGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (hasUvs[0]) mergedGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (normals.length === positions.length) mergedGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    else mergedGeometry.computeVertexNormals();
    mergedGeometry.computeBoundingSphere();
    const merged = new THREE.Mesh(mergedGeometry, meshes[0].material);
    merged.name = `${parent.name || 'Ship'}_Static_${(meshes[0].material.name || meshes[0].material.uuid.slice(0, 8))}`;
    for (const mesh of meshes) {
      parent.remove(mesh);
      if (!(mesh.geometry.userData && mesh.geometry.userData.spacefaceSharedAsset)) {
        mesh.geometry.dispose();
      }
    }
    parent.add(merged);
  }
}

// ---------------------------------------------------------------------------------------------
// DRIVE — a reusable engine assembly: housing + bright nozzle ring + spinning turbine fan +
// hot core + additive plume + soft halo. The fan/core/plume get a presentation-frame
// micro-motion driver (speed-reactive) wired by finalizeShip. driveColor drives nozzle+plume tint.
// ---------------------------------------------------------------------------------------------
export function buildDrive(parent, opts) {
  const {
    name = 'Drive', position, radius, length, materials,
    driveColor, coreColor, driveGlowOpacity = 0.55, flicker = false,
  } = opts;
  const driveMat = shadedSignal(driveColor, 0.7);
  const coreMat = shadedSignal(coreColor, 0.8);
  const plumeMat = glowMaterial(driveColor, driveGlowOpacity);
  driveMat.name = `${name}_Drive`; coreMat.name = `${name}_Core`; plumeMat.name = `${name}_Plume`;

  addCylinderX(parent, materials.dark, `${name}_Housing`, radius * 1.0, length, [position[0] + length * 0.5, position[1], position[2]], 16);
  addTorusX(parent, materials.accent, `${name}_Nozzle_Ring`, radius * 0.92, radius * 0.10, [position[0], position[1], position[2]]);
  const fan = addCylinderX(parent, driveMat, `${name}_Fan`, radius * 0.72, radius * 0.09, [position[0] + radius * 0.1, position[1], position[2]], 12);
  const driveCore = addCylinderX(parent, coreMat, `${name}_Core_Mesh`, radius * 0.46, radius * 0.12, [position[0] - radius * 0.05, position[1], position[2]], 14);
  const plume = addMesh(parent, new THREE.CircleGeometry(radius * 0.78, 18), plumeMat, `${name}_Plume_Mesh`, [position[0] - radius * 0.12, position[1], position[2]], [0, -Math.PI / 2, 0]);
  fan.userData.keepSeparate = true;
  driveCore.userData.keepSeparate = true;
  plume.userData.keepSeparate = true;
  plume.userData.damageRole = 'plume';
  driveCore.userData.damageRole = 'driveCore';
  plume.renderOrder = 2;

  return { fan, driveCore, plume, plumeMat, basePlumeOpacity: driveGlowOpacity, flicker };
}

// ---------------------------------------------------------------------------------------------
// FINALIZE — the glue that gives every ship the Kestrel's three "alive" behaviors: LOD reaction,
// drive micro-motion, and readable damage. Call ONCE at the end of a builder, after all geometry is
// placed but BEFORE returning. options:
//   root, hull          — the two-layer group (outer + bankable hull), matches the Kestrel
//   decals              — canvas marks kept through the readable LOD1 band, dropped at LOD2
//   driveParts          — { fan, driveCore, plume, plumeMat, basePlumeOpacity, flicker } from buildDrive
//   damageParts         — { navLights[], driveCore, plume, secondary[], armor?, sensorSlits? }
//   navLightBase        — snapshot of nav-light emissive intensities (for damage restore)
//   entity              — the ship entity (reads radius for scale, vel for drive speed)
//   designRadius        — the authored radius the hull geometry was built at
// ---------------------------------------------------------------------------------------------
export function finalizeShip(options) {
  const {
    root, hull, decals = [], driveParts = null, damageParts = null, navLightBase = null,
    entity, designRadius,
  } = options;

  // ---- scale to the entity's collision radius ----
  if (hull && designRadius && entity && Number.isFinite(entity.radius)) {
    hull.scale.setScalar(entity.radius / designRadius);
  }

  // ---- LOD reaction: keep decals through LOD1. That band is still a readable contact
  //      (lod.js LOD1_BELOW). Drop them only at LOD2, where the hull is a distant speck.
  //      Silhouette, sockets, drive, and damage state stay at every level.
  let lastLod = 'lod0';
  root.userData.updateLod = function updateLod(level) {
    if (level === lastLod) return;
    lastLod = level;
    const showDecals = level !== 'lod2';
    for (const d of decals) {
      if (d) d.visible = showDecals;
    }
  };
  attachLodState(root);

  // ---- drive micro-motion: fan spins + core pulses + plume scales with speed. Restrained and
  //      state-linked - the drive responds to actual speed, no ornamental animation.
  //      Updated from the renderer's presentation pass so it runs once per frame, independent of
  //      post-processing render passes.
  if (driveParts) {
    const { fan, driveCore, plume, plumeMat, basePlumeOpacity, flicker } = driveParts;
    const driveCorePose = captureDrivePose(driveCore);
    const plumePose = captureDrivePose(plume);
    if (fan) {
      // The rotor carries its own angle and spool. Multiplying the clock by a changing rate
      // would jump the blades every time the ship changed speed.
      let rotorClock = null;
      let rotorSpool = 0;
      root.userData.updateDriveState = function updateDriveState(liveEntity, now) {
        const t = Number.isFinite(now)
          ? now
          : (typeof performance !== 'undefined' ? performance.now() * 0.001 : 0);
        const src = liveEntity || entity;
        const vx = src && src.vel && Number.isFinite(src.vel.x) ? src.vel.x : 0;
        const vz = src && src.vel && Number.isFinite(src.vel.z) ? src.vel.z : 0;
        const speed = Math.hypot(vx, vz);
        const drive = Math.min(1, speed / 135);
        const dt = rotorClock == null ? 0 : Math.min(0.25, Math.max(0, t - rotorClock));
        rotorClock = t;
        // A parked drive runs down and stops. `working` fades every pulse out with it.
        const working = Math.min(1, speed / 6);
        const spoolRate = working > rotorSpool ? 5 : 2.5;
        rotorSpool += (working - rotorSpool) * (1 - Math.exp(-spoolRate * dt));
        if (working === 0 && rotorSpool < 0.002) rotorSpool = 0;
        fan.rotation.x = (fan.rotation.x + (1.5 + drive * 8.0) * rotorSpool * dt) % (Math.PI * 2);
        const pulse = 1 + Math.sin(t * 9.0) * (0.025 + drive * 0.025) * working;
        if (driveCore) applyDrivePoseScale(driveCore, driveCorePose, pulse * (0.92 + drive * 0.16));
        if (plume) {
          const flick = flicker
            ? (0.85 + (Math.sin(t * 17.3) * 0.1 + Math.sin(t * 31.7) * 0.05) * working) : 1;
          applyDrivePoseScale(plume, plumePose,
            (0.88 + drive * 0.40 + Math.sin(t * 7.0) * 0.025 * working) * flick,
            { lockForwardEdgeX: true });
        }
        if (plumeMat) plumeMat.opacity = (0.30 + drive * 0.35) * (flicker ? (0.8 + Math.sin(t * 13.0) * 0.15 * working) : 1);
      };
    }
  }

  // ---- readable damage (spec §9.11): a per-frame driver modulates nav-light groups, destabilizes
  //      the drive plume, and sheds named secondary parts so damage reads without the HUD hull bar.
  if (damageParts) {
    attachDamageStateDriver(root, hull, {
      navLights: damageParts.navLights || [],
      navLightBase: navLightBase || (damageParts.navLights || []).map((m) => m.material.emissiveIntensity),
      driveCore: damageParts.driveCore || (driveParts && driveParts.driveCore) || null,
      plume: damageParts.plume || (driveParts && driveParts.plume) || null,
      plumeBaseOpacity: driveParts ? driveParts.basePlumeOpacity : 0.30,
      secondary: damageParts.secondary || [],
      armor: damageParts.armor || [],
      sensorSlits: damageParts.sensorSlits || [],
    });
  }

  return root;
}
