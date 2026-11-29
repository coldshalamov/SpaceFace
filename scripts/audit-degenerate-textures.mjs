// Find textures that are bound but carry almost no information: a map that decodes to a near-flat
// colour is the failure mode a "material has a baseColorTexture" check cannot see. It also flags
// the known neutral-placeholder image by name.
//
//   node scripts/audit-degenerate-textures.mjs
//   node scripts/audit-degenerate-textures.mjs --json=out.json
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PKG = 'assets/ships/release/render-packages';
const jsonArg = process.argv.find((a) => a.startsWith('--json='));

// KTX2 header: 12-byte identifier, then vkFormat(u32) typeSize(u32) pixelWidth pixelHeight
// pixelDepth layerCount faceCount levelCount supercompressionScheme.
function readKtx2(buf) {
  const id = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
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

function glbImages(p) {
  const b = fs.readFileSync(p);
  const jl = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
  // BIN chunk follows the 12-byte header + JSON chunk header(8) + JSON padded to 4 bytes.
  const jsonPadded = jl % 4 === 0 ? jl : Math.ceil(jl / 4) * 4;
  const binOff = 20 + jsonPadded + 8;
  const out = [];
  for (let imageIndex = 0; imageIndex < (json.images || []).length; imageIndex++) {
    const im = json.images[imageIndex];
    if (im.bufferView === undefined) continue;
    const bv = json.bufferViews[im.bufferView];
    out.push({
      index: imageIndex,
      mime: im.mimeType,
      name: im.name || '',
      // Which materials bind this image in which slot, so a "barely used" map can be judged by
      // the role it actually plays rather than by its own statistics.
      roles: boundRoles(json, imageIndex),
      data: b.subarray(binOff + (bv.byteOffset || 0), binOff + (bv.byteOffset || 0) + bv.byteLength),
    });
  }
  return { json, images: out };
}

function boundRoles(json, imageIndex) {
  const roles = [];
  const texIdx = new Set();
  // Basis-compressed textures put their image index under KHR_texture_basisu.source; a plain
  // PNG/JPEG texture keeps it on texture.source. Both forms appear in this fleet.
  (json.textures || []).forEach((t, i) => {
    const src = t.source ?? t.extensions?.KHR_texture_basisu?.source;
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
const pkgs = fs.readdirSync(PKG, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== '_shared')
  .map((d) => d.name);

const rows = [];
const placeholder = [];
let missing = 0;
for (const key of pkgs) {
  const p = path.join(PKG, key, 'render.glb');
  if (!fs.existsSync(p)) { missing++; continue; }
  let doc;
  try { doc = glbImages(p); } catch { missing++; continue; }
  for (const im of doc.images) {
    const info = im.mime === 'image/ktx2' ? readKtx2(im.data) : null;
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

console.log(`packages scanned: ${pkgs.length - missing} | ktx2 images: ${rows.length}`);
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
  fs.writeFileSync(jsonArg.slice(7), JSON.stringify({ scanned: pkgs.length - missing, images: rows.length, placeholder, suspicious, dimensions: [...sizes.entries()] }, null, 2));
}
