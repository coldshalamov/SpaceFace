#!/usr/bin/env node
import { refitFlightOutlines } from './lib/refitFlightOutlines.mjs';
import { packagedConvexSpec, measurePackagedConvex } from './lib/modelTruthPackagedConvex.mjs';
import { hasUnclassifiedTextures } from './lib/modelTextureRoles.mjs';
import { authoredCompoundMeasurement, authoredCompoundCoverage, extractAuthoredConvexSource, isAuthoredNonRenderHelper } from './lib/modelTruthAuthoredCompound.mjs';
import { authoredWorldSiteMeasurement, measureWorldSiteAssetChain } from './lib/modelTruthWorldSite.mjs';
// Measure every live solid the loader resolves and write src/data/modelTruthCensus.json.
// The game does not read this file until a later pass. Re-running with --check fails
// when the committed census disagrees with a fresh measurement.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { RELEASE_MESHOPT_OPTIONS } from './lib/releaseMeshoptProfile.mjs';
import * as THREE from 'three';

import { asteroidColliderRadius } from '../src/data/asteroidColliders.js';
import {
  COLLISION_PROXY_MANIFESTS,
  expandProxyPrimitives,
} from '../src/data/collisionProxyManifests.js';
import {
  OUTLINE_BINS,
  applyFit,
  ballPrimitives,
  boundsOfPoints,
  buildPlanarSkin,
  buildPlanarSkinFromOutline,
  craftCapsulePrimitives,
  drawFit,
  flightPlaneToleranceWu,
  gameplaySliceY,
  lodOutlineToleranceWu,
  measuredProportions,
  outlineDelta,
  radialGap,
  radialOutline,
  roundWu,
  scaleProxyPrimitives,
  silhouetteRadiusOf,
  slicePoints,
  throatOpen,
} from '../src/data/modelTruthMath.js';
import { unmeasuredHitVolumeIds } from '../src/data/modelTruthMounts.js';
import { resolveCraftProportions } from '../src/core/sg02DynamicBodyOwner.js';
import { displacementScalar, silhouetteRadius as geologySilhouetteRadius } from '../src/render/objectSpaceGeology.js';
import { liveSolidGlbCatalog } from './lib/liveSolidGlbCatalog.mjs';
import { PART_LIBRARY_CONTRACT} from '../src/render/partsLibrary.js';
import { HABITATION_KIT_IDS, ROCK_INTERIOR_KIT_MODELS } from '../src/data/everydaySpaceKitDressing.js';
import { measureRockInteriorRow } from './lib/modelTruthRockInterior.mjs';
import { NEST_BAFFLE_PLACE_ID } from '../src/data/nestVisit.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'src/data/modelTruthCensus.json');
// The JSON remains the sole source of truth and is copied as a fetched runtime asset.
const RELEASE_ROOT = resolve(ROOT, PART_LIBRARY_CONTRACT.releaseRoot);
const CHECK = process.argv.includes('--check');
const ONLY = (process.argv.find((arg) => arg.startsWith('--only=')) || '').slice('--only='.length);

const UPDATE_SELECTED = process.argv.includes('--update-selected');
const APPEND_SELECTED = process.argv.includes('--append-selected');
const ONLY_IDS = new Set(ONLY.split(',').filter(Boolean));
if (UPDATE_SELECTED && !ONLY_IDS.size) throw new Error('--update-selected requires explicit --only IDs or family');
if (APPEND_SELECTED && (UPDATE_SELECTED || CHECK || ONLY_IDS.size !== 1)) throw new Error('--append-selected requires one explicit new catalog ID, without --update-selected or --check');
if (APPEND_SELECTED && (process.argv.filter(arg => arg.startsWith('--only=')).length !== 1
  || ONLY.split(',').length !== 1 || !ONLY.trim()
  || process.argv.filter(arg => arg === '--append-selected').length !== 1)) {
  throw new Error('--append-selected requires one unambiguous --only=ID and one append flag');
}

const AST_DISPLACE = {
  ast_common_rock: { detail: 2, displace: 0.20 },
  ast_metallic: { detail: 1, displace: 0.30 },
  ast_icy: { detail: 1, displace: 0.28 },
  ast_crystalline: { detail: 1, displace: 0.45 },
  ast_gas_cloud: { detail: 1, displace: 0.40 },
  ast_rare_exotic: { detail: 2, displace: 0.32 },
};

await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      // Exact convex source coordinates are evidence, not rounded display metrics.
      out[key] = key === 'convexPartsWU' ? value[key] : stable(value[key]);
    }
    return out;
  }
  if (typeof value === 'number') return roundWu(value);
  return value;
}

