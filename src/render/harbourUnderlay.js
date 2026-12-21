// Three authored dock batches and one instanced batch for the Directorate,
// Lantern and moving lane traffic. All sit below the play plane. No collision,
// pick targets or new world records.
//
// Placement is a data row per sector (HARBOUR_UNDERLAY_BY_SECTOR); Helios is
// the only filled row today — a second harbour sector adds a row, not code.
import * as THREE from 'three';

import { globalToFrame } from '../core/coordinates.js';
import { queryTypes } from '../core/entityQuery.js';
import { hash32, mulberry32 } from '../core/rng.js';
import { HELIOS_HARBOUR_ROUTES } from '../data/sectorActivityPockets.js';
import { SECTOR_ANCHORS } from '../data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { nocturneForScene } from './nocturne/bridge.js';
import { installNocturneProbeShader } from './nocturne/probes.js';
import { freezeStaticTransformRoot } from './staticChildMatrices.js';
import { createStaticWorldCells } from './staticWorldCells.js';

/** Fade to the background colour linearly across this camera-distance band (WU). */
export const HARBOUR_FADE_NEAR_WU = 1400;
export const HARBOUR_FADE_FAR_WU = 2400;
/** Gantry arms sweep at this rate (rad/s of instance yaw). */
export const HARBOUR_GANTRY_SWEEP_RAD_S = 0.01;
/** Runtime root for authored part files (mirrors the renderer's release root). */
export const HARBOUR_UNDERLAY_RELEASE_ROOT = 'assets/ships/release/parts/';

/**
 * The dock shoulder plate (master art/masters/helios): a 1024x128 riveted strip of navy plate, bone
 * panels and orange hazard chevrons. It lays along the shuttle dock's shoulders only — the stand-in
 * dock's side rails and the authored dock's own shoulder materials (its part row's `shoulderMaterials`)
 * — on strip coordinates projected from each piece's own box, multiplied by that piece's vertex tint.
 * Every other surface, the gantry's and dock hall's own warning paint included, keeps its baked paint.
 */
export const HARBOUR_SHOULDER_PLATE_URL = '/assets/background/helios-dock-shoulder-x3.webp';
/** The strip's length over its height: one repeat spans eight shoulder widths. */
export const HARBOUR_SHOULDER_STRIP_ASPECT = 8;
/** Vertex tint under the plate: warm neutral, so the plate's own paint carries at harbour depth. */
export const HARBOUR_SHOULDER_TINT = 0xe8e2d6;
const SHOULDER_ANISOTROPY = 4;

/** Sampling for the plate: sRGB paint, repeating along the strip, clamped across it, trilinear mips. */
export function configureShoulderPlateTexture(texture) {
  texture.name = 'SF_HarbourShoulderPlate';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = SHOULDER_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

// One sampler cell shared by every harbour material: it holds the strip's mean colour until the
// image decodes, then the plate itself, so no underlay ever recompiles or draws a black shoulder.
const shoulderPlate = { value: null };
export function harbourShoulderPlateCell() {
  if (shoulderPlate.value) return shoulderPlate;
  const mean = new THREE.DataTexture(new Uint8Array([90, 83, 72, 255]), 1, 1);
  mean.colorSpace = THREE.SRGBColorSpace;
  mean.needsUpdate = true;
  shoulderPlate.value = mean;
  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    new THREE.TextureLoader().loadAsync(HARBOUR_SHOULDER_PLATE_URL).then((texture) => {
      shoulderPlate.value = configureShoulderPlateTexture(texture);
      mean.dispose();
    }, () => {});
  }
  return shoulderPlate;
}

export const HARBOUR_UNDERLAY_PARTS = Object.freeze({
  place_maintenance_gantry: Object.freeze({
    file: 'places/place_maintenance_gantry.glb', scale: 0.35, paint: 0x93a7ba,
  }),
  place_shuttle_dock: Object.freeze({
    file: 'places/place_shuttle_dock.glb', scale: 0.25, paint: 0x8299ad,
    // The dock's shoulders wear the hazard plate: its structural alloy (the frame under the deck, the
    // cradle ties, the mast head) and its own hazard-stripe trim. Selected by material, the one name an
    // authored render package keeps once it batches the dock's primitives per material. No other
    // harbour part names any, so the gantry's and dock hall's Material_Warning keep their paint.
    shoulderMaterials: Object.freeze(['esk_struct_alloy', 'esk_hazard_stripe']),
  }),
  place_dock_interior: Object.freeze({
    file: 'places/place_dock_interior.glb', scale: 0.2, paint: 0x73879c,
  }),
});

/**
 * Longest-axis span (authored units) each part is normalised to before the
 * brief's per-part instance scale applies. The authored places are
 * dressing-sized in the world (partsLibrary place rows: placeScale 1 at a
 * 12 WU dressing radius; the release bounds are ~19 WU for the gantry, ~52 WU
 * for the dock interior), not building-sized — at scale 0.35/0.25/0.2 raw
 * they would read a few WU wide at 900–2400 WU out and vanish. The stand-in
 * geometries are built to these spans, so authored geometry is fitted to the
 * same envelope and the swap does not shrink the harbour.
 */
export const HARBOUR_TARGET_SPAN_WU = Object.freeze({
  place_maintenance_gantry: 150,
  place_shuttle_dock: 150,
  place_dock_interior: 170,
});

