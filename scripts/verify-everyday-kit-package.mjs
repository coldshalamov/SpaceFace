// Verify (without a GPU) that a built render package actually carries the everyday-kit wear pass:
// every structural material has the shared wear texture and every primitive has a usable UV set.
// Run: node scripts/verify-everyday-kit-package.mjs utility-module crusher-module
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const KEY_TO_RELEASE = {
  'utility-module': 'place_utility_module',
  'crusher-module': 'place_crusher_module',
};

const keys = process.argv.slice(2).filter((a) => !a.startsWith('-'));
if (!keys.length) throw new Error('pass at least one package key');

for (const key of keys) {
  const release = KEY_TO_RELEASE[key] || `place_${key.replace(/-/g, '_')}`;
  const candidates = [
    `assets/ships/release/render-packages/${key}/render.glb`,
    `assets/ships/release/parts/places/${release}.glb`,
  ];
  console.log(`\n=== ${key} ===`);
  for (const p of candidates) {
    if (!fs.existsSync(p)) { console.log(`  ${p} MISSING`); continue; }
    const doc = await io.read(p);
    const root = doc.getRoot();
    const textures = root.listTextures();
    let prims = 0, withUv = 0, withTex = 0;
    const materialNames = new Set();
    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        prims++;
        if (prim.getAttribute('TEXCOORD_0')) withUv++;
        const mat = prim.getMaterial();
        if (!mat) continue;
        materialNames.add(mat.getName() || '(unnamed)');
        if (mat.getBaseColorTexture()) withTex++;
      }
    }
    // UV range tells us the projection is world-locked (outside 0..1 is expected and correct).
    let uMin = Infinity, uMax = -Infinity;
    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const uv = prim.getAttribute('TEXCOORD_0');
        if (!uv) continue;
        const el = [0, 0];
        for (let i = 0; i < uv.getCount(); i++) {
          uv.getElement(i, el);
          if (el[0] < uMin) uMin = el[0];
          if (el[0] > uMax) uMax = el[0];
        }
      }
    }
    const bytes = fs.statSync(p).size;
    console.log(`  ${p}`);
    console.log(`    ${(bytes / 1024).toFixed(1)} KB | textures=${textures.length} | materials=${materialNames.size}`
      + ` | primitives=${prims} | withUV=${withUv} | withBaseColorMap=${withTex}`);
    console.log(`    u range ${uMin.toFixed(2)}..${uMax.toFixed(2)} (outside 0..1 = world-locked tiling, expected)`);
    const untextured = [];
    for (const t of textures) console.log(`    texture "${t.getName()}" ${t.getMimeType()} ${t.getImage()?.byteLength || 0} B`);
  }
}
