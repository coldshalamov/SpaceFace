// Find textures that are bound but carry almost no information: a map that decodes to a near-flat
// colour is the failure mode a "material has a baseColorTexture" check cannot see. It also flags
// the known neutral-placeholder image by name.
//
//   node scripts/audit-degenerate-textures.mjs
//   node scripts/audit-degenerate-textures.mjs --json=out.json
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { RENDER_PACKAGE_PILOTS } from '../src/render/renderPackageManifest.js';
import { parseReleaseGlbPayload } from '../tools/art/lib/ktx2MaterialRoleValidation.mjs';

const jsonArg = process.argv.find((a) => a.startsWith('--json='));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// KTX2 header: 12-byte identifier, then vkFormat(u32) typeSize(u32) pixelWidth pixelHeight
// pixelDepth layerCount faceCount levelCount supercompressionScheme.
function readKtx2(buf) {
  const id = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 48) return null;
  for (let i = 0; i < 12; i++) if (buf[i] !== id[i]) return null;
  return {
    vkFormat: buf.readUInt32LE(12),
    width: buf.readUInt32LE(20),
    height: buf.readUInt32LE(24),
    levels: buf.readUInt32LE(40),
    scheme: buf.readUInt32LE(44),
    bytes: buf.length,
  };
}

function packageImages(pilot) {
  const metadata = JSON.parse(fs.readFileSync(pilot.metadataUrl, 'utf8'));
  const dir = path.dirname(pilot.metadataUrl);
  const glb = path.join(dir, metadata.render.uri);
  const bytes = fs.readFileSync(glb);
  const packageSha256 = sha256(bytes);
  if (packageSha256 !== metadata.render.sha256 || metadata.contentHash !== pilot.expectedContentHash) {
    throw new Error('render payload or metadata differs from the shipping manifest');
  }
  const { gltf: json, binary } = parseReleaseGlbPayload(bytes, glb);
  return (json.images || []).map((im, imageIndex) => {
    const view = json.bufferViews?.[im.bufferView];
    const start = view?.byteOffset ?? 0;
    const resource = metadata.render.resources?.find(({ uri }) => uri === im.uri);
    const source = resource && path.join(dir, resource.uri);
    const data = view ? binary.subarray(start, start + view.byteLength) : source && fs.readFileSync(source);
    if (!data?.length || (view && data.length !== view.byteLength)) throw new Error(`missing image ${imageIndex}`);
    const imageSha256 = sha256(data);
    if (resource && resource.sha256 !== imageSha256) throw new Error(`shared image ${imageIndex} changed`);
    return {
      index: imageIndex,
      mime: im.mimeType ?? (source && 'image/ktx2'),
      name: im.name || '',
      packageSha256,
      imageSha256,
      ...(source ? { source: source.split(path.sep).join('/') } : {}),
      roles: boundRoles(json, imageIndex),
      data,
    };
  });
}

function boundRoles(json, imageIndex) {
  const roles = [];
  const texIdx = new Set();
  // Basis-compressed textures put their image index under KHR_texture_basisu.source; a plain
  // PNG/JPEG texture keeps it on texture.source. Both forms appear in this fleet.
  (json.textures || []).forEach((t, i) => {
    const src = t.extensions?.KHR_texture_basisu?.source ?? t.source;
    if (src === imageIndex) texIdx.add(i);
  });
  if (!texIdx.size) return roles;
  for (const m of json.materials || []) {
    const pb = m.pbrMetallicRoughness || {};
    if (pb.baseColorTexture && texIdx.has(pb.baseColorTexture.index)) roles.push(`${m.name}:baseColor`);
    if (m.normalTexture && texIdx.has(m.normalTexture.index)) roles.push(`${m.name}:normal`);
    if (pb.metallicRoughnessTexture && texIdx.has(pb.metallicRoughnessTexture.index)) roles.push(`${m.name}:orm`);
    if (m.occlusionTexture && texIdx.has(m.occlusionTexture.index)) roles.push(`${m.name}:occlusion`);
    if (m.emissiveTexture && texIdx.has(m.emissiveTexture.index)) roles.push(`${m.name}:emissive`);
  }
  return roles;
}

// ETC1S/basis compressed payload size is a decent proxy for information content: a flat 256px tile
// lands in the low hundreds of bytes, a detailed one in the thousands. A ratio below ~1.5 bytes per
// 1000 texels across the top mip is suspicious; we report the raw figure so judgement is visible.
const rows = [];
const placeholder = [];
const errors = [];
const bindings = [];
for (const pilot of RENDER_PACKAGE_PILOTS) {
  const key = path.basename(path.dirname(pilot.metadataUrl));
  let images;
  try { images = packageImages(pilot); } catch (error) { errors.push({ key, error: error.message }); continue; }
  for (const { data, ...im } of images) {
    const info = im.mime === 'image/ktx2' ? readKtx2(data) : null;
    if (jsonArg) bindings.push({ key, ...im, bytes: data.length, width: info?.width, height: info?.height });
    const texels = info ? info.width * info.height : 0;
    const bpt = info && texels ? (info.bytes * 1000) / texels : null;
    if (im.name && /neutral_baseColor|spaceface_neutral/i.test(im.name)) {
      placeholder.push({ key, name: im.name, roles: im.roles, ...info });
    }
    if (info) rows.push({ key, name: im.name, w: info.width, h: info.height, bytes: info.bytes, bpt });
  }
}

// A flat colour image compresses extremely well. Report the lowest information-density textures.
rows.sort((a, b) => a.bpt - b.bpt);
const suspicious = rows.filter((r) => r.bpt !== null && r.bpt < 2.0);

const scanned = RENDER_PACKAGE_PILOTS.length - errors.length;
console.log(`packages scanned: ${scanned} | ktx2 images: ${rows.length}`);
console.log(`neutral-placeholder binds: ${placeholder.length}`);
for (const p of placeholder) console.log(`  ${p.key.padEnd(28)} ${p.name.padEnd(34)} ${p.roles.join(' ')}`);
console.log(`\ntextures with very low information density (bytes/1000 texels < 2.0): ${suspicious.length}`);
for (const r of suspicious.slice(0, 40)) {
  console.log(`  ${r.bpt.toFixed(2).padStart(5)} ${String(r.w + 'x' + r.h).padStart(11)} ${String(r.bytes).padStart(7)}B  ${r.key.padEnd(34)} ${r.name}`);
}
const sizes = new Map();
for (const r of rows) sizes.set(`${r.w}x${r.h}`, (sizes.get(`${r.w}x${r.h}`) || 0) + 1);
console.log('\nimage dimensions in use:');
for (const [k, v] of [...sizes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${String(v).padStart(5)}  ${k}`);

if (jsonArg) {
  fs.writeFileSync(jsonArg.slice(7), JSON.stringify({ scanned, images: rows.length, errors, bindings, placeholder, suspicious, dimensions: [...sizes.entries()] }, null, 2));
}
for (const { key, error } of errors) console.error(`${key}: ${error}`);
if (errors.length) process.exitCode = 1;
