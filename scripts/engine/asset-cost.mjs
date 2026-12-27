#!/usr/bin/env node
// Per-package asset cost: the number for the asset pass (HANDOFF-ASSET-PASS-2026-12-04, section B).
//   node scripts/engine/asset-cost.mjs                         every runtime render package
//   node scripts/engine/asset-cost.mjs --keys=a,b,c            a subset
//   node scripts/engine/asset-cost.mjs --slot=hull --status="needs follow-up"
//   node scripts/engine/asset-cost.mjs --json=<path>           also write the full report
//   node scripts/engine/asset-cost.mjs --diff=<report.json>    compare the tree with a saved report
//   node scripts/engine/asset-cost.mjs --fleet                 Swarm roster + Foundry hall totals
// Headless. Counts what a package submits when the whole model is in range: visible triangles and
// primitives per LOD tier, the materials those primitives use, and the GPU bytes of the unique
// images they bind. Collision helpers (COLLISION_HULL, nonRender) are never drawn and never counted.
// A primitive is one submission unless the renderer batches it, so "draws" is an upper bound that is
// comparable run to run; it is not a frame-time measurement.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { read as readKtx2 } from 'ktx-parse';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PASS = resolve(ROOT, 'design/program/fleet/graphics-asset-review/material-pass');
const KHR_DF_MODEL_ETC1S = 163;
const KHR_DF_MODEL_UASTC = 166;
const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
// Bytes per texel of the desktop transcode target Three's KTX2Loader picks under D3D11/WebGL2.
const VK_BYTES_PER_TEXEL = {
  9: 1, 16: 1, 17: 1, 37: 4, // R8, R8G8?/RG8, RG8, RGBA8
  131: 0.5, 137: 1, 139: 0.5, 140: 1, 145: 1, // BC1, BC3, BC4, BC5, BC7
};

const arg = (name) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};
const KEYS = arg('keys') ? new Set(arg('keys').split(',').map((s) => s.trim()).filter(Boolean)) : null;
const SLOT = arg('slot');
const STATUS = arg('status');

function glbJson(bytes) {
  const jsonLength = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
}

function imageGpuBytes(width, height, ktx) {
  const levels = ktx?.levels?.length || 1;
  const descriptor = ktx?.dataFormatDescriptor?.[0];
  const vkFormat = ktx?.vkFormat ?? 0;
  let perTexel;
  // Under D3D11/WebGL2 the desktop exposes EXT_texture_compression_bptc and not ASTC, and Three's
  // KTX2Loader ranks BC7 ahead of DXT for both Basis formats, so ETC1S lands at BC7 too (1 byte per
  // texel), not BC1. Only an ETC2-only device (many phones) gets ETC1 at half that.
  if (vkFormat !== 0) perTexel = VK_BYTES_PER_TEXEL[vkFormat] ?? 1;
  else if (descriptor?.colorModel === KHR_DF_MODEL_UASTC) perTexel = 1; // -> BC7 / ASTC 4x4
  else if (descriptor?.colorModel === KHR_DF_MODEL_ETC1S) perTexel = 1; // -> BC7 on desktop; ETC1 (0.5) where only ETC2 exists
  else perTexel = 1;
  return Math.round(width * height * perTexel * (levels > 1 ? 4 / 3 : 1));
}

function primitiveTris(json, primitive) {
  const mode = primitive.mode ?? 4;
  const count = primitive.indices !== undefined ? json.accessors[primitive.indices].count : json.accessors[primitive.attributes.POSITION].count;
  if (mode === 4) return Math.floor(count / 3);
  if (mode === 5 || mode === 6) return Math.max(count - 2, 0); // strip / fan
  return 0;
}