function releasePath(file) {
  if (!file) return null;
  const rel = String(file).replace(/\\/g, '/').replace(/^assets\/ships\/release\/parts\//, '');
  return resolve(RELEASE_ROOT, rel);
}

function materialRole(material) {
  if (!material) return 'other';
  const name = String(material.getName() || '').toLowerCase();
  const alpha = String(material.getAlphaMode?.() || 'OPAQUE');
  const emissive = material.getEmissiveFactor?.() || [0, 0, 0];
  const emissiveMag = Math.max(emissive[0] || 0, emissive[1] || 0, emissive[2] || 0);
  const transmission = Number(material.getTransmission?.() || 0);
  if (/glass|canopy|window|cockpit|visor/.test(name) || transmission > 0.2) return 'glass';
  if (/decal|marking|insignia|label|livery|stripe/.test(name)) return 'decal';
  if (/emissive|light|glow|lamp|signal|beacon|thruster|plume/.test(name) || (emissiveMag > 0.45 && alpha !== 'OPAQUE')) {
    return 'emissive';
  }
  if (alpha === 'BLEND') return 'other';
  return 'opaqueHull';
}

function lodOfName(name) {
  const match = String(name || '').match(/lod[\s_-]*([012])/i);
  return match ? Number(match[1]) : null;
}

function transformPoint(matrix, x, y, z) {
  return {
    x: matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    y: matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    z: matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  };
}

function quantKey(p) {
  return `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)},${Math.round(p.z * 1000)}`;
}

async function measureGlb(absPath, { excludeHelpers = false, physicalSource = false } = {}) {
  const bytes = statSync(absPath).size;
  const doc = await io.read(absPath);
  if (physicalSource) {
    // Match the quantization used when these kits first acquired their
    // flight-plane skins. No texture encoding or temporary GLB is necessary.
    await MeshoptEncoder.ready;
    doc.setLogger(new Logger(Logger.Verbosity.ERROR));
    await doc.transform(meshopt({ encoder: MeshoptEncoder, ...RELEASE_MESHOPT_OPTIONS }));
  }
  // KHR_mesh_quantization stores int16 positions. Reading them raw inflates a buoy to
  // tens of kilometres. Dequantize first so bounds match the loader's float mesh.
  await doc.transform(dequantize());
  const root = doc.getRoot();
  const points = [];
  const lodPoints = { 1: [], 2: [] };
  let triangles = 0;
  let boundaryEdges = 0;
  const faceSamples = [];
  const edgeUse = new Map();
  const materials = [];
  const seenMat = new Set();
  const sockets = [];
  let meshHash = null;
  const hash = createHash('sha256');
  let hashed = false;

  const noteEdge = (a, b) => {
    const ka = quantKey(a);
    const kb = quantKey(b);
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    edgeUse.set(key, (edgeUse.get(key) || 0) + 1);
  };

  for (const node of root.listNodes()) {
    if (excludeHelpers && isAuthoredNonRenderHelper(node)) continue;
    const name = node.getName() || '';
    const mesh = node.getMesh();
    if (/^SOCKET_/i.test(name) && !mesh) {
      const matrix = node.getWorldMatrix();
      const p = transformPoint(matrix, 0, 0, 0);
      sockets.push({
        name,
        position: [roundWu(p.x), roundWu(p.y), roundWu(p.z)],
      });
    }
    if (!mesh) continue;
    const nodeLod = lodOfName(name) ?? lodOfName(mesh.getName());
    const matrix = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const position = prim.getAttribute('POSITION');
      if (!position) continue;
      const array = position.getArray();
      if (!array) continue;
      const indices = prim.getIndices()?.getArray() || null;
      const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(array.length / 9);
      triangles += triCount;
      hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
      hashed = true;
      const material = prim.getMaterial();
      const role = materialRole(material);
      const matName = material?.getName?.() || role;
      const matKey = `${matName}|${role}|${material?.getDoubleSided?.() ? 1 : 0}|${material?.getAlphaMode?.() || ''}`;
      if (!seenMat.has(matKey)) {
        seenMat.add(matKey);
        materials.push({
          name: matName,
          role,
          doubleSided: material?.getDoubleSided?.() === true,
          alphaMode: material?.getAlphaMode?.() || 'OPAQUE',
          depthWrite: role === 'opaqueHull' || role === 'glass' || role === 'decal',
          additive: role === 'emissive' && (material?.getAlphaMode?.() === 'BLEND'),
        });
      }
      const count = indices ? indices.length : Math.floor(array.length / 3);
      const at = (index) => {
        const i3 = index * 3;
        return transformPoint(matrix, array[i3], array[i3 + 1], array[i3 + 2]);
      };
      const stride = excludeHelpers ? 1 : Math.max(1, Math.floor((indices ? indices.length : array.length / 3) / 12000));
      for (let i = 0; i < (indices ? indices.length : array.length / 3); i += stride) {
        const point = at(indices ? indices[i] : i);
        // Every mesh in the file contributes to that file's outline. A LOD1 file whose
        // nodes are tagged LOD1 must not be measured as an empty body.
        points.push(point);
        if (nodeLod === 1 || nodeLod === 2) lodPoints[nodeLod].push(point);
      }
      const step = Math.max(1, Math.floor(triCount / 4000));
      for (let t = 0; t < triCount; t += step) {
        const ia = indices ? indices[t * 3] : t * 3;
        const ib = indices ? indices[t * 3 + 1] : t * 3 + 1;
        const ic = indices ? indices[t * 3 + 2] : t * 3 + 2;
        const a = at(ia);
        const b = at(ib);
        const c = at(ic);
        if (role === 'opaqueHull' && step === 1) {
          noteEdge(a, b);
          noteEdge(b, c);
          noteEdge(c, a);
        }
        const ux = b.x - a.x; const uy = b.y - a.y; const uz = b.z - a.z;
        const vx = c.x - a.x; const vy = c.y - a.y; const vz = c.z - a.z;
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        if (faceSamples.length < 4000) {
          faceSamples.push({
            nx, ny, nz,
            cx: (a.x + b.x + c.x) / 3,
            cy: (a.y + b.y + c.y) / 3,
            cz: (a.z + b.z + c.z) / 3,
          });
        }
      }
    }
  }
  if (hashed) meshHash = hash.digest('hex');
  for (const uses of edgeUse.values()) if (uses === 1) boundaryEdges += 1;
  const bodyPoints = points.length ? points : (lodPoints[1].length ? lodPoints[1] : lodPoints[2]);
  const bounds = boundsOfPoints(bodyPoints);
  const center = bounds.center;
  let inwardFaces = 0;
  for (const face of faceSamples) {
    const dx = face.cx - center[0];
    const dy = face.cy - center[1];
    const dz = face.cz - center[2];
    if (face.nx * dx + face.ny * dy + face.nz * dz < 0) inwardFaces += 1;
  }
  sockets.sort((a, b) => a.name.localeCompare(b.name));
  materials.sort((a, b) => a.name.localeCompare(b.name) || a.role.localeCompare(b.role));
  const generator = String(root.getAsset?.()?.getGenerator?.() || '');
  const imageCount = typeof root.listTextures === 'function' ? root.listTextures().length : 0;
  const legacyTextureRole = excludeHelpers ? hasUnclassifiedTextures(root)
    : imageCount > 0 && !(root.listMaterials?.() || []).some((material) => {
    const extras = material.getExtras?.() || {};
    return extras.textureRole || extras.spacefaceTextureRole || extras.textureRoleMode;
  });
  return {
    bytes,
    triangles,
    meshes: root.listMeshes().length,
    nodes: root.listNodes().length,
    points: bodyPoints,
    lodPoints,
    bounds,
    boundaryEdges,
    inwardFaceFraction: faceSamples.length ? inwardFaces / faceSamples.length : 0,
    materials,
    sockets,
    meshHash,
    generator,
    imageCount,
    legacyTextureRole,
    structuralSource: root.getAsset().extras?.eskCollisionSource === 'original-kit'
      ? root.getAsset().extras.spacefaceAsset.sourceIdentity : root.getAsset().extras?.wreckStructure ?? null,
    ...(excludeHelpers ? { authoredCompoundCertificate: root.getAsset().extras?.authoredCompound || root.getAsset().extras?.ceresWorkfleet } : {}),
  };
}

