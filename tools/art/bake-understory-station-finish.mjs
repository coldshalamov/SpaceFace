// Stage the Understory's matte foliage and lichen finish from the original Forge station kit.
// Run from the repository root:
//   node tools/art/bake-understory-station-finish.mjs .devshots/understory-finish-bake
// The authored and release geometry inputs are read from the recorded Forge baseline.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { encodeToKTX2 } from 'ktx2-encoder';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import { buildRenderPackagePilots } from '../../scripts/build-render-package-pilots.mjs';
import { PACK_TEXTURE_PROFILES } from '../../scripts/build-pack-release-assets.mjs';

assert.equal(process.argv.length, 3, 'Specify one output directory below .devshots');
const here = resolve(process.argv[2]);
const scratch = relative(resolve('.devshots'), here);
assert(scratch && scratch !== '..' && !scratch.startsWith('..' + sep) && !isAbsolute(scratch),
  'The output directory must be below .devshots');
await mkdir(here, { recursive: true });
const forgeBaseline = 'dec5a9969f5728729e7984b541f7f6d09448aa0f';
const baseline = path => execFileSync('git', ['cat-file', 'blob', `${forgeBaseline}:${path}`], {
  maxBuffer: 16 * 1024 * 1024,
});
const key = 'var-station-kit-understory-v01';
const stockFile = 'places/var_station_kit_understory_v01.glb';
const source = 'assets/incubator/texture_library/source/fungal_mycelium_ivory.png';
const native = `assets/ships/release/render-packages/${key}/`;
const sha = input => createHash('sha256').update(input).digest('hex');
const size = 256;
const slots = ['albedo', 'normal', 'orm'];
const input = await readFile(source);
assert.equal(sha(input), '1d5d443957c00555eb7512ab89b66345a8da5905f79fdebaf85c72e57ad10092');
const neutral = await sharp(input).resize(size, size).greyscale().raw().toBuffer();
assert.equal(neutral.length, size ** 2);
const soft = await sharp(neutral, { raw: { width: size, height: size, channels: 1 } })
  .blur(1.1).greyscale().raw().toBuffer();
