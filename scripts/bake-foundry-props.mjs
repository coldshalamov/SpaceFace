// node scripts/bake-foundry-props.mjs
// Use the same LOD, pivots, materials and sector partition as the live fallback.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshStandardMaterial } from 'three';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { prepareRenderPackageBlueprint, assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import {
  foundryPropJobs, foundryStaticKey, foundryProductKey, packFoundryStatics,
} from '../src/render/arenaSets/foundrySet.js';
import { foundryPropsDigest } from '../src/render/arenaSets/foundryPropBake.js';

const fileBytes = path => readFileSync(new URL('../' + path, import.meta.url));

async function load(file) {
  const pilot = lookupAsset('assets/ships/release/parts/places/' + file + '.glb');
  const meta = JSON.parse(fileBytes(pilot.metadataUrl));
  const bytes = fileBytes(pilot.releaseGlb);
  if (createHash('sha256').update(bytes).digest('hex') !== meta.render.sha256) throw Error('Stale ' + file);
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // The projected steel shader needs the linear paint and lamp colours, never the source maps.
  parser.register(({ json }) => ({
    name: 'steel',
    loadMaterial(index) {
      const surface = json.materials[index];
      const material = new MeshStandardMaterial();
      const tint = surface.pbrMetallicRoughness?.baseColorFactor;
      if (tint) { material.color.fromArray(tint); material.opacity = tint[3]; }
      if (surface.emissiveFactor) {
        material.emissive.fromArray(surface.emissiveFactor);
        material.emissiveIntensity = surface.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
      }
      material.name = surface.name || '';
      return Promise.resolve(material);
    },
  }));
  const loader = createRenderPackageLoader({
    loadGlb: () => parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''),
    prepareDecoded: (decoded, data, _, plan) => prepareRenderPackageBlueprint(pilot, decoded, data, { plan }),
  });
  const pkg = await loader.load(meta, { expectedContentHash: pilot.hash });
  return assembleRenderPackageRecord(pkg, pilot.sourceUrl, pilot.assetId, pilot);
}

export async function cookFoundryProps() {
  const files = new Map(), rows = [], jobs = foundryPropJobs();
  for (const [file, placements, name, preferredLod] of jobs) {
    if (name === 'Foundry cargo') continue;
    if (!files.has(file)) files.set(file, await load(file));
    rows.push({ record: files.get(file), placements, name, preferredLod });
  }
  const key = foundryProductKey(foundryStaticKey(files.keys()), jobs);
  return { key, geometry: await packFoundryStatics(rows, () => true) };
}

// Separate axis deltas into byte planes so gzip can reuse repeated rack shapes.
function pack(array, width) {
  const words = new Uint32Array(array.buffer, array.byteOffset, array.length);
  const bytes = Buffer.alloc(array.byteLength);
  const n = words.length;
  let j = 0;
  for (let axis = 0; axis < width; axis++) {
    let last = 0;
    for (let i = axis; i < n; i += width, j++) {
      const delta = words[i] - last;
      last = words[i];
      bytes[j] = delta;
      bytes[j + n] = delta >>> 8;
      bytes[j + 2 * n] = delta >>> 16;
      bytes[j + 3 * n] = delta >>> 24;
    }
  }
  return bytes;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { key, geometry } = await cookFoundryProps();
  const { attributes, index, boundingBox, boundingSphere, userData } = geometry;
  const box = b => [...b.min.toArray(), ...b.max.toArray()];
  const meta = new Float64Array([
    ...box(boundingBox), ...boundingSphere.center.toArray(), boundingSphere.radius,
    ...userData.foundrySectors.flatMap(({ bounds, count }) => [...box(bounds), count]),
  ]);
  const packed = gzipSync(Buffer.concat([
    Buffer.from(Uint32Array.of(attributes.position.count, index.count).buffer), Buffer.from(meta.buffer),
    pack(attributes.position.array, 3), Buffer.from(attributes.normal.array.buffer),
    Buffer.from(attributes.color.array.buffer), pack(Uint32Array.from(index.array), 1),
  ]), { level: 9 });
  const bytes = Buffer.concat([await foundryPropsDigest(key, packed), packed]);
  writeFileSync(new URL('../assets/background/foundry-props.bin', import.meta.url), bytes);
  console.log('Packed', attributes.position.count, 'vertices and', index.count / 3, 'triangles in', bytes.length, 'bytes');
}