// Approved pre-refit geometry, stripped of textures and materials with
// tools/art/keep-structure.mjs. These are already quantized release samples.
// Rebuilding contact from the newer plate seams would change the sampled
// flight-plane outline even when all six sides of the envelope match.
const releasedSolids = {
  place_aftermath_deb_liner_drive_pod: '592c92e16a3d8ab7f3917fce175ee0d5ba57ab2277c0d90d664c9d59c2e63d7d',
  place_aftermath_deb_ore_freighter_hopper_lid_authored_down: '35b1c310ffe18a5450f4f476d266bbe52132eb30619395674a981d375a9e2c3c',
  place_aftermath_frag_grating_sheet_authored_down: 'ff37c4affe0f7f5d0d47bf741991683a474d807d377a860f63719688ee8ff411',
  place_aftermath_aft_armor_slab_authored_down: '0024176b8575b5da95623b96596f3233ddf74fb504d727518453df067e009f89',
  place_aftermath_aft_dock_collar: 'b31a5547336c899f0143fcf27b97179d6d47fd94548123808c5b2af6441f541d',
  place_aftermath_deb_corvette_armor_belt: '8b7d78cc12ccb96252d957548e65fb16f8fa0539f4be370667464b1edaab6f1c',
  place_aftermath_deb_ore_freighter_ring_span: '9a92eb075ecdbda4f63d9f4e9116c20bbc004573d345731b4d0537d58bd4b19b',
  place_aftermath_aft_cargo_module: '778c5e6d08f013b6ad33319ae7041b714bad040a94350ab1e222b8c44efc5ea8',
  place_aftermath_aft_cockpit_section: '8a4ac8c30afec32ef5730fad5e47032a5da8452f90a61f2b5562068604ea56ac',
  place_aftermath_aft_engine_section: 'fae4c453c6ab5c818ddf3bc8c06c13c3cb8bc7665fd9fc4021ecfc07ec4e4776',
  place_aftermath_aft_pressure_tank: '94ad2fa61f6a516052d613ec66f3b103ec4b1e61049d88e0d51c6014f60a4c4c',
  place_aftermath_aft_weapon_spar: '81a8170ea23009bc240ca139ac5db3d67d8baa5696243662436a0889ff1f4455',
  place_aftermath_deb_liner_hull_panel_authored_down: '112cc548c3ea1e0fea1bbe3d47b33319efa9cd55f07209a02c9d8b0c5c3b9c28',
  place_aftermath_frag_cable_bundle: '1c9d2938511003b29bacf5f8a21483cd14c5500931970d6f76157572b27796f6',
  place_aftermath_frag_pipe_tangle: 'e7b52f55c296a067845f19b56fad40ecf26703ddff2c51968673d89a5a6e0103',
  place_aftermath_frag_plate_curl: '39f8288af0da87c42679b3ba48922f33d7e37142610362969250c9d91a99e6ee',
  place_aftermath_frag_rib_cluster: '93920f0659a2f328ada4616a413f0532d1f11471ab35865015a202bd2883e8be',
  place_aftermath_frag_strut_shard: 'c924dc0de0653db780e7a13fa1ed34f90c16e769213a20b6e0d3f99a2c76eef2',
  place_aftermath_wreck_liner_boatbay_authored_down: '0d5826095ee9cc6ac850120ceb594c8bfece38b019dab75c685b7871795daea0',
  place_aftermath_wreck_liner_bow_authored_down: '5df05e6e1bc6df14919245368ccca8823aa725d2d1c5f75d92c7ffdf03125a37',
  place_aftermath_wreck_corvette_turret: '028bde23baade1cfc1842f9ec894486491c22e3deefe6d90fa777f6467412b68',
  place_container_rack: '7ac23e3f98ff360e854cdb613fd76dd58d54032afbbd9dd89accf570da1a33d8',
  place_conveyor_truss: 'd4af7c2056219e84353a169cba2e47ff0a7f779490082a140a6a6a58d4373737',
  place_transfer_arm: 'b5f3b02955224c3b66087912f83d4999fb4c284f29df0ff6df34973329b0bd0b',
  place_radiator_bank: '0dd091aa1462e500a289383a81d02614f99e9681b4327f084c23cc64108346ec',
};
function releasedStructure(id) {
  if (!Object.hasOwn(releasedSolids, id)) return null;
  return { path: 'assets/incubator/flight_structure/' + id + '.glb', sha256: releasedSolids[id] };
}

// Only catalogued IDs determine a filesystem path, never model metadata.
// Check the visible envelope and salvage sockets against the same donor.
async function measureStructure(id, visible, donor) {
  const wreck = /^place_aftermath_(wreck_corvette_(?:engine|forward))$/.exec(id);
  const packed = releasedStructure(id);
  const path = packed ? packed.path : wreck
    ? 'assets/incubator/wreck_aftermath_pack/structure/' + wreck[1] + '.glb'
    : 'assets/incubator/everyday_space_kit/source/' + id.slice(6) + '.glb';
  const source = resolve(ROOT, path);
  if (!/^place_[a-z0-9_]+$/.test(id) || donor.path !== path
    || createHash('sha256').update(readFileSync(source)).digest('hex') !== donor.sha256) {
    throw new Error(id + ' has no matching structural collision source');
  }
  const base = await measureGlb(source, { physicalSource: !packed });
  const quantum = Math.max(...base.bounds.size) / (2 ** (RELEASE_MESHOPT_OPTIONS.quantizePosition - 1) - 1);
  for (const side of ['min', 'max']) {
    if (base.bounds[side].some((v, axis) => Math.abs(v - visible.bounds[side][axis]) > quantum * 2)) {
      throw new Error(id + ' escaped its physical bounds');
    }
  }
  if (JSON.stringify(base.sockets) !== JSON.stringify(visible.sockets)) throw new Error(id + ' moved a socket');
  return base;
}

function tasteOf(measured) {
  if (!measured || measured.missing) return [];
  const taste = [];
  if ((measured.imageCount || 0) === 0) taste.push('no-embedded-png');
  const generator = String(measured.generator || '');
  if (generator && !/blender|spaceface|gltf-transform|khronos/i.test(generator)) taste.push('generator-name');
  if (measured.legacyTextureRole) taste.push('legacy-texture-role');
  return taste;
}

function withTaste(row, measured, status) {
  const taste = tasteOf(measured);
  const next = { ...status };
  if (taste.length && next.status === 'green') {
    next.status = 'red';
    next.reasons = taste;
  } else if (taste.length) {
    next.reasons = [...(next.reasons || []), ...taste];
  }
  row.tasteBudget = taste.length ? taste.join(',') : null;
  row.unmeasuredHitVolumes = unmeasuredHitVolumeIds(row);
  row.status = next.status;
  row.reasons = next.reasons;
  return row;
}