const sample = (x, y) => soft[((y + size) % size) * size + (x + size) % size] / 255;
const mapsRgb = Object.fromEntries(slots.map(slot => [slot, Buffer.alloc(size ** 2 * 3)]));
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const index = y * size + x;
    const offset = index * 3;
    const tone = Math.round(Math.max(0, Math.min(255, 160 + (neutral[index] - 180) * 1.25)));
    mapsRgb.albedo.fill(tone, offset, offset + 3);
    const dx = 0.48 * (sample(x - 1, y) - sample(x + 1, y));
    const dy = 0.48 * (sample(x, y - 1) - sample(x, y + 1));
    const length = Math.hypot(dx, dy, 1);
    for (const [axis, value] of [dx, dy, 1].entries()) {
      mapsRgb.normal[offset + axis] = Math.round(127.5 * (1 + value / length));
    }
    mapsRgb.orm[offset] = Math.round(226 + neutral[index] * 0.102);
    mapsRgb.orm[offset + 1] = Math.round(232 + neutral[index] * 0.053);
  }
}
const maps = {};
for (const slot of slots) {
  const png = await sharp(mapsRgb[slot], { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
  const options = PACK_TEXTURE_PROFILES[slot === 'albedo' ? 'color' : slot].options;
  const ktx = Buffer.from(await encodeToKTX2(png, {
    ...options,
    generateMipmap: true,
    isInputSRGB: slot === 'albedo',
    isSetKTX2SRGBTransferFunc: slot === 'albedo',
    isNormalMap: slot === 'normal',
    isPerceptual: slot === 'albedo',
    imageDecoder: bytes => {
      const decoded = PNG.sync.read(Buffer.from(bytes));
      return { width: decoded.width, height: decoded.height, data: new Uint8Array(decoded.data) };
    },
  }));
  assert.equal(ktx.readUInt32LE(20), size);
  assert.equal(ktx.readUInt32LE(24), size);
  assert(ktx.readUInt32LE(40) > 1);
  maps[slot] = { png, ktx };
}

const colorLinear = channel => {
  const f = channel / 255;
  return f < 0.04045 ? f / 12.92 : ((f + 0.055) / 1.055) ** 2.4;
};
const finish = {
  Material_Hull: { color: [108, 130, 63], roughness: 0.94, metalness: 0 },
  Material_Armor: { color: [65, 91, 41], roughness: 0.82, metalness: 0.035 },
  Material_Hull_soil: { color: [69, 64, 45], roughness: 0.97, metalness: 0 },
  Material_Stone: { color: [98, 122, 63], roughness: 0.93, metalness: 0 },
};
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

function references(m) {
  return { albedo: m.getBaseColorTexture(), normal: m.getNormalTexture(), orm: m.getMetallicRoughnessTexture() };
}
async function stageFile(origin, output, encoding) {
  const doc = await io.readBinary(baseline(origin));
  const root = doc.getRoot();
  const materials = root.listMaterials();
  const soil = materials.find(m => m.getName() === 'Material_Stone');
  const tin = references(soil);
  assert.equal(tin.orm, soil.getOcclusionTexture());
  const stockTextures = {};
  for (const slot of slots) {
    const texture = tin[slot];
    assert.equal(texture.getName(), 'forge_stone_' + slot);
    assert.deepEqual(materials.filter(m => [...Object.values(references(m)), m.getOcclusionTexture()].includes(texture)), [soil]);
    stockTextures[slot] = texture.getImage().byteLength;
    texture.setImage(maps[slot][encoding]).setName('understory_lichen_' + slot);
  }
  if (encoding === 'ktx') {
    assert(slots.reduce((total, slot) => total + maps[slot].ktx.byteLength, 0)
      < slots.reduce((total, slot) => total + stockTextures[slot], 0));
  }
  const changedMaterials = {};
  for (const [name, change] of Object.entries(finish)) {
    const material = materials.find(m => m.getName() === name);
    assert(material, name);
    const expectedMaps = references(material);
    const prev = { base: material.getBaseColorFactor(), roughness: material.getRoughnessFactor(),
      metalness: material.getMetallicFactor() };
    material.setBaseColorFactor([...change.color.map(colorLinear), 1])
      .setRoughnessFactor(change.roughness).setMetallicFactor(change.metalness);
    if (name === 'Material_Stone') material.setNormalScale(0.6);
    assert.deepEqual(references(material), expectedMaps);
    assert.equal(material.getAlphaMode(), 'OPAQUE');
    changedMaterials[name] = { prev, next: change, samples: Object.values(expectedMaps).filter(Boolean).length };
  }
  const bytes = Buffer.from(await io.writeBinary(doc));
  const path = resolve(here, output);
  await writeFile(path, bytes);
  return { path, bytes: bytes.length, sha256: sha(bytes), stockTextures, changedMaterials };
}

const authoring = await stageFile('assets/ships/parts/' + stockFile, 'author.glb', 'png');
const release = await stageFile('assets/ships/release/parts/' + stockFile, 'release.glb', 'ktx');
const outputRoot = resolve(here, 'compiled');
await mkdir(outputRoot, { recursive: true });
await buildRenderPackagePilots({ onlyKeys: [key], scopedInputs: true, outputRoot,
  stagedSource: release.path, stagedSha256: release.sha256,
  stagedAuthoringSource: authoring.path, stagedAuthoringSha256: authoring.sha256 });

const old = JSON.parse(baseline(native + 'render-package.json'));
const next = JSON.parse(await readFile(resolve(outputRoot, native, 'render-package.json'), 'utf8'));
const before = baseline(native + 'render.glb');
const after = await readFile(resolve(outputRoot, native, 'render.glb'));
const geometry = m => m.geometry.map(({ nodeId, meshName, bounds, indexCount, vertexCount, materialPipelineKey }) =>
  ({ nodeId, meshName, bounds, indexCount, vertexCount, materialPipelineKey }));
assert.equal(sha(before), old.render.sha256);
assert.equal(sha(after), next.render.sha256);
assert.equal(new Set(next.geometry.map(row => row.materialPipelineKey)).size, new Set(old.geometry.map(row => row.materialPipelineKey)).size);
assert.deepEqual(geometry(next), geometry(old));
assert.deepEqual(next.anchors, old.anchors);
assert.deepEqual(next.collisions, old.collisions);
assert(after.length < before.length);
function embeddedImages(glb) {
  const jsonSize = glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, 20 + jsonSize));
  return Object.fromEntries(doc.images.map(image => {
    const view = doc.bufferViews[image.bufferView];
    const offset = 28 + jsonSize + (view.byteOffset ?? 0);
    return [image.name, sha(glb.subarray(offset, offset + view.byteLength))];
  }));
}
const oldImages = embeddedImages(before);
const newImages = embeddedImages(after);
assert.equal(Object.keys(newImages).length, Object.keys(oldImages).length);
for (const [name, digest] of Object.entries(oldImages)) {
  if (!name.startsWith('forge_stone_')) assert.equal(newImages[name], digest);
}
for (const slot of slots) assert.equal(newImages['understory_lichen_' + slot], sha(maps[slot].ktx));
const report = { key, source, sourceSha256: sha(input), authoring, release,
  stock: old.render, candidate: next.render, candidateContentHash: next.contentHash,
  imageCount: Object.keys(newImages).length, textureBytes: Object.fromEntries(slots.map(slot => [slot, maps[slot].ktx.length])),
  rasterPrimitives: next.geometry.filter(row => row.materialPipelineKey !== 'non-render').length };
await writeFile(resolve(here, 'candidate-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ key, stock: report.stock, candidate: report.candidate, rasterPrimitives: report.rasterPrimitives }));
