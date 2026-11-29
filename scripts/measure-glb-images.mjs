// Measure every embedded image in a GLB and report the ones that are constants.
//
// Rule 3 of the material pass is that a placeholder map is a constant, and a constant in a map slot
// costs a sampler, VRAM and a decode for no information. This decodes the actual pixels (not the
// compressed byte count) so a flat 1k sheet is caught the same way a 4x4 one is.
//
//   node scripts/measure-glb-images.mjs <file.glb> [...]
//   node scripts/measure-glb-images.mjs --fleet [--json=out.json]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const fleet = args.includes('--fleet');
const jsonArg = args.find((a) => a.startsWith('--json='));
const explicit = args.filter((a) => !a.startsWith('-'));

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.glb')) out.push(full);
  }
  return out;
}

function readGlb(p) {
  const bytes = fs.readFileSync(p);
  if (bytes.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${p}: not a GLB`);
  const jsonLength = bytes.readUInt32LE(12);
  const jsonPadded = jsonLength % 4 === 0 ? jsonLength : Math.ceil(jsonLength / 4) * 4;
  return {
    json: JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8')),
    binOffset: 20 + jsonPadded + 8,
    bytes,
  };
}

function imageBuffer(glb, index) {
  const image = glb.json.images?.[index];
  if (!image || image.bufferView === undefined) return null;
  const view = glb.json.bufferViews[image.bufferView];
  const start = glb.binOffset + (view.byteOffset || 0);
  return glb.bytes.subarray(start, start + view.byteLength);
}

// A KTX2 payload is the shipped form; a PNG/JPEG is the authoring form. Both are measured on the
// top mip, which is what the camera samples at close range.
function readKtx2(buf) {
  const id = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 12; i++) if (buf[i] !== id[i]) return null;
  return { width: buf.readUInt32LE(20), height: buf.readUInt32LE(24), levels: buf.readUInt32LE(40) };
}

async function measure(file) {
  const glb = readGlb(file);
  const json = glb.json;
  const textureToImage = new Map();
  (json.textures || []).forEach((texture, index) => {
    textureToImage.set(index, texture.source ?? texture.extensions?.KHR_texture_basisu?.source ?? null);
  });
  const roles = new Map();
  const bindRole = (index, role, material) => {
    const image = textureToImage.get(index);
    if (image === null || image === undefined) return;
    const list = roles.get(image) || [];
    list.push({ role, material });
    roles.set(image, list);
  };
  for (const material of json.materials || []) {
    const pbr = material.pbrMetallicRoughness || {};
    if (pbr.baseColorTexture) bindRole(pbr.baseColorTexture.index, 'baseColor', material.name);
    if (material.normalTexture) bindRole(material.normalTexture.index, 'normal', material.name);
    if (pbr.metallicRoughnessTexture) bindRole(pbr.metallicRoughnessTexture.index, 'orm', material.name);
    if (material.occlusionTexture) bindRole(material.occlusionTexture.index, 'occlusion', material.name);
    if (material.emissiveTexture) bindRole(material.emissiveTexture.index, 'emissive', material.name);
  }
  const rows = [];
  for (let index = 0; index < (json.images || []).length; index++) {
    const buffer = imageBuffer(glb, index);
    if (!buffer) continue;
    const name = json.images[index].name || `image[${index}]`;
    const ktx = readKtx2(buffer);
    let width = ktx?.width || 0, height = ktx?.height || 0;
    let stdDev = null, mean = null, note = null;
    if (!ktx) {
      try {
        const { data, info } = await sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        width = info.width; height = info.height;
        let sum = 0, sumSq = 0, n = 0;
        for (let i = 0; i < data.length; i++) { sum += data[i]; sumSq += data[i] * data[i]; n++; }
        mean = sum / n;
        stdDev = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
      } catch (error) {
        note = `undecodable: ${error.message}`;
      }
    } else {
      note = 'ktx2 payload measured by size only';
    }
    rows.push({
      name, width, height, bytes: buffer.length,
      bytesPerKTexel: width * height ? (buffer.length * 1000) / (width * height) : null,
      mean: mean === null ? null : Number(mean.toFixed(2)),
      stdDev: stdDev === null ? null : Number(stdDev.toFixed(3)),
      note,
      bound: roles.get(index) || [],
    });
  }
  return { file: path.relative(ROOT, file).replace(/\\/g, '/'), images: rows };
}

const files = fleet ? walk('assets/ships/release/parts') : explicit.map((p) => path.resolve(p));

// A constant is what rule 3 forbids: no spatial variation at all, so the map could be a factor.
const CONSTANT_STDDEV = 1.5;
const results = [];
for (const file of files) {
  try { results.push(await measure(file)); }
  catch (error) { results.push({ file, error: String(error.message || error) }); }
}

const constants = [];
for (const result of results) {
  for (const image of result.images || []) {
    const constant = (image.stdDev !== null && image.stdDev < CONSTANT_STDDEV)
      || (image.bytesPerKTexel !== null && image.bytesPerKTexel < 1.0);
    if (!constant) continue;
    if (!image.bound.length) continue;
    constants.push({ file: result.file, ...image });
  }
}

console.log(`files: ${results.length} | images: ${results.reduce((n, r) => n + (r.images?.length || 0), 0)}`);
console.log(`constant images bound to a slot: ${constants.length}`);
const bySlot = {};
for (const row of constants) for (const bind of row.bound) {
  bySlot[bind.role] = (bySlot[bind.role] || 0) + 1;
}
console.log('by slot:', JSON.stringify(bySlot));
for (const row of constants) {
  const slotText = row.bound.map((b) => `${b.role}:${b.material}`).join(' ');
  console.log(`  ${row.file} | ${row.name} | ${row.width}x${row.height} ${row.bytes}B sd=${row.stdDev} | ${slotText}`);
}

if (jsonArg) {
  fs.writeFileSync(jsonArg.slice(7), JSON.stringify({ scannedAt: new Date().toISOString(), results, constants }, null, 2));
  console.log(`wrote ${jsonArg.slice(7)}`);
}
