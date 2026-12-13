// Helios harbour depth: gantries, berth decks and tug lights below the play plane.
//
// Render-only dressing for the Helios opening: looking past the fight you see the
// harbour has depth — a deterministic ring of authored gantry / shuttle-dock /
// dock-interior parts 40–120 WU under the play plane at 240–720 WU around
// Helios Station, slowly sweeping gantry arms and ten tug lights travelling
// three closed loops. One InstancedMesh per part (one draw each) plus one
// Points draw for the tugs. No entity, no collision, no presented-body row:
// the group is plain scene dressing (the rc.dressing-placement path), so it
// can never block a shot or swallow a ship.
//
// Placement is a data row per sector (HARBOUR_UNDERLAY_BY_SECTOR); Helios is
// the only filled row today — a second harbour sector adds a row, not code.
import * as THREE from 'three';

import { globalToFrame } from '../core/coordinates.js';
import { hash32, mulberry32 } from '../core/rng.js';
import { SECTOR_ANCHORS } from '../data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { mergeCompatibleGeometries } from './geometryMerge.js';

/** Fade to the background colour linearly across this camera-distance band (WU). */
export const HARBOUR_FADE_NEAR_WU = 1400;
export const HARBOUR_FADE_FAR_WU = 2400;
/** Gantry arms sweep at this rate (rad/s of instance yaw). */
export const HARBOUR_GANTRY_SWEEP_RAD_S = 0.01;
/** Runtime root for authored part files (mirrors the renderer's release root). */
export const HARBOUR_UNDERLAY_RELEASE_ROOT = 'assets/ships/release/parts/';