// A measured hull retains the sampled vertices of every surface and LOD.
// Keep a cloud only while another row can use the same file.
function glbReader(catalog) {
  const remaining = new Map(), cache = new Map();
  for (const { file, lodFamily } of catalog) {
    for (const source of new Set([file, lodFamily?.lod1, lodFamily?.lod2])) {
      const path = releasePath(source);
      if (path) remaining.set(path, (remaining.get(path) || 0) + 1);
    }
  }
  return async function cachedGlb(file, options = {}) {
    const abs = releasePath(file);
    if (!abs || !existsSync(abs)) return { missing: true, abs };
    const key = options.excludeHelpers ? `${abs}|visible` : abs;
    const more = (remaining.get(abs) || 1) - 1;
    remaining.set(abs, more);
    if (cache.has(key)) {
      const hit = cache.get(key);
      if (!more) cache.delete(key);
      return hit;
    }
    const measured = await measureGlb(abs, options);
    measured.abs = abs;
    measured.url = `assets/ships/release/parts/${String(file).replace(/\\/g, '/').replace(/^assets\/ships\/release\/parts\//, '')}`;
    if (more) cache.set(key, measured);
    return measured;
  };
}

function hashId(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function asteroidPoints(typeId, variantIdx) {
  const def = AST_DISPLACE[typeId] || AST_DISPLACE.ast_common_rock;
  const geo = new THREE.IcosahedronGeometry(1, def.detail + 1);
  const pos = geo.attributes.position;
  const rnd = mulberry(hashId(typeId) + variantIdx * 911);
  const ox = rnd() * 100;
  const oy = rnd() * 100;
  const oz = rnd() * 100;
  const points = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i).normalize();
    let d = 0;
    let amp = 1;
    let f = 1.7;
    for (let o = 0; o < 3; o += 1) {
      d += amp * Math.sin(v.x * f * 3.1 + ox) * Math.cos(v.y * f * 2.7 + oy) * Math.sin(v.z * f * 3.3 + oz);
      amp *= 0.5;
      f *= 2;
    }
    const radial = typeId === 'ast_common_rock'
      ? geologySilhouetteRadius(v.x, v.y, v.z, variantIdx)
        + displacementScalar(v.x, v.y, v.z, variantIdx) * 1.9
        + def.displace * d * 0.18
      : 1 + def.displace * d;
    const scale = Math.max(0.5, radial);
    points.push({ x: v.x * scale, y: v.y * scale, z: v.z * scale });
  }
  geo.dispose();
  return points;
}

function proportionsFor(row) {
  return resolveCraftProportions({
    type: 'ship',
    id: row.id,
    data: {
      defId: row.proportionsKey && String(row.proportionsKey).startsWith('ship_') ? row.proportionsKey : row.id,
      silhouette: row.silhouette || null,
      shipId: row.proportionsKey || null,
      typeId: row.proportionsKey || null,
    },
  });
}

function proxyAtScale(colliderId, scale, bearingDeg) {
  const entity = {
    pos: { x: 0, z: 0 },
    rot: 0,
    radius: scale,
    data: {
      collisionProxy: colliderId,
      dockRadius: scale,
      corridorBearingDeg: bearingDeg,
    },
  };
  const manifest = COLLISION_PROXY_MANIFESTS[colliderId];
  if (!manifest) return [];
  const local = expandProxyPrimitives(manifest, { entity, corridorBearingDeg: bearingDeg });
  return scaleProxyPrimitives(local, scale);
}

// These are the flight-plane samples that own contact, in world units at
// the catalog reference size. Re-slicing the new ring braces or the five
// weathered rock variants would change gameplay. Compare the retained skin
// to the current visible outline below, including the passable gate throat.
const flightOutlines = {
  ...refitFlightOutlines,
  ast_common_rock: { reference: 12, radii: [
    0, 11.957761, 13.334512, 12.571576, 11.091805, 0, 11.41496, 11.120851,
    11.146951, 13.665598, 13.716126, 0, 12.154036, 11.106094, 13.30612, 11.369635,
    11.099862, 0, 11.973173, 11.428628, 11.386254, 12.984993, 13.098854, 13.096009,
  ] },
  // A different tessellation samples a different set of points, even when
  // only hidden triangles were removed from the Cathedral. Keep the prior
  // collider on the rebuilt false gate and the torn radiator as well.
  place_nyx_false_gate: { reference: 90, radii: [
    90.060736, 82.566261, 82.57577, 82.57577, 82.566261, 82.572522, 82.572522, 82.566261,
    82.57577, 82.57577, 82.566261, 90.060736, 90.060736, 82.566261, 82.57577, 82.57577,
    82.566261, 82.572522, 82.572522, 82.566261, 82.57577, 82.57577, 82.566261, 90.060736,
  ] },
  place_aftermath_aft_radiator_panel: { reference: 12, radii: [
    12.0795, 6.0535, 0, 0, 0, 0, 0, 2.276254,
    0, 0, 5.887714, 12.169192, 12.169192, 5.887714, 0, 0,
    2.276254, 0, 0, 0, 0, 0, 6.0535, 12.0795,
  ] },
  place_landmark_wreck_cathedral: { reference: 12, radii: [
    0, 283.806014, 243.435445, 173.948906, 137.786492, 119.217256, 130.007876, 137.884133,
    165.527561, 244.810286, 323.517557, 0, 310.768199, 308.132053, 238.297001, 168.415094,
    144.015703, 130.040246, 36.865976, 136.284972, 171.787116, 248.218215, 322.263285, 314.606829,
  ] },
  place_gate_jump_ring: { reference: 70, radii: [
    0, 0, 0, 0, 0, 67.353563, 67.353527, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 67.35354, 67.353565, 0, 0, 0, 0, 0,
  ] },
};

function fitContactSkin(row, evaluation, referenceRadius) {
  const options = { referenceRadius, opening: row.opening || null };
  const source = flightOutlines[row.id];
  if (!source) return buildPlanarSkin(evaluation.slice, options);
  if (source.radii.length !== evaluation.outline.length || source.reference !== referenceRadius) {
    throw new Error(row.id + ' needs a compatible flight-plane reference');
  }
  return buildPlanarSkinFromOutline(source.radii, options);
}