// Column-major 4x4 in glTF order. Quantized packages keep POSITION accessors in integer space and
// dequantize through the node transform, so the model size is only known after this is applied.
function nodeMatrix(node) {
  if (node.matrix) return node.matrix.slice();
  const [tx, ty, tz] = node.translation || [0, 0, 0];
  const [sx, sy, sz] = node.scale || [1, 1, 1];
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
function multiply(a, b) { // a * b
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}
function applyPoint(m, p) {
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  return [x, y, z];
}
function worldMatrices(json) {
  const scene = json.scenes?.[json.scene ?? 0];
  const world = new Map();
  const parentOf = new Map();
  for (const node of json.nodes || []) for (const child of node.children || []) parentOf.set(child, node);
  const visit = (index, parent) => {
    const node = json.nodes[index];
    const matrix = parent ? multiply(parent, nodeMatrix(node)) : nodeMatrix(node);
    world.set(index, matrix);
    for (const child of node.children || []) visit(child, matrix);
  };
  for (const index of scene?.nodes || []) visit(index, null);
  for (let i = 0; i < (json.nodes || []).length; i++) if (!world.has(i)) visit(i, null);
  return world;
}

/** Cost of one runtime render package. Returns null when the package file is missing. */
export function measurePackage(pilot) {
  const file = resolve(ROOT, pilot.outputDir, 'render.glb');
  if (!existsSync(file)) return null;
  const bytes = readFileSync(file);
  const json = glbJson(bytes);
  const jsonLength = bytes.readUInt32LE(12);
  const binStart = 20 + jsonLength + 8;
  const asset = json.scenes?.[json.scene ?? 0]?.extras?.spacefaceAsset || json.scenes?.[json.scene ?? 0]?.extras || {};
  const packageLod = /^lod[012]$/.test(String(asset.lod)) ? asset.lod : 'lod0';

  const tiers = { lod0: { tris: 0, draws: 0, nodes: 0 }, lod1: { tris: 0, draws: 0, nodes: 0 }, lod2: { tris: 0, draws: 0, nodes: 0 } };
  const usedMaterials = new Set();
  // A shared position or index accessor is resident once, even across draws.
  const usedAccessors = new Set();
  let geometryBytes = 0;
  const countAccessor = (index) => {
    if (index === undefined || usedAccessors.has(index)) return;
    usedAccessors.add(index);
    const accessor = json.accessors[index];
    geometryBytes += accessor.count * COMPONENTS[accessor.type] * COMPONENT_BYTES[accessor.componentType];
  };
  // Static-merge floor: non-dynamic same-material leaves under one parent and one LOD tier can
  // join into one primitive. The gap between the floor and the real count is what merging can save.
  const dynamicTokens = pilot.dynamicNameIncludes || [];
  const preserveTokens = pilot.preserveNameIncludes || [];
  const parentOf = new Map();
  (json.nodes || []).forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
  const underDynamic = (index) => {
    for (let i = index; i !== undefined; i = parentOf.get(i)) {
      const name = String(json.nodes[i].name || '');
      if (dynamicTokens.some((token) => name.includes(token))) return true;
    }
    return false;
  };
  const staticBuckets = new Map();
  // Node extras that give a leaf its own runtime identity (socket, hook, pivot): it must stay a node.
  const SEMANTIC_NODE_EXTRAS = ['socket', 'spaceface.socket', 'forge_hook', 'spacefaceHook', 'forge_motion_pivot', 'spacefaceInstance', 'spaceface.instancePivot', 'previewOnly', 'nonRender', 'collision'];
  const isStaticLeaf = (index, node, extras, material) => {
    const name = String(node.name || '');
    if (underDynamic(index) || preserveTokens.some((token) => name.includes(token))) return false;
    if ((material.alphaMode || 'OPAQUE') !== 'OPAQUE' || material.extensions?.KHR_materials_transmission) return false;
    return !SEMANTIC_NODE_EXTRAS.some((key) => extras[key] !== undefined);
  };
  const vertex = { tangentWithoutNormal: 0, texcoord1Unused: 0, color0: 0, uint32Indices: 0, texcoord2Plus: 0 };
  let hiddenHelperTris = 0;
  // Model-space size from the POSITION accessor bounds (node translation applied; rotation and
  // scale are not, so a transformed part can only make this a slight over-estimate).
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const world = worldMatrices(json);
  // Normalized integer accessors carry min/max in integer units; the real value is unit-scaled.
  const NORMALIZED_DIVISOR = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
  const grow = (accessor, matrix) => {
    if (!accessor?.min || !accessor?.max) return;
    const divisor = accessor.normalized ? NORMALIZED_DIVISOR[accessor.componentType] || 1 : 1;
    const lo = accessor.min.map((v) => v / divisor), hi = accessor.max.map((v) => v / divisor);
    for (let c = 0; c < 8; c++) {
      const p = applyPoint(matrix, [0, 1, 2].map((i) => (c >> i) & 1 ? hi[i] : lo[i]));
      for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p[i]); max[i] = Math.max(max[i], p[i]); }
    }
  };

  for (const [nodeIndex, node] of (json.nodes || []).entries()) {
    if (node.mesh === undefined) continue;
    const extras = node.extras || {};
    const hidden = node.name === 'COLLISION_HULL' || extras.nonRender === true || extras.spaceface?.nonRender === true;
    const mesh = json.meshes[node.mesh];
    if (!mesh) continue;
    if (hidden) {
      for (const primitive of mesh.primitives || []) hiddenHelperTris += primitiveTris(json, primitive);
      continue;
    }
    // A split-file LOD sibling (atlas_lod1: spacefaceAsset.lod = lod1) names its own meshes LOD0_*, so
    // only a lod0 package can hold several tiers; every other package is one tier, its own.
    // The compiler keeps animated hooks (drive, lamps, breakaways) on a
    // named pivot, with one anonymous child for the meshopt decode frame.
    // Charge its triangles to the tier that actually shows the parent.
    const tierName = node.name || json.nodes[parentOf.get(nodeIndex)]?.name;
    const nested = packageLod === 'lod0' ? tierName?.match(/LOD([012])/i)?.[1] : null;
    const nodeExtrasLod = nested == null && packageLod === 'lod0' ? extras.spacefaceLod ?? extras.spaceface?.lod ?? extras.lod : null;
    const resolvedTier = nested != null ? `lod${nested}` : (/^lod[012]$/.test(String(nodeExtrasLod)) ? String(nodeExtrasLod).toLowerCase() : packageLod);
    const t = tiers[resolvedTier] || tiers[packageLod];
    const matrix = world.get(nodeIndex);
    let nodeDrawn = false;
    for (const primitive of mesh.primitives || []) {
      for (const index of Object.values(primitive.attributes || {})) countAccessor(index);
      countAccessor(primitive.indices);
      const count = primitiveTris(json, primitive);
      const material = json.materials?.[primitive.material];
      if (!material || count <= 0) continue;
      nodeDrawn = true;
      t.tris += count;
      if (resolvedTier === packageLod || packageLod === 'lod0') grow(json.accessors[primitive.attributes.POSITION], matrix);
      t.draws += 1;
      usedMaterials.add(primitive.material);
      if (primitive.indices !== undefined && json.accessors[primitive.indices].componentType === 5125) vertex.uint32Indices += 1;
      const attrs = primitive.attributes || {};
      if (attrs.TANGENT !== undefined && !material.normalTexture) vertex.tangentWithoutNormal += 1;
      const usedUvSets = new Set();
      const pbr = material.pbrMetallicRoughness || {};
      for (const info of [pbr.baseColorTexture, pbr.metallicRoughnessTexture, material.normalTexture, material.occlusionTexture, material.emissiveTexture]) {
        if (info) usedUvSets.add(info.extensions?.KHR_texture_transform?.texCoord ?? info.texCoord ?? 0);
      }
      for (let u = 1; u < 8; u++) {
        if (attrs[`TEXCOORD_${u}`] === undefined) continue;
        if (!usedUvSets.has(u)) {
          if (u === 1) vertex.texcoord1Unused += 1; else vertex.texcoord2Plus += 1;
        }
      }
      if (attrs.COLOR_0 !== undefined) vertex.color0 += 1;
      if (isStaticLeaf(nodeIndex, node, extras, material)) {
        const bucketKey = `${parentOf.get(nodeIndex) ?? 'scene'}|${resolvedTier}|${primitive.material}`;
        staticBuckets.set(bucketKey, (staticBuckets.get(bucketKey) || 0) + 1);
      }
    }
    if (nodeDrawn) t.nodes += 1;
  }

  // Textures: unique images the used materials bind, with GPU bytes for each.
  const imageSource = (textureIndex) => {
    const texture = json.textures?.[textureIndex];
    if (!texture) return undefined;
    return texture.extensions?.KHR_texture_basisu?.source ?? texture.source;
  };
  const images = new Map(); // identity -> record
  const boundSlots = new Map(); // image identity -> Set(slot)
  const textureSets = new Map(); // texture-set key -> material names that differ only by factor
  const materialNames = [];
  let alphaMaterials = 0, emissiveMaterials = 0, transmissionMaterials = 0, doubleSided = 0;
  for (const materialIndex of usedMaterials) {
    const m = json.materials[materialIndex];
    materialNames.push(m.name || `(unnamed ${materialIndex})`);
    if ((m.alphaMode || 'OPAQUE') !== 'OPAQUE') alphaMaterials += 1;
    if (m.emissiveTexture || (m.emissiveFactor || []).some((v) => v > 0)) emissiveMaterials += 1;
    if (m.extensions?.KHR_materials_transmission) transmissionMaterials += 1;
    if (m.doubleSided) doubleSided += 1;
    const pbr = m.pbrMetallicRoughness || {};
    const slots = { baseColor: pbr.baseColorTexture, orm: pbr.metallicRoughnessTexture, normal: m.normalTexture, occlusion: m.occlusionTexture, emissive: m.emissiveTexture };
    const setKey = [];
    for (const [slot, info] of Object.entries(slots)) {
      if (!info) { setKey.push(`${slot}:-`); continue; }
      const imageIndex = imageSource(info.index);
      setKey.push(`${slot}:${imageIndex ?? 'x'}`);
      if (imageIndex === undefined) continue;
      const image = json.images?.[imageIndex];
      if (!image) continue;
      const identity = image.uri || `embed:${pilot.key}:${imageIndex}`;
      if (!images.has(identity)) {
        let data = null;
        if (image.uri) {
          const path = resolve(ROOT, pilot.outputDir, image.uri);
          data = existsSync(path) ? readFileSync(path) : null;
        } else if (image.bufferView !== undefined) {
          const view = json.bufferViews[image.bufferView];
          const start = binStart + (view.byteOffset || 0);
          data = bytes.subarray(start, start + view.byteLength);
        }
        let ktx = null;
        try { ktx = data ? readKtx2(data) : null; } catch { ktx = null; }
        const hash = data ? createHash('sha256').update(data).digest('hex') : null;
        images.set(identity, {
          name: image.name || '', ref: identity, shared: !!image.uri, hash,
          width: ktx?.pixelWidth || 0, height: ktx?.pixelHeight || 0, levels: ktx?.levels?.length || 0,
          format: ktx ? (ktx.vkFormat ? `vk${ktx.vkFormat}` : (ktx.dataFormatDescriptor[0].colorModel === KHR_DF_MODEL_UASTC ? 'uastc' : 'etc1s')) : 'unreadable',
          alpha: !!(ktx && !ktx.vkFormat && (ktx.dataFormatDescriptor[0].flags & 1)),
          fileBytes: data ? data.length : 0, gpuBytes: ktx ? imageGpuBytes(ktx.pixelWidth, ktx.pixelHeight, ktx) : 0,
        });
      }
      if (!boundSlots.has(identity)) boundSlots.set(identity, new Set());
      boundSlots.get(identity).add(slot);
    }
    const key = setKey.join('|');
    if (!textureSets.has(key)) textureSets.set(key, []);
    textureSets.get(key).push(m.name || `(unnamed ${materialIndex})`);
  }
  // Materials that bind the same images in the same slots and differ only by scalar factor.
  const foldable = [...textureSets.values()].filter((names) => names.length > 1)
    .map((names) => ({ names, extra: names.length - 1 }));

  const imageList = [...images.values()];
  const present = Object.fromEntries(Object.entries(tiers).filter(([, t]) => t.draws > 0).map(([k, t]) => [k, t]));
  return {
    key: pilot.key, slot: pilot.slot, runtimeAssetId: pilot.runtimeAssetId, packageLod,
    package: `${pilot.outputDir}/render.glb`, sha256: createHash('sha256').update(bytes).digest('hex'),
    fileBytes: bytes.length, jsonBytes: jsonLength, geometryBytes,
    extentM: Number.isFinite(min[0]) ? Number(Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]).toFixed(2)) : null,
    tris: { lod0: tiers.lod0.tris, lod1: tiers.lod1.tris, lod2: tiers.lod2.tris },
    trisActive: tiers[packageLod].tris, drawsActive: tiers[packageLod].draws,
    // Draws that static merging could still remove: (siblings - 1) per static same-material bucket.
    mergeGap: [...staticBuckets.values()].reduce((n, count) => n + Math.max(count - 1, 0), 0),
    draws: { lod0: tiers.lod0.draws, lod1: tiers.lod1.draws, lod2: tiers.lod2.draws },
    nodes: Object.fromEntries(Object.entries(tiers).map(([k, t]) => [k, t.nodes])),
    tiers: Object.keys(present),
    materials: usedMaterials.size, materialNames,
    alphaMaterials, emissiveMaterials, transmissionMaterials, doubleSided,
    foldable, textureSets: textureSets.size,
    nearFlatImages: imageList.filter((i) => i.fileBytes / Math.max(1, i.width * i.height / 1000) < 10).map((i) => i.name),
    images: imageList.length, gpuMB: imageList.reduce((n, i) => n + i.gpuBytes, 0) / 1048576,
    maxImage: imageList.reduce((n, i) => Math.max(n, i.width, i.height), 0),
    imageList,
    vertex, hiddenHelperTris,
  };
}