/** Scale a merged authored geometry so its longest axis spans targetSpan. */
export function fitHarbourSpan(geometry, targetSpan) {
  if (!geometry || !(targetSpan > 0)) return geometry;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box || box.isEmpty()) return geometry;
  const size = new THREE.Vector3();
  box.getSize(size);
  const longest = Math.max(size.x, size.y, size.z);
  if (!(longest > 0) || !Number.isFinite(longest)) return geometry;
  const factor = targetSpan / longest;
  if (Math.abs(factor - 1) > 1e-9) geometry.scale(factor, factor, factor);
  return geometry;
}

export const HARBOUR_UNDERLAY_BY_SECTOR = Object.freeze({
  sector_helios_prime: Object.freeze({
    stationAnchorId: 'station_helios',
    routes: HELIOS_HARBOUR_ROUTES,
    parts: Object.freeze(Object.keys(HARBOUR_UNDERLAY_PARTS)),
    count: 24,
    // 240–720 WU out, clear of the station's ~125 WU hub envelope. The brief's
    // 900–2400 band never enters the chase frustum (camera distance ~144,
    // roughly 300 WU across) anywhere near the station — the F-finish still
    // (adv-helios-station-t500) showed an empty frame with the ring mounted.
    // This band is what a player actually passes over on the arrival route.
    radius: Object.freeze([240, 720]),
    y: Object.freeze([-120, -40]),
  }),
});

/** The harbour-underlay data row for a sector, or null (no underlay there). */
export function harbourUnderlayRow(sectorId) {
  return sectorId && HARBOUR_UNDERLAY_BY_SECTOR[sectorId] || null;
}

/** Linear fade factor toward the background colour at a camera distance (WU). */
export function harbourFadeAt(distanceWU) {
  const d = Number.isFinite(distanceWU) ? distanceWU : HARBOUR_FADE_FAR_WU;
  const t = (d - HARBOUR_FADE_NEAR_WU) / (HARBOUR_FADE_FAR_WU - HARBOUR_FADE_NEAR_WU);
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function stationCentreFor(sectorId, row) {
  const anchors = SECTOR_ANCHORS && SECTOR_ANCHORS[sectorId];
  const station = anchors && Array.isArray(anchors.stations)
    ? anchors.stations.find((s) => s && s.id === row.stationAnchorId) : null;
  const pos = station && station.pos;
  // Anchor pos is sector-local; compose the sector origin so the centre is
  // the station's galactic-global position the sim spawns it at (Helios's
  // origin is zero today, so its centre is unchanged).
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)
    ? sectorLocalToGlobalForSector(pos, sectorId) : { x: 0, z: 0 };
}

/**
 * Deterministic placement for one sector: a ring of `row.count` instances
 * (part = parts[i % parts.length], angle/radius/depth/yaw from
 * mulberry32(hash32(sectorId, i))) and fixed traffic paths below the apron.
 * Pure plan data — building the meshes reads it, nothing
 * mutates it. Returns null for sectors without an underlay row.
 */
export function planHarbourUnderlay(sectorId, centreOverride = null) {
  const row = harbourUnderlayRow(sectorId);
  if (!row) return null;
  const centre = centreOverride
    && Number.isFinite(centreOverride.x) && Number.isFinite(centreOverride.z)
    ? { x: centreOverride.x, z: centreOverride.z }
    : stationCentreFor(sectorId, row);
  const [radiusMin, radiusMax] = row.radius;
  const [yMin, yMax] = row.y;
  const instances = [];
  for (let i = 0; i < row.count; i++) {
    const rng = mulberry32(hash32(sectorId, i));
    const angle = (i / row.count) * Math.PI * 2
      + (rng() - 0.5) * (Math.PI * 2 / row.count) * 0.9;
    const radius = radiusMin + rng() * (radiusMax - radiusMin);
    const y = yMin + rng() * (yMax - yMin);
    const yaw = rng() * Math.PI * 2;
    instances.push(Object.freeze({
      partId: row.parts[i % row.parts.length],
      angle, radius, y, yaw,
      x: centre.x + Math.cos(angle) * radius,
      z: centre.z + Math.sin(angle) * radius,
    }));
  }
  return Object.freeze({
    sectorId, row,
    centre: Object.freeze(centre),
    instances: Object.freeze(instances),
  });
}

// ---------------------------------------------------------------------------
// Geometry: authored parts merged to one geometry per part (vertex colours
// baked from the authored materials), with shaped stand-ins as the fallback
// while a decode is pending or unavailable — the engine's usual bargain.
// ---------------------------------------------------------------------------

function primitiveLod(primitive) {
  const tag = primitive && primitive.tags && primitive.tags.lod;
  if (tag) return String(tag).toLowerCase();
  const match = /LOD([012])[_-]/i.exec(String(primitive && primitive.name || ''));
  return match ? `lod${match[1]}` : null;
}

/**
 * Write the strip coordinates every harbour piece carries (`shoulderUv`: u, v, mask) and drop the
 * authored atlas uv the underlay never samples. A shoulder piece is split into its connected
 * islands (authored render packages merge every primitive of one material into a single batch),
 * and each island gets coordinates box-projected from its own bounds: top faces run the strip along
 * the island's long horizontal axis with v across its width, long side faces take v up the height,
 * end caps show the strip's chevron end. Every run holds a whole number of repeats (at the face's
 * own strip height, at least one) so it starts and ends on a chevron; a short island squeezes one
 * strip into hazard bands. Every other piece gets mask 0 (never samples the plate).
 */