function retainContactProfile(row, evaluation) {
  const source = flightOutlines[row.id];
  if (!source) return;
  evaluation.visibleOutline = evaluation.outline;
  evaluation.outline = source.radii.map(roundWu);
  evaluation.silhouetteRadius = roundWu(silhouetteRadiusOf(evaluation.outline));
  evaluation.toleranceWu = roundWu(flightPlaneToleranceWu(evaluation.silhouetteRadius));
}

function evaluateOutline(worldPoints, primitives, opening) {
  const sliceY = gameplaySliceY(worldPoints);
  const slice = slicePoints(worldPoints, sliceY);
  const outline = radialOutline(slice).map(roundWu);
  const silhouette = silhouetteRadiusOf(outline);
  const tolerance = flightPlaneToleranceWu(silhouette);
  const gap = radialGap(outline, primitives, tolerance);
  let throatSealed = false;
  if (opening === 'gate-throat') {
    throatSealed = !throatOpen(primitives, Math.max(4, silhouette * 0.2));
  }
  return {
    sliceY: roundWu(sliceY),
    outline,
    silhouetteRadius: roundWu(silhouette),
    toleranceWu: roundWu(tolerance),
    coverageWu: roundWu(gap.coverageWu),
    stickWu: roundWu(gap.stickWu),
    gapWu: roundWu(gap.gapWu),
    overTolerance: gap.gapWu > 0.05 || throatSealed,
    throatSealed,
    slice,
  };
}

function colliderFor(row, fitSpec, proportions) {
  if (row.colliderKind === 'proxy') {
    return {
      kind: 'proxy',
      id: row.colliderId,
      primitives: proxyAtScale(row.colliderId, fitSpec.dockRadius || row.dockRadius, row.opening === 'gate-throat' ? 0 : 135),
    };
  }
  if (row.colliderKind === 'capsule') {
    return {
      kind: 'capsule',
      id: null,
      primitives: craftCapsulePrimitives(proportions, fitSpec.entityRadius || row.entityRadius),
    };
  }
  if (row.colliderKind === 'ball') {
    const factor = row.family === 'rock' ? asteroidColliderRadius(row.id, 1) : 1;
    const radius = (fitSpec.entityRadius || row.entityRadius || 1) * factor;
    return { kind: 'ball', id: null, factor, primitives: ballPrimitives(radius) };
  }
  return { kind: 'none', id: null, primitives: [] };
}

function rowStatus(row, measurement) {
  const reasons = [];
  if (measurement.missing) reasons.push('missing-file');
  if (row.solid && measurement.overTolerance) reasons.push('collider-gap');
  if (measurement.throatSealed) reasons.push('throat-sealed');
  if (measurement.lod && measurement.lod.overTolerance) reasons.push('lod-outline');
  if (!row.solid) {
    return { status: 'green', reasons: [], note: row.nonSolidReason || 'non-solid' };
  }
  if (row.opening === 'gas-soft') {
    const soft = measurement.colliderRadius < measurement.silhouetteRadius;
    return {
      status: soft ? 'green' : 'red',
      reasons: soft ? [] : ['gas-not-softer-than-bloom'],
      note: 'Gas stays enterable. The soft ball is smaller than the bloom.',
    };
  }
  const red = reasons.filter((reason) => reason !== 'missing-file' || row.packagedLive !== false);
  if (row.packagedLive === false && measurement.missing) {
    return { status: 'green', reasons: [], note: 'Loader does not publish this file.' };
  }
  return {
    status: red.length ? 'red' : 'green',
    reasons: red,
    note: null,
  };
}

