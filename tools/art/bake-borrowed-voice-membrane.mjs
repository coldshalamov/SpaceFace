// Bake the four base Borrowed Voice dry-tissue surfaces and their native render packages.
// Run from the repository root:
//   node tools/art/bake-borrowed-voice-membrane.mjs .devshots/borrowed-voice-membrane-bake
// The baseline is the original Forge geometry export and its compressed release.
// This stages assets and never overwrites the authored or released files.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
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
const scratchPath = relative(resolve('.devshots'), here);
assert(scratchPath && scratchPath !== '..' && !scratchPath.startsWith('..' + sep) && !isAbsolute(scratchPath),
  'The output directory must be below .devshots');
const forgeBaseline = 'af2936534907a77d12d89a4f166b7e22c46fc660';
const baseline = path => execFileSync('git', ['cat-file', 'blob', `${forgeBaseline}:${path}`], {
  maxBuffer: 16 * 1024 * 1024,
});
const source = 'assets/incubator/texture_library/source/fungal_membrane_pale.png';
const edge = 256;
const families = ['a', 'b', 'c', 'ring'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const write = async (path, bytes) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
};
const color = (value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const rgb = [0.89, 0.89, 0.89, 1];
const slotNames = ['albedo', 'normal', 'orm'];

const input = await readFile(source);
assert.equal(hash(input), '3403e152a8ab608288808709a5427ff7f01861112a5fa1d854c3a3e6b20a75b8');
const neutral = await sharp(input).resize(edge, edge).greyscale().raw().toBuffer();
assert.equal(neutral.length, edge * edge);
const softened = await sharp(neutral, { raw: { width: edge, height: edge, channels: 1 } })
  .blur(1.2).greyscale().raw().toBuffer();
const arrays = Object.fromEntries(slotNames.map(name => [name, Buffer.alloc(edge * edge * 3)]));
const sample = (x, y) => softened[((y + edge) % edge) * edge + (x + edge) % edge] / 255;
for (let y = 0; y < edge; y++) {
  for (let x = 0; x < edge; x++) {
    const index = y * edge + x;
    const offset = index * 3;
    arrays.albedo.fill(neutral[index], offset, offset + 3);
    const dx = (sample(x - 1, y) - sample(x + 1, y)) * 0.62;
    const dy = (sample(x, y - 1) - sample(x, y + 1)) * 0.62;
    const length = Math.hypot(dx, dy, 1);
    for (const [axis, value] of [dx, dy, 1].entries()) {
      arrays.normal[offset + axis] = Math.round(127.5 * (1 + value / length));
    }
    arrays.orm[offset] = Math.round(229 + neutral[index] * 0.075);
    arrays.orm[offset + 1] = Math.round(247 - neutral[index] * 0.045);
  }
}
const maps = {};
for (const slot of slotNames) {
  const png = await sharp(arrays[slot], { raw: { width: edge, height: edge, channels: 3 } }).png().toBuffer();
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
  assert.equal(ktx.readUInt32LE(20), edge);
  assert.equal(ktx.readUInt32LE(24), edge);
  assert(ktx.readUInt32LE(40) > 1, 'The orbital view needs mips');
  await write(resolve(here, 'textures', 'borrowed_membrane_' + slot + '.png'), png);
  await write(resolve(here, 'textures', 'borrowed_membrane_' + slot + '.ktx2'), ktx);
  maps[slot] = { png, ktx };
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
function surfaceTextureReferences(material) {
  return { albedo: material.getBaseColorTexture(), normal: material.getNormalTexture(),
    orm: material.getMetallicRoughnessTexture() };
}
async function replaceSurfaces(path, family, encoding) {
  const doc = await io.readBinary(baseline(path));
  const root = doc.getRoot();
  const material = root.listMaterials().find(m => m.getName() === 'Material_Stone');
  const stock = surfaceTextureReferences(material);
  assert.equal(stock.orm, material.getOcclusionTexture());
  const stockBytes = {};
  for (const slot of slotNames) {
    const texture = stock[slot];
    assert.equal(texture.getName(), 'forge_stone_' + slot);
    const users = root.listMaterials().filter(m => [m.getBaseColorTexture(), m.getNormalTexture(),
      m.getMetallicRoughnessTexture(), m.getOcclusionTexture()].includes(texture));
    assert.deepEqual(users, [material]);
    stockBytes[slot] = texture.getImage().byteLength;
    if (encoding === 'ktx') assert(maps[slot].ktx.byteLength < stockBytes[slot]);
    texture.setImage(maps[slot][encoding]).setName('borrowed_membrane_' + slot);
  }
  material.setBaseColorFactor(rgb).setNormalScale(0.65);
  const faces = [];
  for (const node of root.listNodes()) {
    for (const primitive of node.getMesh()?.listPrimitives() || []) {
      if (primitive.getMaterial() !== material) continue;
      const uv = primitive.getAttribute('TEXCOORD_0');
      assert(uv && primitive.getAttribute('TANGENT'), node.getName());
      if (family === 'ring') {
        // Uniform positive scale retains the tangent basis and softens tiling on the wide fans.
        const values = uv.getArray();
        assert(values instanceof Float32Array);
        assert.equal(uv.listParents().filter(parent => parent !== root).length, 1);
        for (let i = 0; i < values.length; i++) values[i] *= 0.24;
      }
      faces.push(node.getName());
    }
  }
  assert.equal(faces.length, family === 'ring' ? 6 : 1);
  const target = resolve(here, 'inputs', family, encoding + '.glb');
  const bytes = Buffer.from(await io.writeBinary(doc));
  await write(target, bytes);
  return { path: target, sha256: hash(bytes), bytes: bytes.length, faces, stockBytes };
}

function readGlb(bytes) {
  const jsonSize = bytes.readUInt32LE(12);
  return { json: JSON.parse(bytes.subarray(20, 20 + jsonSize)), binary: bytes.subarray(28 + jsonSize) };
}
function imageHashes({ json, binary }) {
  return Object.fromEntries(json.images.map(image => {
    const view = json.bufferViews[image.bufferView];
    return [image.name, hash(binary.subarray(view.byteOffset, view.byteOffset + view.byteLength))];
  }));
}
const packageReport = [];
for (const family of families) {
  const key = 'borrowed-voice-' + family;
  const name = 'wholeships/borrowed_voice_' + family + '.glb';
  const author = await replaceSurfaces('assets/ships/parts/' + name, family, 'png');
  const release = await replaceSurfaces('assets/ships/release/parts/' + name, family, 'ktx');
  const outputRoot = resolve(here, 'compiled', family);
  await buildRenderPackagePilots({ onlyKeys: [key], scopedInputs: true, outputRoot,
    stagedSource: release.path, stagedSha256: release.sha256,
    stagedAuthoringSource: author.path, stagedAuthoringSha256: author.sha256 });
  const path = 'assets/ships/release/render-packages/' + key + '/';
  const oldMeta = JSON.parse(baseline(path + 'render-package.json'));
  const newMeta = JSON.parse(await readFile(resolve(outputRoot, path, 'render-package.json')));
  const before = baseline(path + oldMeta.render.uri);
  const after = await readFile(resolve(outputRoot, path, newMeta.render.uri));
  assert.equal(oldMeta.assetId, newMeta.assetId);
  assert.equal(oldMeta.render.sha256, hash(before));
  assert.equal(newMeta.render.sha256, hash(after));
  assert(after.length < before.length);
  assert.deepEqual(newMeta.anchors, oldMeta.anchors);
  assert.deepEqual(newMeta.collisions, oldMeta.collisions);
  assert.deepEqual(newMeta.runtime.motionBank, oldMeta.runtime.motionBank);
  const shape = meta => meta.geometry.map(({ nodeId, meshName, bounds, indexCount, vertexCount, materialPipelineKey }) =>
    ({ nodeId, meshName, bounds, indexCount, vertexCount, materialPipelineKey }));
  assert.deepEqual(shape(newMeta), shape(oldMeta));
  const oldImages = imageHashes(readGlb(before));
  const newImages = imageHashes(readGlb(after));
  assert.equal(Object.keys(newImages).length, Object.keys(oldImages).length);
  for (const slot of slotNames) assert.equal(newImages['borrowed_membrane_' + slot], hash(maps[slot].ktx));
  for (const [texture, digest] of Object.entries(oldImages)) {
    if (!texture.startsWith('forge_stone_')) assert.equal(newImages[texture], digest);
  }
  packageReport.push({
    key, author, release, before: oldMeta.render, after: newMeta.render, contentHash: newMeta.contentHash,
    rasterPrimitives: newMeta.geometry.filter(row => row.materialPipelineKey !== 'non-render').length,
    imageCount: Object.keys(newImages).length,
  });
}
const meanNeutralLinear = neutral.reduce((sum, channel) => sum + color(channel / 255), 0) / neutral.length;
const report = { source, sourceSha256: hash(input), edge, linearAlbedo: meanNeutralLinear * rgb[0],
  newTextureBytes: Object.fromEntries(slotNames.map(slot => [slot, maps[slot].ktx.length])), packages: packageReport };
await write(resolve(here, 'candidate-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ textures: report.newTextureBytes,
  packages: packageReport.map(row => [row.key, row.before.bytes, row.after.bytes]) }));