export function applyShoulderStrip(geometry, isShoulder) {
  const position = geometry.getAttribute('position');
  if (!position) return geometry;
  if (geometry.getAttribute('uv')) geometry.deleteAttribute('uv');
  const out = new Float32Array(position.count * 3);
  if (isShoulder) {
    const islands = new Map();
    const ids = shoulderIslandIds(geometry);
    for (let i = 0; i < position.count; i++) {
      const members = islands.get(ids[i]);
      if (members) members.push(i); else islands.set(ids[i], [i]);
    }
    const normal = geometry.getAttribute('normal');
    for (const members of islands.values()) projectShoulderIsland(position, normal, members, out);
  }
  geometry.setAttribute('shoulderUv', new THREE.BufferAttribute(out, 3));
  return geometry;
}

/** Union-find over welded positions and triangles: one root id per connected island. */
function shoulderIslandIds(geometry) {
  const position = geometry.getAttribute('position');
  const count = position.count;
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  const find = (i) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  const union = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  const welded = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(position.getX(i) * 1e4)},${Math.round(position.getY(i) * 1e4)},${Math.round(position.getZ(i) * 1e4)}`;
    const first = welded.get(key);
    if (first === undefined) welded.set(key, i); else union(first, i);
  }
  const index = geometry.index;
  const corners = index ? index.count : count;
  for (let t = 0; t + 2 < corners; t += 3) {
    const a = index ? index.getX(t) : t;
    union(a, index ? index.getX(t + 1) : t + 1);
    union(a, index ? index.getX(t + 2) : t + 2);
  }
  const ids = new Int32Array(count);
  for (let i = 0; i < count; i++) ids[i] = find(i);
  return ids;
}

function projectShoulderIsland(position, normal, members, out) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const i of members) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const alongX = (maxX - minX) >= (maxZ - minZ);
  const length = Math.max(1e-6, alongX ? maxX - minX : maxZ - minZ);
  const width = Math.max(1e-6, alongX ? maxZ - minZ : maxX - minX);
  const height = Math.max(1e-6, maxY - minY);
  const uPerUnitFor = (stripHeight) =>
    Math.max(1, Math.round(length / (HARBOUR_SHOULDER_STRIP_ASPECT * stripHeight))) / length;
  const topUPerUnit = uPerUnitFor(width);
  const sideUPerUnit = uPerUnitFor(height);
  for (const i of members) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const along = alongX ? x - minX : z - minZ;
    const across = alongX ? z - minZ : x - minX;
    const nx = normal ? Math.abs(normal.getX(i)) : 0;
    const ny = normal ? Math.abs(normal.getY(i)) : 1;
    const nz = normal ? Math.abs(normal.getZ(i)) : 0;
    const nAlong = alongX ? nx : nz;
    const nAcross = alongX ? nz : nx;
    let u, v;
    if (ny >= nAlong && ny >= nAcross) {
      u = along * topUPerUnit; v = across / width;
    } else if (nAcross >= nAlong) {
      u = along * sideUPerUnit; v = (y - minY) / height;
    } else {
      u = (across / width) / HARBOUR_SHOULDER_STRIP_ASPECT; v = (y - minY) / height;
    }
    out[i * 3] = u;
    out[i * 3 + 1] = v;
    out[i * 3 + 2] = 1;
  }
}

function isShoulderPrimitive(primitive, shoulderMaterials) {
  const name = String(primitive && primitive.material && primitive.material.name || '');
  return !!(shoulderMaterials && name && shoulderMaterials.includes(name));
}

/**
 * Authored parts ship quantized (KHR_mesh_quantization): normalized int positions and normals whose
 * dequantization lives in the node transform. Widen them to float so the primitive's matrix and the
 * span fit can move them (a normalized attribute clamps every write back inside -1..1).
 */
function widenToFloat(geometry, name) {
  const attribute = geometry.getAttribute(name);
  if (!attribute) return;
  if (!attribute.isInterleavedBufferAttribute && !attribute.normalized
    && attribute.array instanceof Float32Array) return;
  const { count, itemSize } = attribute;
  const values = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < itemSize; c++) values[i * itemSize + c] = attribute.getComponent(i, c);
  }
  geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
}

const _primitiveMatrix = new THREE.Matrix4();

function bakeVertexColors(geometry, material, fallbackPaint) {
  const position = geometry.getAttribute('position');
  if (!position) return;
  const base = material && material.color && material.color.isColor
    ? material.color : new THREE.Color(fallbackPaint);
  const existing = geometry.getAttribute('color');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const vr = existing ? existing.getX(i) : 1;
    const vg = existing ? existing.getY(i) : 1;
    const vb = existing ? existing.getZ(i) : 1;
    colors[i * 3] = base.r * vr;
    colors[i * 3 + 1] = base.g * vg;
    colors[i * 3 + 2] = base.b * vb;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function normalizePrimitiveGeometry(source, material, fallbackPaint, shoulder = false, matrix = null) {
  if (!source || !source.isBufferGeometry) return null;
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  geometry.morphAttributes = {};
  geometry.morphTargetsRelative = false;
  geometry.clearGroups();
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'color') {
      geometry.deleteAttribute(name);
    }
  }
  widenToFloat(geometry, 'position');
  widenToFloat(geometry, 'normal');
  // The record's matrix places the primitive in the part (and dequantizes it): bake it in.
  if (matrix) geometry.applyMatrix4(matrix.isMatrix4 ? matrix : _primitiveMatrix.fromArray(matrix));
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  applyShoulderStrip(geometry, shoulder);
  bakeVertexColors(geometry, shoulder ? { color: new THREE.Color(HARBOUR_SHOULDER_TINT) } : material, fallbackPaint);
  return geometry;
}

/**
 * One merged geometry (one draw when instanced) from an authored part record
 * ({ primitives: [{ name, tags, geometry, material, matrix }] }): LOD0
 * primitives plus untagged ones, each widened from its quantized storage and
 * placed by its matrix, material colours baked to vertex colours, shoulder
 * primitives (a material named in the part's `shoulderMaterials`) on the
 * plate.
 * Returns null when the record carries nothing usable — the caller keeps the
 * stand-in geometry.
 */
export function authoredGeometryForPart(record, fallbackPaint = 0x8fa3b8, shoulderMaterials = null) {
  const primitives = record && Array.isArray(record.primitives) ? record.primitives : null;
  if (!primitives || !primitives.length) return null;
  const hasLod0 = primitives.some((p) => primitiveLod(p) === 'lod0');
  const pieces = [];
  for (const primitive of primitives) {
    const lod = primitiveLod(primitive);
    if (hasLod0 && lod !== null && lod !== 'lod0') continue;
    const piece = normalizePrimitiveGeometry(
      primitive && primitive.geometry, primitive && primitive.material, fallbackPaint,
      isShoulderPrimitive(primitive, shoulderMaterials), primitive && primitive.matrix);
    if (piece) pieces.push(piece);
  }
  if (!pieces.length) return null;
  const merged = pieces.length === 1 ? pieces[0] : mergeCompatibleGeometries(pieces);
  if (!merged) {
    for (const piece of pieces) piece.dispose();
    return null;
  }
  for (const piece of pieces) if (piece !== merged) piece.dispose();
  return merged;
}

function colouredBox(pieces, width, height, depth, x, y, z, hex, yaw = 0, shoulder = false) {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  if (yaw) geometry.rotateY(yaw);
  geometry.translate(x, y, z);
  applyShoulderStrip(geometry, shoulder);
  bakeVertexColors(geometry, { color: new THREE.Color(shoulder ? HARBOUR_SHOULDER_TINT : hex) }, hex);
  pieces.push(geometry);
}

/**
 * Shaped stand-in per part, sized near the authored parts so the brief's
 * per-part scales read the same. Built fresh on each call (the handle owns
 * and disposes it); authored geometry replaces it once decoded.
 */
export function fallbackGeometryForPart(partId) {
  const pieces = [];
  if (partId === 'place_maintenance_gantry') {
    colouredBox(pieces, 10, 44, 10, -62, 22, 0, 0x5f7387);
    colouredBox(pieces, 10, 44, 10, 62, 22, 0, 0x5f7387);
    colouredBox(pieces, 150, 9, 12, 0, 46, 0, 0x93a7ba);
    colouredBox(pieces, 150, 5, 6, 0, 37, 0, 0x75889c);
    colouredBox(pieces, 90, 4, 4, 0, 18, 0, 0x5f7387, 0.5);
    colouredBox(pieces, 90, 4, 4, 0, 18, 0, 0x5f7387, -0.5);
    colouredBox(pieces, 14, 10, 12, 40, 53, 0, 0xb9c8d6);
    colouredBox(pieces, 130, 2, 2, 0, 51.5, 6.5, 0xffb45e);
  } else if (partId === 'place_shuttle_dock') {
    // Keep the cradle open down the centre, flanked by landing guides
    // and a machinery bay. Still one geometry when the part is streaming.
    colouredBox(pieces, 144, 7, 56, 0, 3.5, 0, 0x293445);
    colouredBox(pieces, 44, 15, 42, -42, 14, 0, 0x485771);
    colouredBox(pieces, 34, 3, 28, -45, 23, 0, 0x8898a0);
    colouredBox(pieces, 22, 4, 14, -45, 26, 0, 0x253243);
    // The side rails are the dock's shoulders: hazard plate (the strip brings its own orange).
    for (const side of [-1, 1]) {
      colouredBox(pieces, 150, 13, 9, 0, 9, side * 28, 0x5f7281, 0, true);
      colouredBox(pieces, 14, 17, 12, 60, 9, side * 25, 0x9caeae);
      colouredBox(pieces, 24, 5, 6, -37, 16, side * 24, 0xb3512a);
    }
    for (const x of [3, 26, 49]) colouredBox(pieces, 20, 2, 29, x, 8, 0, 0x526473);
  } else {
    colouredBox(pieces, 170, 9, 62, 0, 4.5, 0, 0x73879c);
    colouredBox(pieces, 170, 14, 5, 0, 16, -28, 0x5f7387);
    colouredBox(pieces, 170, 14, 5, 0, 16, 28, 0x5f7387);
    for (const x of [-60, -20, 20, 60]) colouredBox(pieces, 8, 16, 58, x, 15, 0, 0x93a7ba);
    colouredBox(pieces, 10, 20, 62, 80, 14, 0, 0x687d92);
  }
  const merged = pieces.length === 1 ? pieces[0] : mergeCompatibleGeometries(pieces);
  if (!merged) throw new Error(`harbour underlay fallback merge failed for ${partId}`);
  for (const piece of pieces) if (piece !== merged) piece.dispose();
  return merged;
}

// ---------------------------------------------------------------------------
// Material: one lit vertex-colour standard material for all three parts,
// with the brief's linear 1400–2400 WU fade to the background colour mixed
// in after the fog chunk (output space, exactly where THREE mixes its own
// fog colour). Scene fog stays off for these materials so the fade curve is
// the specified one, not FogExp2's. Shoulder pieces multiply the dock
// shoulder plate into their diffuse (mask from shoulderUv.z), still tinted
// by the vertex colour that follows the map chunk.
// ---------------------------------------------------------------------------

function setUnderlayBackground(uniform, backgroundColor) {
  if (!uniform || !backgroundColor) return;
  const color = backgroundColor.isColor ? backgroundColor : new THREE.Color(backgroundColor);
  color.getRGB(uniform.value, THREE.SRGBColorSpace);
}

function createUnderlayMaterial(backgroundColor) {
  const fadeUniform = { value: new THREE.Color(0x000000) };
  setUnderlayBackground(fadeUniform, backgroundColor);
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.85, metalness: 0.25, fog: false,
  });
  material.name = 'SF_HarbourUnderlay';
  material.customProgramCacheKey = () => 'sf-harbour-underlay-fade-v2';
  const plate = harbourShoulderPlateCell();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uUnderlayBg = fadeUniform;
    shader.uniforms.uShoulderPlate = plate;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>',
        '#include <common>\nvarying float vUnderlayViewDist;\nattribute vec3 shoulderUv;\nvarying vec3 vShoulderUv;')
      .replace('#include <project_vertex>',
        '#include <project_vertex>\nvUnderlayViewDist = length( mvPosition.xyz );\nvShoulderUv = shoulderUv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>',
        '#include <common>\nvarying float vUnderlayViewDist;\nuniform vec3 uUnderlayBg;\nvarying vec3 vShoulderUv;\nuniform sampler2D uShoulderPlate;')
      .replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.rgb *= mix( vec3( 1.0 ), texture2D( uShoulderPlate, vShoulderUv.xy ).rgb, vShoulderUv.z );`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