async function measureRow(row, cachedGlb) {
  const proportions = row.colliderKind === 'capsule' ? proportionsFor(row) : null;
  if (row.fit === 'asteroid') {
    let cloud = [];
    for (let variant = 0; variant < 5; variant += 1) cloud = cloud.concat(asteroidPoints(row.id, variant));
    const radius = row.entityRadius || 12;
    const world = cloud.map((p) => ({ x: p.x * radius, y: p.y * radius, z: p.z * radius }));
    let collider = colliderFor(row, { entityRadius: radius }, null);
    let evaluated = evaluateOutline(world, collider.primitives, row.opening || null);
    const gasBloom = row.id === 'ast_gas_cloud' ? evaluated.silhouetteRadius * 1.22 : evaluated.silhouetteRadius;
    let skin = null;
    if (row.solid) {
      skin = fitContactSkin(row, evaluated, radius);
      const fitted = scaleProxyPrimitives(skin.primitives, radius);
      const gap = radialGap(evaluated.outline, fitted, evaluated.toleranceWu, null);
      skin = { ...skin, adopted: gap.gapWu <= 1.25 };
      if (skin.adopted) {
        evaluated = {
          ...evaluated,
          coverageWu: roundWu(gap.coverageWu),
          stickWu: roundWu(gap.stickWu),
          gapWu: roundWu(gap.gapWu),
          overTolerance: false,
        };
        retainContactProfile(row, evaluated);
        collider = { kind: 'proxy', id: `skin:${row.id}`, primitives: fitted, factor: collider.factor };
      }
    }
    const status = rowStatus(row, {
      missing: false,
      overTolerance: evaluated.overTolerance,
      throatSealed: evaluated.throatSealed,
      colliderRadius: collider.primitives[0]?.r || 0,
      silhouetteRadius: gasBloom,
      lod: null,
    });
    return {
      id: row.id,
      family: row.family,
      url: null,
      source: 'procedural-icosphere',
      bytes: 0,
      triangles: cloud.length / 3,
      meshes: 1,
      nodes: 1,
      pivot: [0, 0, 0],
      forwardAxis: '+X',
      bounds: stable(boundsOfPoints(world)),
      drawScale: radius,
      worldSize: stable(boundsOfPoints(world).size),
      gameplay: {
        entityRadius: radius,
        dockRadius: null,
        colliderKind: collider.kind,
        colliderId: collider.id,
        ballFactor: collider.factor,
      },
      shell: {
        boundaryEdges: 0,
        inwardFaceFraction: 0,
        sliceY: evaluated.sliceY,
        silhouetteRadius: evaluated.silhouetteRadius,
      },
      materials: [{ name: row.id, role: row.id === 'ast_gas_cloud' ? 'other' : 'opaqueHull', doubleSided: row.id === 'ast_gas_cloud', alphaMode: row.id === 'ast_gas_cloud' ? 'BLEND' : 'OPAQUE' }],
      sockets: [],
      lod: { lod0: false, lod1: false, lod2: false, outlineDeltaWu: null },
      collider: {
        kind: collider.kind,
        id: collider.id,
        gapWu: evaluated.gapWu,
        toleranceWu: evaluated.toleranceWu,
        coverageWu: evaluated.coverageWu,
        stickWu: evaluated.stickWu,
        overTolerance: evaluated.overTolerance,
        outline: evaluated.outline,
        ...(evaluated.visibleOutline ? { visibleOutline: evaluated.visibleOutline } : {}),
      },
      measuredProportions: null,
      proposedSkin: skin,
      opening: row.opening || null,
      frozenMesh: false,
      meshHash: null,
      status: status.status,
      reasons: status.reasons,
      note: status.note,
      tasteBudget: null,
    };
  }

  const authoredWorldSite = authoredWorldSiteMeasurement(row);
  const worldSiteEvidence = authoredWorldSite ? await measureWorldSiteAssetChain(ROOT, row, authoredWorldSite) : null;
  const packagedSpec = packagedConvexSpec(row);
  const packagedConvex = await measurePackagedConvex(ROOT, row, io);
  const authoredCompound = authoredCompoundMeasurement(row);
  const authoredPlace = row.fit === 'authored-place-origin';
  const measured = packagedSpec
    ? { ...await measureGlb(resolve(ROOT, packagedSpec.geometry.url), { excludeHelpers: true }), bounds: packagedConvex.bounds, url: packagedSpec.geometry.url }
    : await cachedGlb(row.file, { excludeHelpers: !!authoredCompound || authoredPlace });
  if (measured.missing) {
    const status = rowStatus(row, { missing: true, overTolerance: false, throatSealed: false, lod: null });
    return {
      id: row.id,
      family: row.family,
      url: row.file ? `assets/ships/release/parts/${row.file}` : null,
      source: 'missing',
      bytes: 0,
      triangles: 0,
      status: status.status,
      reasons: status.reasons.length ? status.reasons : ['missing-file'],
      note: status.note,
      solid: row.solid === true,
      tasteBudget: null,
    };
  }

  // Exact native convexes are sealed to the canonical source accessors. The
  // release file above supplies visible coverage and may be quantized.
  let compoundCertificate = measured.authoredCompoundCertificate;
  if (authoredCompound?.convexPartsWU) {
    const sourcePath = resolve(ROOT, authoredCompound.sourceGlbPath);
    const sourceBytes = readFileSync(sourcePath);
    const sourceHash = createHash('sha256').update(sourceBytes).digest('hex');
    if (sourceHash !== authoredCompound.sourceGlbSha256) throw new Error(`${row.id}: canonical collision source hash mismatch`);
    compoundCertificate = extractAuthoredConvexSource(await io.read(sourcePath), sourceHash);
  }

  const donor = releasedStructure(row.id) ?? measured.structuralSource;
  const physical = donor ? await measureStructure(row.id, measured, donor) : measured;
  const sizes = Array.isArray(row.sizes) && row.sizes.length ? row.sizes : [null];
  let worst = null;
  let worstEval = null;
  let worstFit = null;
  let worstCollider = null;
  for (const size of sizes) {
    const fitSpec = {
      entityRadius: size?.entityRadius || row.entityRadius,
      dockRadius: size?.dockRadius || row.dockRadius,
      targetLength: row.targetLength,
      placeScale: row.placeScale,
    };
    const fit = packagedConvex?.fit || authoredCompound?.fit || (authoredPlace ? { scale: row.placeScale, offset: [0, 0, 0] }
      : drawFit(row.fit === 'station' ? 'station' : row.fit, physical.bounds, fitSpec));
    const world = applyFit(physical.points, fit);
    const collider = packagedConvex?.collider || authoredWorldSite?.collider || authoredCompound?.collider || colliderFor(row, fitSpec, proportions);
    const evaluated = evaluateOutline(world, collider.primitives, row.opening || null);
    if (packagedConvex) Object.assign(evaluated, packagedConvex.evaluated);
    if (authoredCompound) Object.assign(evaluated, authoredCompoundCoverage(world, authoredCompound, compoundCertificate));
    if (worldSiteEvidence) Object.assign(evaluated, worldSiteEvidence);
    if (!worst || evaluated.gapWu > worst.gapWu || evaluated.throatSealed) {
      worst = {
        gapWu: evaluated.gapWu,
        name: size?.name || null,
        entityRadius: fitSpec.entityRadius,
        dockRadius: fitSpec.dockRadius || null,
      };
      worstEval = evaluated;
      worstFit = fit;
      worstCollider = collider;
    }
  }
  const worldAll = applyFit(measured.points, worstFit);
  const proportionsMeasured = row.fit === 'ship'
    ? measuredProportions(worldAll, worst.entityRadius)
    : null;

  let lod = { lod0: true, lod1: measured.lodPoints[1].length > 0, lod2: measured.lodPoints[2].length > 0, outlineDeltaWu: {} };
  const family = row.lodFamily;
  if (family && (family.lod1 || family.lod2)) {
    for (const level of [1, 2]) {
      const file = family[`lod${level}`];
      if (!file || file === row.file) continue;
      const sibling = await cachedGlb(file);
      lod[`lod${level}`] = !sibling.missing;
      if (sibling.missing) continue;
      // Each LOD file is fitted on its own bounds to the same target the loader uses,
      // then compared in world units. Sharing LOD0's scale makes a shorter file look shrunk.
      const siblingCloud = sibling.points.length
        ? sibling.points
        : sibling.lodPoints[1].concat(sibling.lodPoints[2]);
      const siblingBounds = siblingCloud.length ? boundsOfPoints(siblingCloud) : sibling.bounds;
      const siblingFit = drawFit(row.fit === 'station' ? 'station' : row.fit, siblingBounds, {
        entityRadius: worst.entityRadius,
        dockRadius: worst.dockRadius,
        targetLength: row.targetLength,
        placeScale: row.placeScale,
      });
      const siblingWorld = applyFit(siblingCloud, siblingFit);
      const siblingOutline = radialOutline(slicePoints(siblingWorld, gameplaySliceY(siblingWorld)));
      const delta = outlineDelta(siblingOutline, worstEval.outline);
      lod.outlineDeltaWu[`lod${level}`] = roundWu(delta);
    }
  }
  const lod0Radius = worstEval.silhouetteRadius;
  const lodTol = lodOutlineToleranceWu(lod0Radius);
  const lodOver = Object.values(lod.outlineDeltaWu).some((delta) => delta > lodTol + 0.05);
  lod.toleranceWu = roundWu(lodTol);
  lod.overTolerance = lodOver;

  const reference = row.colliderKind === 'proxy'
    ? (worst.dockRadius || row.dockRadius || worst.entityRadius)
    : (worst.entityRadius || row.entityRadius || 1);
  let skin = null;
  if (row.solid && !packagedConvex && !authoredCompound && !authoredPlace && worstEval.slice && worstEval.slice.length) {
    skin = fitContactSkin(row, worstEval, reference);
    const fitted = scaleProxyPrimitives(skin.primitives, reference);
    const opening = skin.mouthBearingDeg == null ? null : {
      bearing: skin.mouthBearingDeg * Math.PI / 180,
      half: row.opening === 'gate-throat' ? 0.5 : (row.opening === 'dock-mouth' ? 0.42 : 0),
    };
    // The refit's visual slice may include moving tools or lose a sample
    // when distant geometry is simplified. Report the new visual gap too.
    // Only the retained flight-plane section determines physical contact.
    const refit = refitFlightOutlines[row.id];
    if (refit) {
      if (row.opening || row.runtimeColliderFixed) throw new Error(row.id + ' changed contact ownership');
      const visible = radialGap(worstEval.outline, fitted, worstEval.toleranceWu, opening);
      worstEval.visibleGapWu = roundWu(visible.gapWu);
      retainContactProfile(row, worstEval);
    }
    const gap = radialGap(worstEval.outline, fitted, worstEval.toleranceWu, opening);
    const throatSealed = row.opening === 'gate-throat'
      && !throatOpen(fitted, Math.max(4, worstEval.silhouetteRadius * 0.2));
    // A declared runtime physics owner cannot be replaced by an inferred render silhouette.
    skin = { ...skin, adopted: row.runtimeColliderFixed !== true && gap.gapWu <= 2.5 && !throatSealed, gapWu: roundWu(gap.gapWu) };
    if (skin.adopted) {
      worstEval = {
        ...worstEval,
        coverageWu: roundWu(gap.coverageWu),
        stickWu: roundWu(gap.stickWu),
        gapWu: roundWu(gap.gapWu),
        overTolerance: false,
        throatSealed: false,
      };
      if (!refit) retainContactProfile(row, worstEval);
      worstCollider = { kind: 'proxy', id: `skin:${row.id}`, primitives: fitted, factor: null };
    }
  }

  const status = rowStatus(row, {
    missing: false,
    overTolerance: worstEval.overTolerance,
    throatSealed: worstEval.throatSealed,
    silhouetteRadius: worstEval.silhouetteRadius,
    colliderRadius: worstCollider.primitives[0]?.r || 0,
    lod,
  });

  if (worldSiteEvidence) {
    if (!worldSiteEvidence.authoredClearVolumesPreserved) status.reasons.push('authored-clear-volume-intrusion');
    status.note = 'Existing world-site body ownership and forward triangle coverage measured. Reverse projected samples are diagnostic; no filled-volume or bidirectional surface-equivalence claim.';
  }
  const built = {
    id: row.id,
    family: row.family,
    url: measured.url,
    source: 'glb',
    bytes: measured.bytes,
    triangles: measured.triangles,
    meshes: measured.meshes,
    nodes: measured.nodes,
    pivot: authoredCompound || authoredPlace ? [0, 0, 0] : stable(measured.bounds.center),
    forwardAxis: '+X',
    bounds: stable(measured.bounds),
    drawScale: roundWu(row.anchorFitScale ?? worstFit.scale),
    drawOffset: worstFit.offset.map(roundWu),
    worldSize: stable(boundsOfPoints(worldAll).size),
    gameplay: {
      entityRadius: worst.entityRadius,
      dockRadius: worst.dockRadius,
      colliderKind: worstCollider.kind,
      ...(row.runtimeColliderFixed === true ? { runtimeColliderFixed: true, collisionAuthority: row.runtimeCollisionAuthority } : {}),
      colliderId: worstCollider.id,
      ballFactor: worstCollider.factor || null,
      proportions: proportions ? {
        length: roundWu(proportions.length),
        halfWidth: roundWu(proportions.halfWidth),
        height: roundWu(proportions.height),
      } : null,
      sizes: row.sizes || null,
    },
    shell: {
      boundaryEdges: measured.boundaryEdges,
      inwardFaceFraction: roundWu(measured.inwardFaceFraction),
      sliceY: worstEval.sliceY,
      silhouetteRadius: worstEval.silhouetteRadius,
    },
    materials: measured.materials,
    sockets: measured.sockets,
    lod,
    collider: {
      kind: worstCollider.kind,
      id: worstCollider.id,
      ...(donor ? { physicalSource: donor } : {}),
      ...(authoredCompound ? {
        referenceState: authoredCompound.referenceState,
        ...(authoredCompound.convexPartsWU ? {
          // Preserve native coordinates without the census's coarse display rounding.
          convexPartsWU: authoredCompound.convexPartsWU,
          sourceGlbPath: authoredCompound.sourceGlbPath,
          sourceGlbSha256: authoredCompound.sourceGlbSha256,
          sourceSha: authoredCompound.sourceSha,
          sourceDecompositionPreserved: worstEval.sourceDecompositionPreserved,
        } : {
          compoundBoxesWU: stable(authoredCompound.compoundBoxesWU),
          authoredClearVolumesPreserved: worstEval.authoredClearVolumesPreserved,
        }),
        coverageMetric: worstEval.coverageMetric,
        sourceCompoundParity: worstEval.sourceCompoundParity,
      } : {}),
      ...(packagedConvex ? { packagedRuntimeEvidence: packagedConvex.evidence } : {}),
      ...(worldSiteEvidence ? { worldSiteEvidence } : {}),
      gapWu: worstEval.gapWu,
      toleranceWu: worstEval.toleranceWu,
      coverageWu: worstEval.coverageWu,
      stickWu: worstEval.stickWu,
      overTolerance: worstEval.overTolerance,
      throatSealed: worstEval.throatSealed,
      outline: worstEval.outline,
      ...(worstEval.visibleGapWu != null ? { visibleGapWu: worstEval.visibleGapWu } : {}),
      ...(worstEval.visibleOutline ? { visibleOutline: worstEval.visibleOutline } : {}),
      worstSize: worst.name,
    },
    measuredProportions: proportionsMeasured,
    proposedSkin: skin,
    opening: row.opening || null,
    frozenMesh: row.frozenMesh === true,
    meshHash: row.frozenMesh ? measured.meshHash : null,
    solid: row.solid === true,
    status: status.status,
    reasons: status.reasons,
    note: packagedConvex
      ? 'Explicit lastShift.physicsBody runtime convex union; legacy query OBBs are approximate. XZ vertex coverage and sampled reverse residual do not establish full 3D surface equivalence. No inferred skin adopted.'
      : row.runtimeColliderFixed === true
      ? `Fixed runtime collider owned by ${row.runtimeCollisionAuthority}; proposed skin is diagnostic only.`
      : status.note,
    tasteBudget: null,
  };
  return withTaste(built, measured, status);
}

