import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { computeRenderPackageContentHash, computeRenderPackageRuntimeHash } from '../../src/contracts/renderPackage.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../../src/render/assetLoader.js';
import { loadMotionBank } from '../../src/render/authoredMotion.js';
import { registerEmbeddedKtx2Textures } from '../../src/render/embeddedKtx2Textures.js';
import { createRenderPackageLoader } from '../../src/render/renderPackageLoader.js';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => JSON.parse(fs.readFileSync(path));

function assertForgeMaps(scene) {
  const materials = new Map();
  scene.traverse(node => {
    if (node.isMesh) materials.set(node.material.name, node.material);
  });
  for (const [name, family] of [['Material_Hull', 'forge_panel'], ['Material_Mechanical', 'forge_machinery']]) {
    const material = materials.get(name);
    assert.ok(material, name);
    for (const [slot, kind] of [['map', 'albedo'], ['normalMap', 'normal'], ['roughnessMap', 'orm'], ['metalnessMap', 'orm']]) {
      assert.equal(material[slot]?.name, `${family}_${kind}`, `${name}.${slot}`);
    }
  }
}

export async function loadPackagedForgePlace(key, id) {
  const pilot = read('assets/ships/render-packages/pilots.json').pilots.find(p => p.key === key);
  const release = read('assets/ships/release/release_manifest.json').assets.find(row => row.id === id);
  assert.ok(pilot && release);
  assert.equal(release.sourceSha256, hash(fs.readFileSync(`assets/ships/parts/places/${id}.glb`)));
  assert.equal(pilot.releaseSha256, hash(fs.readFileSync(release.release)));
  const metadata = read(pilot.metadataUrl);
  assert.equal(metadata.contentHash, await computeRenderPackageContentHash(metadata, { digest: hash }));
  assert.equal(metadata.runtimeHash, await computeRenderPackageRuntimeHash(metadata, { digest: hash }));
  assert.equal(metadata.render.sha256, hash(fs.readFileSync(`${pilot.outputDir}/render.glb`)));

  // Let the package decoder build the hierarchy and assign unique primitive names.
  // Only pixel transcoding is stubbed. The GLB, KTX2 files and motion bank are verified.
  const loader = createRenderPackageLoader({
    fetchImpl: async url => new Response(fs.readFileSync(new URL(url))),
    configureGltfLoader(gltf) {
      gltf.setKTX2Loader({ parse(_bytes, onLoad) { onLoad(new THREE.CompressedTexture([], 4, 4)); } });
      gltf.register(registerEmbeddedKtx2Textures);
    },
    async prepareDecoded(decoded, document, url, plan) {
      assertForgeMaps(decoded.scene);
      const prepared = prepareRenderPackageBlueprint(pilot, decoded, document, { plan });
      const motionBank = await loadMotionBank(document.runtime.motionBank, async uri => new Response(fs.readFileSync(uri)));
      return { ...prepared, motionBank };
    },
  });
  try {
    const loaded = await loader.load(metadata, {
      baseUrl: pathToFileURL(pilot.metadataUrl).href,
      expectedContentHash: metadata.contentHash,
      expectedRuntimeHash: metadata.runtimeHash,
    });
    return { loader, loaded, record: assembleRenderPackageRecord(loaded, pilot.sourceUrl, pilot.assetId) };
  } catch (error) {
    loader.dispose();
    throw error;
  }
}
