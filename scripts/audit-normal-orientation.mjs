// Check every shipped normal map's green channel orientation (rule 10).
//
// glTF declares normal maps as +Y (OpenGL). A sheet baked for DirectX (-Y) makes every panel light
// backwards: ridges read as grooves. The convention is not visible in the glTF JSON - it is in the
// pixels - so this decodes the actual red/green values and reports which way the sheet is built.
//
// For a tangent-space normal map, +Y up means the green channel is above mid-grey where the surface
// tilts "up" in texture space. A reliable convention test that needs no ground truth: compare the
// mean green to the mean red. A symmetric sheet lands near equal; a flipped sheet inverts the sign of
// the relationship between them across the surface, which shows up as a strong negative correlation
// between (r - 0.5) and (g - 0.5) - impossible for a correctly-wound +Y map, which correlates
// positively.
//
//   node scripts/audit-normal-orientation.mjs [--json=out.json]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const PACKAGES = 'assets/ships/release/render-packages';
const jsonArg = process.argv.find((a) => a.startsWith('--json='));

function readGlb(p) {
  const bytes = fs.readFileSync(p);
  const jsonLength = bytes.readUInt32LE(12);
  const padded = jsonLength % 4 === 0 ? jsonLength : Math.ceil(jsonLength / 4) * 4;
  return {
    json: JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8')),
    binOffset: 20 + padded + 8,
    bytes,
  };
}

const dirs = fs.readdirSync(PACKAGES, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== '_shared')
  .map((d) => d.name)
  .filter((name) => fs.existsSync(path.join(PACKAGES, name, 'render.glb')))
  .sort();

const rows = [];
const byImage = new Map();
for (const key of dirs) {
  let glb;
  try { glb = readGlb(path.join(PACKAGES, key, 'render.glb')); } catch { continue; }
  const { json } = glb;
  const textureToImage = new Map();
  (json.textures || []).forEach((texture, index) => textureToImage.set(index, texture.extensions?.KHR_texture_basisu?.source ?? texture.source));
  const normalImages = new Map();
  for (const material of json.materials || []) {
    if (!material.normalTexture) continue;
    const image = textureToImage.get(material.normalTexture.index);
    if (image === undefined) continue;
    const list = normalImages.get(image) || [];
    list.push(material.name || '(unnamed)');
    normalImages.set(image, list);
  }
  for (const [imageIndex, materials] of normalImages) {
    const image = json.images?.[imageIndex];
    if (!image || image.bufferView === undefined) continue;
    const view = json.bufferViews[image.bufferView];
    const start = glb.binOffset + (view.byteOffset || 0);
    const payload = glb.bytes.subarray(start, start + view.byteLength);
    const name = image.name || `image[${imageIndex}]`;
    // A KTX2 payload cannot be decoded without a GPU/basis transcoder; record its dimensions and
    // move on rather than guessing at orientation from bytes.
    if (payload[0] === 0xab && payload[1] === 0x4b) {
      rows.push({ key, name, materials, format: 'ktx2', width: payload.readUInt32LE(20), height: payload.readUInt32LE(24), verdict: 'undecoded' });
      continue;
    }
    try {
      const { data, info } = await sharp(payload).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let sumR = 0, sumG = 0, n = 0, cov = 0, varR = 0, varG = 0;
      const pairs = [];
      for (let i = 0; i + 2 < data.length; i += 3) {
        const r = data[i] / 255 - 0.5;
        const g = data[i + 1] / 255 - 0.5;
        sumR += r; sumG += g; n++;
        pairs.push([r, g]);
      }
      const meanR = sumR / n, meanG = sumG / n;
      for (const [r, g] of pairs) { varR += (r - meanR) ** 2; varG += (g - meanG) ** 2; }
      varR /= n; varG /= n;
      for (const [r, g] of pairs) cov += (r - meanR) * (g - meanG);
      cov /= n;
      const corr = varR > 0 && varG > 0 ? cov / Math.sqrt(varR * varG) : 0;
      rows.push({
        key, name, materials, format: info.width === 1 ? 'solid' : 'png',
        width: info.width, height: info.height,
        meanGreen: Number((meanG + 0.5).toFixed(3)),
        corr: Number(corr.toFixed(3)),
        verdict: varR < 1e-6 || varG < 1e-6 ? 'flat' : 'decoded',
      });
      const bucket = byImage.get(name) || { count: 0, corr: [], keys: new Set() };
      bucket.count++;
      bucket.corr.push(corr);
      bucket.keys.add(key);
      byImage.set(name, bucket);
    } catch (error) {
      rows.push({ key, name, materials, format: 'undecodable', error: String(error.message).slice(0, 80), verdict: 'undecoded' });
    }
  }
}

const decoded = rows.filter((r) => r.verdict === 'decoded');
const flat = rows.filter((r) => r.verdict === 'flat');
const undecoded = rows.filter((r) => r.verdict === 'undecoded');
console.log(`normal-map bindings: ${rows.length} | decoded: ${decoded.length} | flat: ${flat.length} | undecoded: ${undecoded.length}`);

// A flat sheet cannot carry an orientation; it is a constant in a relief slot and belongs to rule 3.
if (flat.length) {
  const flatImages = [...new Set(flat.map((r) => `${r.name} (${r.width}x${r.height === undefined ? r.height : r.height})`))];
  console.log(`\nflat normal sheets (a constant, not relief): ${flatImages.length} distinct`);
  for (const name of flatImages.slice(0, 20)) console.log(`  ${name}`);
}

// Correct +Y maps correlate positively between (r-0.5) and (g-0.5) on most surfaces.
const negative = decoded.filter((r) => r.corr < -0.15);
console.log(`\nstrongly negative R/G correlation (possible -Y / DirectX bake): ${negative.length}`);
for (const row of negative.slice(0, 20)) {
  console.log(`  ${row.key.padEnd(34)} ${row.name.padEnd(46)} corr ${row.corr} g ${row.meanGreen}`);
}

const suspiciousLowG = decoded.filter((r) => r.meanGreen < 0.42);
console.log(`\nmean green well below mid (a flipped sheet or a heavy down-tilt): ${suspiciousLowG.length}`);
for (const row of suspiciousLowG.slice(0, 20)) {
  console.log(`  ${row.key.padEnd(34)} ${row.name.padEnd(46)} g ${row.meanGreen} corr ${row.corr}`);
}

if (jsonArg) {
  fs.writeFileSync(jsonArg.slice(7), JSON.stringify({ checkedAt: new Date().toISOString(), rows }, null, 2));
  console.log(`\nwrote ${jsonArg.slice(7)}`);
}