export const HARBOUR_UNDERLAY_PARTS = Object.freeze({
  place_maintenance_gantry: Object.freeze({
    file: 'places/place_maintenance_gantry.glb', scale: 0.35, paint: 0x93a7ba,
  }),
  place_shuttle_dock: Object.freeze({
    file: 'places/place_shuttle_dock.glb', scale: 0.25, paint: 0x8299ad,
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
 * mulberry32(hash32(sectorId, i))) plus three closed tug loops with ten
 * lights on them. Pure plan data — building the meshes reads it, nothing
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
  const loopRng = mulberry32(hash32(sectorId, 'harbour-tug-loops'));
  const loops = [];
  for (let k = 0; k < 3; k++) {
    const loopAngle = (k / 3) * Math.PI * 2 + loopRng() * 0.7;
    const centreDistance = 300 + loopRng() * 350;
    loops.push(Object.freeze({
      x: centre.x + Math.cos(loopAngle) * centreDistance,
      z: centre.z + Math.sin(loopAngle) * centreDistance,
      y: yMin + 18 + loopRng() * (yMax - yMin - 36),
      radius: 110 + loopRng() * 150,
    }));
  }
  const tugRng = mulberry32(hash32(sectorId, 'harbour-tug-lights'));
  const seenPerLoop = [0, 0, 0];
  const tugs = [];
  for (let i = 0; i < 10; i++) {
    const loopIndex = i % 3;
    const phase = (seenPerLoop[loopIndex] / 4) * Math.PI * 2 + tugRng() * 0.5;
    seenPerLoop[loopIndex] += 1;
    tugs.push(Object.freeze({
      loopIndex, phase,
      speed: 6 + tugRng() * 8,
    }));
  }
  return Object.freeze({
    sectorId, row,
    centre: Object.freeze(centre),
    instances: Object.freeze(instances),
    loops: Object.freeze(loops),
    tugs: Object.freeze(tugs),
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

function normalizePrimitiveGeometry(source, material, fallbackPaint) {
  if (!source || !source.isBufferGeometry) return null;
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  geometry.morphAttributes = {};
  geometry.morphTargetsRelative = false;
  geometry.clearGroups();
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') {
      geometry.deleteAttribute(name);
    }
  }
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  if (!geometry.getAttribute('uv')) {
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  bakeVertexColors(geometry, material, fallbackPaint);
  return geometry;
}

/**
 * One merged geometry (one draw when instanced) from an authored part record
 * ({ primitives: [{ name, tags, geometry, material }] }): LOD0 primitives
 * plus untagged ones, transforms already baked into the prepared geometry,
 * material colours baked to vertex colours. Returns null when the record
 * carries nothing usable — the caller keeps the stand-in geometry.
 */
export function authoredGeometryForPart(record, fallbackPaint = 0x8fa3b8) {
  const primitives = record && Array.isArray(record.primitives) ? record.primitives : null;
  if (!primitives || !primitives.length) return null;
  const hasLod0 = primitives.some((p) => primitiveLod(p) === 'lod0');
  const pieces = [];
  for (const primitive of primitives) {
    const lod = primitiveLod(primitive);
    if (hasLod0 && lod !== null && lod !== 'lod0') continue;
    const piece = normalizePrimitiveGeometry(
      primitive && primitive.geometry, primitive && primitive.material, fallbackPaint);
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

function colouredBox(pieces, width, height, depth, x, y, z, hex, yaw = 0) {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  if (yaw) geometry.rotateY(yaw);
  geometry.translate(x, y, z);
  bakeVertexColors(geometry, { color: new THREE.Color(hex) }, hex);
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
    for (const side of [-1, 1]) {
      colouredBox(pieces, 150, 13, 7, 0, 9, side * 28, 0x5f7281);
      colouredBox(pieces, 66, 2, 3, 27, 16, side * 28, 0xf7983f);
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
// the specified one, not FogExp2's.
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
  material.customProgramCacheKey = () => 'sf-harbour-underlay-fade-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uUnderlayBg = fadeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vUnderlayViewDist;')
      .replace('#include <project_vertex>',
        '#include <project_vertex>\nvUnderlayViewDist = length( mvPosition.xyz );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>',
        '#include <common>\nvarying float vUnderlayViewDist;\nuniform vec3 uUnderlayBg;')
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

/** Soft round sprite for the tug lights (bare Points render as flat squares up close). */
function tugSpriteTexture() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      const a = Math.max(0, 1 - r);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(255 * a * a);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

function writeTugPositions(handle) {
  const { plan } = handle;
  const attribute = handle.tugGeometry.getAttribute('position');
  const values = attribute.array;
  for (let i = 0; i < plan.tugs.length; i++) {
    const tug = plan.tugs[i];
    const loop = plan.loops[tug.loopIndex];
    const angle = tug.phase + handle.elapsed * (tug.speed / loop.radius);
    values[i * 3] = loop.x - plan.centre.x + Math.cos(angle) * loop.radius;
    values[i * 3 + 1] = loop.y;
    values[i * 3 + 2] = loop.z - plan.centre.z + Math.sin(angle) * loop.radius;
  }
  attribute.needsUpdate = true;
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
  origin.x = frameOrigin && Number.isFinite(frameOrigin.x) ? frameOrigin.x : 0;
  origin.z = frameOrigin && Number.isFinite(frameOrigin.z) ? frameOrigin.z : 0;
  const local = globalToFrame(handle.plan.centre, origin, handle._frameScratch);
  handle.group.position.set(local.x, 0, local.z);
  return handle;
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
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    perPart.forEach((inst, index) => {
      setInstanceMatrix(scratch, plan.centre, mesh, index, inst, part.scale, 0);
      if (partId === 'place_maintenance_gantry') gantryRows.push(Object.freeze({ index, inst }));
    });
    mesh.instanceMatrix.needsUpdate = true;
    meshes.set(partId, mesh);
    group.add(mesh);
  }
  const tugGeometry = new THREE.BufferGeometry();
  tugGeometry.setAttribute('position', new THREE.BufferAttribute(
    new Float32Array(plan.tugs.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const tugMaterial = new THREE.PointsMaterial({
    color: 0xffc06a, size: 7, sizeAttenuation: true, transparent: true, opacity: 0.9,
    map: tugSpriteTexture(),
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  tugMaterial.name = 'SF_HarbourTugLights';
  const tugLights = new THREE.Points(tugGeometry, tugMaterial);
  tugLights.name = 'HarbourUnderlay_tug-lights';
  tugLights.frustumCulled = false;
  group.add(tugLights);
  const handle = {
    sectorId, plan, group, meshes, material, fadeUniform,
    tugGeometry, tugMaterial, tugLights,
    elapsed: 0, disposed: false, authoredParts: new Set(),
    frameOrigin: { x: 0, z: 0 }, _frameScratch: { x: 0, z: 0 },
    _scratch: scratch, gantryRows: Object.freeze(gantryRows),
    update(dtSeconds, backgroundColor, frameOrigin) {
      updateHarbourUnderlay(this, dtSeconds, backgroundColor, frameOrigin);
    },
    dispose() { disposeHarbourUnderlay(this); },
  };
  placeHarbourGroupInFrame(handle, options.frameOrigin || null);
  writeTugPositions(handle);
  return handle;
}

/**
 * Advance gantry sweep and tug loops; refresh the fade background if given.
 * When frameOrigin is supplied (the live background passes
 * state.world.frameOrigin every frame) the root is reprojected through
 * globalToFrame, so a frame-origin rebase lands it on the station in the
 * same presented frame instead of a frame displaced by the rebase delta.
 */
export function updateHarbourUnderlay(handle, dtSeconds, backgroundColor = null, frameOrigin = null) {
  if (!handle || handle.disposed) return handle;
  const dt = Number.isFinite(dtSeconds) ? Math.min(0.25, Math.max(0, dtSeconds)) : 0;
  handle.elapsed += dt;
  if (frameOrigin) placeHarbourGroupInFrame(handle, frameOrigin);
  if (backgroundColor) setUnderlayBackground(handle.fadeUniform, backgroundColor);
  if (dt > 0 && handle.gantryRows.length) {
    const mesh = handle.meshes.get('place_maintenance_gantry');
    const scale = HARBOUR_UNDERLAY_PARTS.place_maintenance_gantry.scale;
    const sweep = handle.elapsed * HARBOUR_GANTRY_SWEEP_RAD_S;
    for (const row of handle.gantryRows) {
      setInstanceMatrix(handle._scratch, handle.plan.centre, mesh, row.index, row.inst, scale, sweep);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  writeTugPositions(handle);
  return handle;
}

/** Swap authored merged geometry in per part; stand-ins are disposed. */
export function applyHarbourUnderlayGeometries(handle, geometries) {
  if (!handle || handle.disposed || !geometries) return handle;
  for (const [partId, geometry] of Object.entries(geometries)) {
    const mesh = handle.meshes.get(partId);
    if (!mesh || !geometry || mesh.geometry === geometry) continue;
    const fitted = fitHarbourSpan(geometry, HARBOUR_TARGET_SPAN_WU[partId]);
    const previous = mesh.geometry;
    mesh.geometry = fitted;
    if (previous) previous.dispose();
    handle.authoredParts.add(partId);
  }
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
    const geometry = authoredGeometryForPart(record, part.paint);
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
  if (typeof options.loadPart === 'function') {
    loadHarbourUnderlayTemplates(sectorId, options.loadPart).then((geometries) => {
      if (!handle.disposed && handle.group.parent === scene) {
        applyHarbourUnderlayGeometries(handle, geometries);
      }
    }).catch(() => {});
  }
  return handle;
}

export function disposeHarbourUnderlay(handle) {
  if (!handle || handle.disposed) return;
  handle.disposed = true;
  handle.group.removeFromParent();
  for (const mesh of handle.meshes.values()) {
    if (mesh.geometry) mesh.geometry.dispose();
  }
  handle.tugGeometry.dispose();
  if (handle.tugMaterial.map) handle.tugMaterial.map.dispose();
  handle.tugMaterial.dispose();
  handle.material.dispose();
}