async function buildCensus() {
  const fullCatalog = liveSolidGlbCatalog().concat(
    ROCK_INTERIOR_KIT_MODELS.map(model => ({ id: model.id, family: 'place', rockInterior: model })),
  );
  if (APPEND_SELECTED) {
    const id = [...ONLY_IDS][0];
    if (fullCatalog.filter(row => row.id === id).length !== 1 || fullCatalog.some(row => row.family === id)) {
      throw new Error('--append-selected rejects unknown, ambiguous or family selection');
    }
    const previous = JSON.parse(readFileSync(OUT, 'utf8'));
    if (previous.rows.some(row => row.id === id)) throw new Error('--append-selected refuses an existing census row');
  }
  if ([...ONLY_IDS].some(id => !fullCatalog.some(row => row.id === id || row.family === id))) throw new Error('Unknown --only selection');
  const catalog = fullCatalog.filter((row) => !ONLY || ONLY_IDS.has(row.family) || ONLY_IDS.has(row.id));
  const rows = [];
  const cachedGlb = glbReader(catalog);
  let index = 0;
  for (const row of catalog) {
    index += 1;
    process.stderr.write(`\r[model-truth] ${index}/${catalog.length} ${row.id}`.padEnd(80));
    if (row.rockInterior) {
      rows.push(measureRockInteriorRow(row.rockInterior));
      continue;
    }
    try {
      rows.push(await measureRow(row, cachedGlb));
    } catch (error) {
      rows.push({
        id: row.id,
        family: row.family,
        url: row.file || null,
        status: 'red',
        reasons: ['measure-failed'],
        note: error && error.message ? error.message : String(error),
        tasteBudget: null,
      });
    }
  }
  process.stderr.write('\n');
  // Procedural habitation parts (fh2-u-habitation-kit fix round) and the Nest bay baffle
  // (fh2-u-nest-baffle) have no GLB to measure: their census rows carry authored
  // footprint skins and are preserved verbatim from the previous census on a
  // full rebuild, so --check stays honest instead of silently dropping their
  // solid bodies.
  if (!ONLY) {
    try {
      const previous = JSON.parse(readFileSync(OUT, 'utf8'));
      const authoredIds = new Set([...HABITATION_KIT_IDS, NEST_BAFFLE_PLACE_ID]);
      for (const row of previous.rows || []) {
        if (authoredIds.has(row.id) && !rows.some((entry) => entry.id === row.id)) rows.push(row);
      }
    } catch { /* first build: no previous census to preserve from */ }
  }
  rows.sort((a, b) => a.family.localeCompare(b.family) || a.id.localeCompare(b.id));
  const red = rows.filter((row) => row.status === 'red').length;
  return {
    schema: 'spaceface.modelTruthCensus.v1',
    generatedBy: 'scripts/model-truth-census.mjs',
    law: {
      flightPlaneStickOut: 'max(2 WU, 12% of silhouette radius)',
      cameraNearMarginWu: 1,
      lodOutline: 'max(4 WU, 8% of LOD0 radius)',
      maxProxyPrimitives: 32,
    },
    counts: {
      rows: rows.length,
      red,
      green: rows.length - red,
    },
    rows,
  };
}