export function measureAll({ keys = null, slot = null, status = null } = {}) {
  const pilots = JSON.parse(readFileSync(resolve(ROOT, 'assets/ships/render-packages/pilots.json'), 'utf8')).pilots;
  let rows = readFileSync(resolve(PASS, 'packages.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const statusByKey = new Map(rows.map((r) => [r.key, r.status]));
  rows = pilots.filter((p) => (!keys || keys.has(p.key)) && (!slot || p.slot === slot))
    .map((p) => {
      const row = measurePackage(p);
      if (row && statusByKey.has(row.key)) row.reviewStatus = statusByKey.get(row.key);
      return row;
    }).filter(Boolean);
  if (status) {
    const keep = rows.filter((r) => r.reviewStatus === status);
    return keep;
  }
  return rows;
}

function summarize(rows) {
  const uniqueImages = new Map();
  for (const row of rows) for (const image of row.imageList) if (image.hash) uniqueImages.set(image.hash, image.gpuBytes);
  const gpuMB = [...uniqueImages.values()].reduce((n, b) => n + b, 0) / 1048576;
  return {
    packages: rows.length,
    trisLod0: rows.reduce((n, r) => n + r.tris.lod0, 0), trisLod1: rows.reduce((n, r) => n + r.tris.lod1, 0), trisLod2: rows.reduce((n, r) => n + r.tris.lod2, 0),
    drawsLod0: rows.reduce((n, r) => n + r.draws.lod0, 0),
    trisActive: rows.reduce((n, r) => n + r.trisActive, 0), drawsActive: rows.reduce((n, r) => n + r.drawsActive, 0),
    drawsActiveMax: rows.reduce((n, r) => Math.max(n, r.drawsActive), 0),
    materialsSum: rows.reduce((n, r) => n + r.materials, 0), materialsMax: rows.reduce((n, r) => Math.max(n, r.materials), 0),
    drawsMax: rows.reduce((n, r) => Math.max(n, r.draws.lod0), 0),
    uniqueImages: uniqueImages.size, uniqueGpuMB: Number(gpuMB.toFixed(2)),
    packageGpuMBSum: Number(rows.reduce((n, r) => n + r.gpuMB, 0).toFixed(2)),
    fileMBSum: Number((rows.reduce((n, r) => n + r.fileBytes, 0) / 1048576).toFixed(1)),
  };
}

function printTable(rows) {
  const pad = (v, n) => String(v).padStart(n);
  console.log(pad('tris0', 8), pad('tris1', 8), pad('tris2', 7), pad('dr0', 4), pad('dr1', 4), pad('dr2', 4), pad('mat', 4), pad('img', 4), pad('gpuMB', 7), pad('fileKB', 7), pad('m', 7), 'slot      flags                            key');
  for (const r of rows) {
    const flags = [];
    if (r.vertex.tangentWithoutNormal) flags.push('tang' + r.vertex.tangentWithoutNormal);
    if (r.vertex.texcoord1Unused) flags.push('uv1x' + r.vertex.texcoord1Unused);
    if (r.vertex.texcoord2Plus) flags.push('uv2+' + r.vertex.texcoord2Plus);
    if (r.vertex.uint32Indices) flags.push('idx32x' + r.vertex.uint32Indices);
    const fold = r.foldable.reduce((n, f) => n + f.extra, 0);
    if (fold) flags.push('fold' + fold);
    if (r.transmissionMaterials) flags.push('transm' + r.transmissionMaterials);
    if (r.tris.lod0 > 0 && r.tris.lod1 > 0) {
      const q = r.tris.lod1 / r.tris.lod0;
      if (q > 0.6 || q < 0.4) flags.push('lod1=' + q.toFixed(2));
      if (r.tris.lod2 > 0) { const q2 = r.tris.lod2 / r.tris.lod0; if (q2 > 0.25 || q2 < 0.15) flags.push('lod2=' + q2.toFixed(2)); }
    }
    console.log(pad(r.tris.lod0, 8), pad(r.tris.lod1, 8), pad(r.tris.lod2, 7), pad(r.draws.lod0, 4), pad(r.draws.lod1, 4), pad(r.draws.lod2, 4), pad(r.materials, 4), pad(r.images, 4), pad(r.gpuMB.toFixed(2), 7), pad(Math.round(r.fileBytes / 1024), 7), pad(r.extentM ?? '?', 7), r.slot.padEnd(9), (flags.join(' ') || '-').padEnd(31), r.key);
  }
}

/** Sum the packages a Swarm run can field: the 30 enemy hulls, their debris bodies and arena props. */
async function fleet() {
  const { swarmContentManifest } = await import('../../src/render/contentManifest.js');
  const { measureFoundry } = await import('./triangle-budget.mjs');
  const pilots = JSON.parse(readFileSync(resolve(ROOT, 'assets/ships/render-packages/pilots.json'), 'utf8')).pilots;
  const hulls = new Map();
  for (const entry of swarmContentManifest({}).entries) {
    if (entry.family === 'enemy-hull' && entry.shipId) {
      const stem = String(entry.shipId).replace(/^ship_/, '').replace(/_/g, '-');
      const key = pilots.find((p) => p.slot === 'hull' && (p.key === stem || p.key.startsWith(`${stem}-`)) && !/-lod[12]$/.test(p.key))?.key;
      if (key) hulls.set(key, (hulls.get(key) || 0) + 1);
    }
    if (entry.family === 'debris-body') {
      const key = String(entry.id).replace(/^place_/, '').replace(/_/g, '-');
      if (pilots.some((p) => p.key === key)) hulls.set(key, (hulls.get(key) || 0) + 1);
    }
  }
  const rows = measureAll().filter((r) => hulls.has(r.key));
  console.log(`Swarm roster: ${hulls.size} distinct hull/debris packages`);
  for (const r of rows) console.log(`  ${r.key.padEnd(34)} tris0 ${String(r.tris.lod0).padStart(7)}  lod1 ${String(r.tris.lod1).padStart(7)}  lod2 ${String(r.tris.lod2).padStart(6)}  draws ${String(r.draws.lod0).padStart(3)}  mats ${String(r.materials).padStart(2)}  gpu ${r.gpuMB.toFixed(2)} MB`);
  const total = summarize(rows);
  console.log(`  totals: lod0 tris ${total.trisLod0}, lod1 ${total.trisLod1}, lod2 ${total.trisLod2}; draws/hull avg ${(total.drawsLod0 / rows.length).toFixed(1)} max ${total.drawsMax}; materials/hull avg ${(total.materialsSum / rows.length).toFixed(1)} max ${total.materialsMax}; unique texture GPU ${total.uniqueGpuMB} MB over ${total.uniqueImages} images`);
  const hall = await measureFoundry({ root: 'release' });
  console.log(`Foundry hall (static, release): ${hall.total} triangles (${hall.propTotal} authored props + ${hall.proceduralTotal} code-built)`);
  return { hulls: rows, hullTotals: total, foundryStaticTriangles: hall.total };
}

function diff(beforePath) {
  const before = JSON.parse(readFileSync(resolve(ROOT, beforePath), 'utf8'));
  const beforeByKey = new Map(before.packages.map((p) => [p.key, p]));
  const rows = measureAll();
  let out = 'key                                   tris0 before->after      draws0        mats        gpuMB        fileKB';
  for (const r of rows) {
    const b = beforeByKey.get(r.key);
    if (!b) continue;
    const changed = b.tris.lod0 !== r.tris.lod0 || b.draws.lod0 !== r.draws.lod0 || b.materials !== r.materials || Math.abs(b.gpuMB - r.gpuMB) > 0.005 || b.fileBytes !== r.fileBytes;
    if (!changed) continue;
    out += `\n${r.key.padEnd(38)}${String(b.tris.lod0).padStart(8)} -> ${String(r.tris.lod0).padEnd(8)}  ${String(b.draws.lod0).padStart(3)} -> ${String(r.draws.lod0).padEnd(3)}   ${String(b.materials).padStart(2)} -> ${String(r.materials).padEnd(2)}   ${b.gpuMB.toFixed(2).padStart(7)} -> ${r.gpuMB.toFixed(2).padEnd(7)} ${Math.round(b.fileBytes / 1024)} -> ${Math.round(r.fileBytes / 1024)}`;
  }
  console.log(out);
  const sb = summarize(before.packages), sa = summarize(rows);
  console.log(`\nall packages: lod0 tris ${sb.trisLod0} -> ${sa.trisLod0}; lod1 ${sb.trisLod1} -> ${sa.trisLod1}; lod2 ${sb.trisLod2} -> ${sa.trisLod2}; draws ${sb.drawsLod0} -> ${sa.drawsLod0}; materials ${sb.materialsSum} -> ${sa.materialsSum}; unique GPU ${sb.uniqueGpuMB} -> ${sa.uniqueGpuMB} MB; package GPU sum ${sb.packageGpuMBSum} -> ${sa.packageGpuMBSum} MB; files ${sb.fileMBSum.toFixed(1)} -> ${sa.fileMBSum.toFixed(1)} MB`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--fleet')) {
    const f = await fleet();
    if (arg('json')) writeFileSync(resolve(ROOT, arg('json')), `${JSON.stringify(f, null, 1)}\n`);
  } else if (arg('diff')) {
    diff(arg('diff'));
  } else {
    const rows = measureAll({ keys: KEYS, slot: SLOT, status: STATUS });
    if (!rows.length) { console.log('no packages matched'); process.exit(1); }
    printTable(rows);
    const s = summarize(rows);
    console.log(`\n${s.packages} packages: active-tier tris ${s.trisActive}, draws ${s.drawsActive} (max ${s.drawsActiveMax}); lod0 tris ${s.trisLod0}, lod1 ${s.trisLod1}, lod2 ${s.trisLod2}; draws lod0 ${s.drawsLod0} (max ${s.drawsMax}); materials ${s.materialsSum} (max ${s.materialsMax}); unique texture GPU ${s.uniqueGpuMB} MB over ${s.uniqueImages} images; package GPU sum ${s.packageGpuMBSum} MB; files ${s.fileMBSum.toFixed(1)} MB`);
    if (arg('json')) writeFileSync(resolve(ROOT, arg('json')), `${JSON.stringify({ generatedAt: new Date().toISOString(), totals: s, packages: rows }, null, 1)}\n`);
  }
}