gl_FragColor.rgb = mix( gl_FragColor.rgb, uUnderlayBg,
  clamp( ( vUnderlayViewDist - ${HARBOUR_FADE_NEAR_WU}.0 )
    / ${HARBOUR_FADE_FAR_WU - HARBOUR_FADE_NEAR_WU}.0, 0.0, 1.0 ) );`);
  };
  return { material, fadeUniform };
}

// ---------------------------------------------------------------------------
// Build / update / sync / dispose. One handle per mounted sector; update()
// is allocation-free (handle-owned scratch, analytic tug positions).
// ---------------------------------------------------------------------------

function setInstanceMatrix(scratch, centre, mesh, index, inst, scale, sweepYaw) {
  scratch.euler.set(0, inst.yaw + sweepYaw, 0);
  scratch.quaternion.setFromEuler(scratch.euler);
  scratch.position.set(inst.x - centre.x, inst.y, inst.z - centre.z);
  scratch.scale.set(scale, scale, scale);
  scratch.matrix.compose(scratch.position, scratch.quaternion, scratch.scale);
  mesh.setMatrixAt(index, scratch.matrix);
}

const TAU = 2 * Math.PI;
const LANTERN_PERIOD = 90;
const TOWER_X = -116;
const TOWER_Z = -12;
const TOWER_PITCH = -0.42;
const LANTERN_LIGHT = Object.freeze({
  color: 0xffe1ab, ambient: 0x513624, intensity: 2.8, specular: 7, sharpness: 15,
  // Reflect toward the chase view from the inclined glass face.
  direction: Object.freeze([0.04, 0.85, -0.525]),
});

// Every piece is a cut of the same stock. Store each moving assembly in its
// own local coordinates so one rigid pose moves the hull and all its lamps.
function buildHarbourDetails(plan, root) {
  const pieces = [];
  const rows = [];
  const traffic = [];
  const white = 0xe4f4ff, steel = 0x40536a, glass = 0x325575, brass = 0xee9a40;
  function bar(x, y, z, w, h, d, color, glow = 0, yaw = 0) {
    const local = new THREE.Matrix4().makeRotationY(yaw);
    local.scale(new THREE.Vector3(w, h, d)).setPosition(x, y, z);
    pieces.push({ local, color, glow });
  }

  // The tower leans out from the deep quay. White fins flank a recessed
  // glass ledger, stepped back twice before the split crown and needle.
  bar(0, 0, 0, 47, 10, 14, steel);
  bar(0, 5, 0, 39, 2, 9, white);
  bar(0, 7, 0, 31, 2, 2, brass, 0.5);
  for (let tier = 0; tier < 3; tier++) {
    const z = 22 + tier * 31;
    const width = 32 - tier * 6;
    bar(0, 0, z, width, 8, 31, glass);
    bar(0, 4, z + 14, width, 2, 2.4, white);
    for (const side of [-1, 1]) {
      bar(side * (width / 2 - 1), 4, z, 2.3, 4, 32, white, 0.12);
      bar(side * (width / 2 + 1), 1, z - 2, 1.5, 3, 27, steel);
    }
    for (let floor = 0; floor < 5; floor++) {
      const along = z - 12 + 5.7 * floor;
      const first = pieces.length;
      const desks = 8 - tier * 2;
      for (let i = 0; i < desks; i++) {
        bar((i - (desks - 1) / 2) * 3.5, 4.4, along, 2.6, 1, 2, 0xffde95, 1.75);
      }
      rows.push({ first, desks });
    }
  }
  bar(0, 0, 106, 12, 7, 14, white);
  bar(0, 4, 108, 4, 2, 22, glass);
  bar(-3, 3, 119, 2.4, 3, 32, white, 0.2);
  bar(4, 3, 116, 1.6, 3, 20, white);
  bar(-3, 3, 135, 2.5, 3, 2, 0x86faff, 2);
  const tower = { first: 0, end: pieces.length };

  // Broken solar wings. Lost panels expose the spine, one rack hangs
  // askew, and a detached sliver still turns with the array.
  const mirror = { first: pieces.length };
  bar(0, 0, 0, 112, 2, 3, brass);
  bar(0, 2, 0, 12, 6, 11, steel);
  bar(0, 6, 0, 6, 2, 6, white, 0.75);
  for (let i = -4; i <= 4; i++) {
    if (i === 0 || i === 3) continue;
    for (const side of [-1, 1]) {
      if ((i === -2 && side < 0) || (i === 4 && side > 0)) continue;
      const yaw = i === 4 ? 0.45 : 0;
      bar(i * 13, 0, side * 10, 12, 1, 17, steel, 0, yaw);
      bar(i * 13, 0.8, side * 10, 10, 0.8, 15, i % 2 ? 0x8fbed9 : 0x6392b5, 0.08, yaw);
    }
  }
  bar(62, -4, 16, 8, 1, 10, 0x96b7cb, 0, -0.74);
  mirror.end = pieces.length;

  for (const route of plan.row.routes) {
    for (let i = 0; i < route.count; i++) {
      const first = pieces.length;
      if (route.tug) {
        bar(0, 0, 0, 10, 5, 6, brass);
        bar(1, 3, 0, 5, 2, 4, white);
        bar(3, 4, 0, 1.5, 1, 4, 0x7adfff, 1.8);
        for (const side of [-1, 1]) {
          bar(1, 0, side * 4, 15, 3, 2.4, steel);
          bar(8, 0, side * 4, 2, 4, 3, brass);
          bar(-6, 0, side * 4, 2, 3, 2, 0xff9f37, 2.5);
        }
      } else {
        bar(0, 0, 0, 6, 2, 2.6, steel);
        bar(1.6, 1, 0, 2.5, 2, 2.6, route.speed > 0 ? 0xffb552 : 0x70e9ff, 3);
        bar(-3, 0, 0, 1.4, 1.5, 1.6, white, 1);
      }
      traffic.push({ first, end: pieces.length, route, phase: route.phase + i * TAU / route.count });
    }
  }

  const geometry = new THREE.BoxGeometry();
  geometry.setAttribute('lampGain', new THREE.InstancedBufferAttribute(
    Float32Array.from(pieces, p => p.glow), 1));
  const material = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.42, fog: false });
  material.name = 'SF_HarbourGlass';
  material.customProgramCacheKey = () => 'sf-harbour-glass-v1';
  material.onBeforeCompile = shader => {
    installNocturneProbeShader(shader);
    shader.vertexShader = 'attribute float lampGain; varying float vLamp;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLamp = lampGain;');
    shader.fragmentShader = 'varying float vLamp;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vLamp;');
  };
  const mesh = new THREE.InstancedMesh(geometry, material, pieces.length);
  mesh.name = 'Helios_Directorate_Lantern_Traffic';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const tint = new THREE.Color();
  for (let i = 0; i < pieces.length; i++) mesh.setColorAt(i, tint.setHex(pieces[i].color));
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  // Bound the full swept paths, including the rotating mirror.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(-110, -100, 0), 340);
  root.add(mesh);
  const details = {
    mesh, pieces, rows, traffic, mirror, pose: new THREE.Matrix4(), matrix: new THREE.Matrix4(),
    ships: [], lastLedger: -Infinity, tint,
    field: { root, center: new THREE.Vector3(), radii: new THREE.Vector3(134, 2400, 6500), profile: LANTERN_LIGHT },
  };
  details.pose.makeRotationX(TOWER_PITCH).setPosition(TOWER_X, -90, TOWER_Z);
  poseAssembly(details, tower);
  // Read the pitched desks once, in station space, from the same transforms we draw.
  for (const row of rows) {
    mesh.getMatrixAt(row.first, details.matrix);
    const m = details.matrix.elements;
    row.z = m[14];
    row.halfSpan = TOWER_X - m[12] + m[0] * 0.5;
  }
  return details;
}

function poseAssembly(details, assembly) {
  for (let i = assembly.first; i < assembly.end; i++) {
    details.mesh.setMatrixAt(i, details.matrix.multiplyMatrices(details.pose, details.pieces[i].local));
  }
}

// Sample the live ship lane at 10 Hz. A passing hull closes only the desks
// below its track, independently of the rolling shift change.
function updateLedger(handle, state) {
  const { plan, details, elapsed } = handle;
  const { rows, ships, mesh, tint } = details;
  if (elapsed >= details.lastLedger && elapsed - details.lastLedger < 0.1) return;
  details.lastLedger = elapsed;
  if (state?.entityList) queryTypes(state, 'ship', ships);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let clearance = Infinity;
    for (let j = 0; j < ships.length; j++) {
      const ship = ships[j];
      if (!ship.pos || ship.docked || ship.alive === false) continue;
      const dx = Math.max(0, Math.abs(ship.pos.x - plan.centre.x - TOWER_X) - row.halfSpan);
      const dz = ship.pos.z - plan.centre.z - row.z;
      const radius = ship.radius || 0;
      if (dx > radius + 22 || Math.abs(dz) > radius + 22) continue;
      clearance = Math.min(clearance, Math.sqrt(dx * dx + dz * dz) - radius);
    }
    const shift = (elapsed / 32 + i * 0.137) % 1;
    const duty = THREE.MathUtils.smoothstep(shift, 0.18, 0.24) * (1 - THREE.MathUtils.smoothstep(shift, 0.94, 1));
    const light = duty * THREE.MathUtils.smoothstep(clearance, 10, 22);
    tint.setHex(0xffde95).multiplyScalar(light);
    for (let j = 0; j < row.desks; j++) mesh.setColorAt(row.first + j, tint);
  }
  ships.length = 0;
  mesh.instanceColor.needsUpdate = true;
}

function updateHarbourDetails(handle, state) {
  const { details, elapsed, group } = handle;
  const { pose, mesh, field, mirror, traffic } = details;
  const turn = (elapsed / LANTERN_PERIOD) % 1;
  pose.makeRotationY(turn * TAU + 0.35).setPosition(-236, -168, 170);
  poseAssembly(details, mirror);
  // One long, feathered reflection traverses the entire sector per turn.
  // Wrap beyond the world edge. Only the existing Nocturne pass lights solids.
  const sweep = ((turn + 0.5) % 1 - 0.5) * 10400 - 172;
  field.center.set(group.position.x + sweep, 0, group.position.z);
  for (let i = 0; i < traffic.length; i++) {
    const craft = traffic[i];
    const r = craft.route;
    const a = craft.phase + elapsed * r.speed / r.rx;
    const c = Math.cos(a), s = Math.sin(a);
    const dx = -r.rx * s, dz = r.rz * c + dx * r.slope;
    pose.makeRotationY(Math.atan2(-dz * r.speed, dx * r.speed));
    pose.setPosition(r.x + c * r.rx, r.y, r.z + s * r.rz + c * r.rx * r.slope);
    poseAssembly(details, craft);
  }
  mesh.instanceMatrix.needsUpdate = true;
  updateLedger(handle, state);
}

/**
 * Project the harbour root into the current render frame. The plan centre is
 * the station's galactic-global position (Helios sector origin is zero), but
 * Three.js scene space is frame-local: the station mesh lands at
 * globalToFrame(station.pos, world.frameOrigin) via the renderer's frame
 * membrane, so the root must go through that same transform or a rebase
 * (e.g. arriving from Ceres with the origin snapped to x=-4096) leaves the
 * gantries and tug lights 4096 WU away from the station. Copies the origin
 * onto the handle so later in-place mutation of world.frameOrigin cannot
 * move the root until the next placement.
 */
function placeHarbourGroupInFrame(handle, frameOrigin) {
  const origin = handle.frameOrigin;
  const x = frameOrigin && Number.isFinite(frameOrigin.x) ? frameOrigin.x : 0;
  const z = frameOrigin && Number.isFinite(frameOrigin.z) ? frameOrigin.z : 0;
  if (origin.x === x && origin.z === z) return handle;
  origin.x = x;
  origin.z = z;
  const local = globalToFrame(handle.plan.centre, origin, handle._frameScratch);
  handle.group.position.set(local.x, 0, local.z);
  handle.group.updateMatrix();
  return handle;
}

function fixedHarbourCells(group, meshes) {
  const fixed = [];
  for (const [partId, mesh] of meshes) {
    if (partId !== 'place_maintenance_gantry') fixed.push(mesh);
  }
  return createStaticWorldCells(group, fixed);
}

/**
 * Build the underlay group for a sector (stand-in geometry unless
 * options.geometries supplies authored merged geometry per part — ownership
 * transfers to the handle). options.frameOrigin (world.frameOrigin shape)
 * projects the root into the current render frame. Returns null when the
 * sector has no row.
 */
export function buildHarbourUnderlay(sectorId, options = {}) {
  const plan = options.plan && options.plan.sectorId === sectorId
    ? options.plan : planHarbourUnderlay(sectorId, options.centre);
  if (!plan) return null;
  const { material, fadeUniform } = createUnderlayMaterial(options.backgroundColor);
  const group = new THREE.Group();
  group.visible = options.state?.run?.kind !== 'survival';
  group.name = `HarbourUnderlay_${sectorId}`;
  group.userData = { harbourUnderlay: true, sectorId };
  // Frame-local root placement happens in placeHarbourGroupInFrame once the
  // handle exists; never mount the group at global coordinates.
  const scratch = {
    matrix: new THREE.Matrix4(), quaternion: new THREE.Quaternion(),
    euler: new THREE.Euler(), position: new THREE.Vector3(), scale: new THREE.Vector3(),
  };
  const meshes = new Map();
  const gantryRows = [];
  for (const partId of plan.row.parts) {
    const part = HARBOUR_UNDERLAY_PARTS[partId];
    const geometry = options.geometries && options.geometries[partId]
      || fallbackGeometryForPart(partId);
    const perPart = plan.instances.filter((inst) => inst.partId === partId);
    const mesh = new THREE.InstancedMesh(geometry, material, perPart.length);
    mesh.name = `HarbourUnderlay_${partId}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    if (partId === 'place_maintenance_gantry') mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    perPart.forEach((inst, index) => {
      setInstanceMatrix(scratch, plan.centre, mesh, index, inst, part.scale, 0);
      if (partId === 'place_maintenance_gantry') gantryRows.push(Object.freeze({ index, inst }));
    });
    meshes.set(partId, mesh);
    group.add(mesh);
  }
  const details = buildHarbourDetails(plan, group);
  const handle = {
    sectorId, plan, group, meshes, material, fadeUniform,
    staticCells: fixedHarbourCells(group, meshes),
    details,
    elapsed: 0, disposed: false, authoredParts: new Set(),
    frameOrigin: { x: NaN, z: NaN }, _frameScratch: { x: 0, z: 0 },
    _scratch: scratch, gantryRows: Object.freeze(gantryRows),
    update(dtSeconds, backgroundColor, frameOrigin) {
      updateHarbourUnderlay(this, dtSeconds, backgroundColor, frameOrigin);
    },
    dispose() { disposeHarbourUnderlay(this); },
  };
  placeHarbourGroupInFrame(handle, options.frameOrigin || null);
  // All motion lives in instance buffers, never the carrier transforms.
  for (const carrier of group.children) {
    carrier.matrixAutoUpdate = false;
    carrier.updateMatrix();
    carrier.sfOwnStaticWorld?.();
  }
  freezeStaticTransformRoot(group);
  updateHarbourDetails(handle, options.state);
  return handle;
}