let census = stable(await buildCensus());
if (APPEND_SELECTED) {
  const previous = JSON.parse(readFileSync(OUT, 'utf8'));
  if (census.rows.length !== 1 || census.rows[0].status !== 'green'
    || previous.rows.some(row => row.id === census.rows[0].id)) {
    throw new Error('Append selected requires one passing measured new row');
  }
  const rows = [...previous.rows, census.rows[0]];
  const red = rows.filter(row => row.status === 'red').length;
  census = { ...previous, counts: { ...previous.counts, rows: rows.length, red, green: rows.length - red }, rows };
  console.log('[model-truth] appended one passing measured row; preserved every prior row without remeasurement');
}
if (UPDATE_SELECTED) {
  const previous = JSON.parse(readFileSync(OUT, 'utf8'));
  const selected = new Map(census.rows.map(row => [row.id, row]));
  if (!selected.size || [...selected.keys()].some(id => !previous.rows.some(row => row.id === id))) {
    throw new Error('Selected update refuses empty selection or rows absent from the existing census');
  }
  const rows = previous.rows.map(row => selected.get(row.id) || row);
  const red = rows.filter(row => row.status === 'red').length;
  census = { ...previous, counts: { ...previous.counts, rows: rows.length, red, green: rows.length - red }, rows };
  console.log(`[model-truth] refreshed only ${selected.size} rows; preserved ${rows.length - selected.size} prior rows without remeasurement`);
}
// Same line-ending defect class as scripts/extract-localization.mjs documents: the census
// is written LF but a Windows checkout reads back CRLF, so byte-wise freshness must compare
// normalized text so a checkout's line-ending setting does not change the comparison.
const normalizeEol = (value) => value.replace(/\r\n/g, '\n');

const text = `${JSON.stringify(census, null, 2)}\n`;
if (CHECK) {
  if (!existsSync(OUT)) {
    console.error(`[model-truth] missing ${OUT}`);
    process.exit(1);
  }
  const committed = readFileSync(OUT, 'utf8');
  if (normalizeEol(committed) !== normalizeEol(text)) {
    console.error('[model-truth] committed census does not match a fresh run');
    process.exit(1);
  }
  console.log(`[model-truth] census matches (${census.counts.rows} rows, ${census.counts.red} red)`);
} else {
  writeFileSync(OUT, text);
  // The page refuses a census whose bytes are not the pinned ones, so the pin moves with the file.
  const pin = join(dirname(OUT), 'modelTruth.js');
  const source = existsSync(pin) ? readFileSync(pin, 'utf8') : '';
  const digest = createHash('sha256').update(text).digest('hex');
  const pinned = source.replace(/(CENSUS_SHA256 = ')[0-9a-f]{64}/, (_, head) => head + digest);
  if (pinned !== source) writeFileSync(pin, pinned);
  console.log(`[model-truth] wrote ${census.counts.rows} rows, ${census.counts.red} red, ${census.counts.green} green`);
}