/**
 * Advance gantry sweep and tug loops; refresh the fade background if given.
 * When frameOrigin is supplied (the live background passes
 * state.world.frameOrigin every frame) the root is reprojected through
 * globalToFrame, so a frame-origin rebase lands it on the station in the
 * same presented frame instead of a frame displaced by the rebase delta.
 */
export function updateHarbourUnderlay(handle, dtSeconds, backgroundColor = null, frameOrigin = null, state = null, worldTime = null) {
  if (!handle || handle.disposed) return handle;
  const dt = Number.isFinite(dtSeconds) ? Math.min(0.25, Math.max(0, dtSeconds)) : 0;
  const previous = handle.elapsed;
  handle.elapsed = Number.isFinite(worldTime) ? worldTime : previous + dt;
  if (frameOrigin) placeHarbourGroupInFrame(handle, frameOrigin);
  if (backgroundColor) setUnderlayBackground(handle.fadeUniform, backgroundColor);
  if (handle.elapsed !== previous && handle.gantryRows.length) {
    const mesh = handle.meshes.get('place_maintenance_gantry');
    const scale = HARBOUR_UNDERLAY_PARTS.place_maintenance_gantry.scale;
    const sweep = handle.elapsed * HARBOUR_GANTRY_SWEEP_RAD_S;
    for (const row of handle.gantryRows) {
      setInstanceMatrix(handle._scratch, handle.plan.centre, mesh, row.index, row.inst, scale, sweep);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  updateHarbourDetails(handle, state);
  return handle;
}

/** Swap authored merged geometry in per part; stand-ins are disposed. */
export function applyHarbourUnderlayGeometries(handle, geometries) {
  if (!handle || handle.disposed || !geometries) return handle;
  let refit = false;
  for (const [partId, geometry] of Object.entries(geometries)) {
    const mesh = handle.meshes.get(partId);
    if (!mesh || !geometry || mesh.geometry === geometry) continue;
    const fitted = fitHarbourSpan(geometry, HARBOUR_TARGET_SPAN_WU[partId]);
    if (partId !== 'place_maintenance_gantry') refit = true;
    const previous = mesh.geometry;
    mesh.geometry = fitted;
    if (previous) previous.dispose();
    handle.authoredParts.add(partId);
  }
  if (refit) handle.staticCells.refreshBounds();
  return handle;
}

/** Load and merge the authored part for each row part via loadPart(part). */
export async function loadHarbourUnderlayTemplates(sectorId, loadPart) {
  const row = harbourUnderlayRow(sectorId);
  const out = {};
  if (!row || typeof loadPart !== 'function') return out;
  await Promise.all(row.parts.map(async (partId) => {
    const part = HARBOUR_UNDERLAY_PARTS[partId];
    let record = null;
    try { record = await loadPart(part); } catch { record = null; }
    const geometry = authoredGeometryForPart(record, part.paint, part.shoulderMaterials || null);
    if (geometry) out[partId] = geometry;
  }));
  return out;
}

/**
 * Mount the underlay for a sector in a scene, disposing the previous handle
 * when the sector changed. Stand-ins mount immediately; authored geometry
 * swaps in when loadPart settles. options.frameOrigin projects the root
 * into the current render frame on mount and on reuse. Returns the live
 * handle or null.
 */
export function syncHarbourUnderlay(scene, sectorId, options = {}) {
  const previous = options.previous || null;
  if (previous && !previous.disposed && previous.sectorId === sectorId
      && scene && previous.group.parent === scene) {
    if (options.frameOrigin) placeHarbourGroupInFrame(previous, options.frameOrigin);
    return previous;
  }
  if (previous) disposeHarbourUnderlay(previous);
  if (!scene || !harbourUnderlayRow(sectorId)) return null;
  const handle = buildHarbourUnderlay(sectorId, options);
  if (!handle) return null;
  scene.add(handle.group);
  const lighting = nocturneForScene(scene)?.content;
  if (lighting) {
    handle.lighting = lighting;
    lighting.sectorProbe = handle.details.field;
  }
  if (typeof options.loadPart === 'function') {
    loadHarbourUnderlayTemplates(sectorId, options.loadPart).then((geometries) => {
      if (!handle.disposed && handle.group.parent === scene) {
        applyHarbourUnderlayGeometries(handle, geometries);
      } else {
        for (const geometry of Object.values(geometries)) geometry.dispose();
      }
    }).catch(() => {});
  }
  return handle;
}

export function disposeHarbourUnderlay(handle) {
  if (!handle || handle.disposed) return;
  handle.disposed = true;
  handle.staticCells = null;
  handle.group.removeFromParent();
  for (const mesh of handle.meshes.values()) {
    mesh.dispose();
    if (mesh.geometry) mesh.geometry.dispose();
  }
  if (handle.lighting?.sectorProbe === handle.details.field) handle.lighting.sectorProbe = null;
  handle.details.mesh.dispose();
  handle.details.mesh.geometry.dispose();
  handle.details.mesh.material.dispose();
  handle.material.dispose();
}
