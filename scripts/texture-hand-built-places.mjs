// Give hand-authored place bodies the same surface language the Forge fleet has.
//
// A handful of landmarks and dressing pieces were built without UVs, so their materials could never
// carry a texture and they read as flat flat-shaded shapes beside detailed neighbours. This adds
// world-locked triplanar UVs and a suitable tile to any untextured non-emissive material on a body,
// chosen by what the material name says it is.
//
//   node scripts/texture-hand-built-places.mjs --dry-run
//   node scripts/texture-hand-built-places.mjs --ids place_hyperion_caved_shaft
import fs from 'node:fs';
import path from 'node:path';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry-run');
const idsArg = process.argv.find((a) => a.startsWith('--ids='));
const ONLY = idsArg ? idsArg.slice(6).split(',').map((s) => s.trim()) : null;
const UV_METERS = 4.0;

// Tile per material character. These are the same sources the Forge fleet and kit use, so the
// surface language stays consistent rather than introducing a new look.
const TILES = {
  stone: { name: 'forge_stone', dir: 'tools/blender/forge/textures' },
  metal: { name: 'forge_panel', dir: 'tools/blender/forge/textures' },
  machinery: { name: 'forge_machinery', dir: 'tools/blender/forge/textures' },
  wear: { name: 'kit_wear', dir: 'assets/incubator/everyday_space_kit/textures', albedoOnly: 'parts_rack_wear.png' },
};

function tileFor(materialName) {
  if (/stone|rock|fracture|basalt|mast|rim/i.test(materialName)) return 'stone';
  if (/machin|pipe|grate|gear|vent|truss/i.test(materialName)) return 'machinery';
  return 'metal';
}

const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// Materials that exist to be featureless. A void disc is meant to read as an absence, not a surface.
const NEVER_TEXTURE = /VoidDisc|Void|VoidPlane|FractureMouth/i;

async function textureBody(id) {
  const file = path.join(ROOT, 'assets/ships/parts/places', `${id}.glb`);
  if (!fs.existsSync(file)) throw new Error(`missing ${file}`);
  const doc = await io().read(file);
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  if (!buffer) throw new Error(`${id}: no buffer`);

  const cache = new Map();
  function getTile(key) {
    if (cache.has(key)) return cache.get(key);
    const spec = TILES[key];
    if (spec.albedoOnly) {
      const t = doc.createTexture(spec.name).setMimeType('image/png')
        .setImage(fs.readFileSync(path.join(ROOT, spec.dir, spec.albedoOnly)));
      t.setURI('');
      const map = { albedo: t };
      cache.set(key, map);
      return map;
    }
    const read = (n) => fs.readFileSync(path.join(ROOT, spec.dir, `${spec.name}_${n}.png`));
    const albedo = doc.createTexture(spec.name).setMimeType('image/png').setImage(read('albedo'));
    const normal = doc.createTexture(`${spec.name}_normal`).setMimeType('image/png').setImage(read('normal'));
    const orm = doc.createTexture(`${spec.name}_orm`).setMimeType('image/png').setImage(read('orm'));
    for (const t of [albedo, normal, orm]) t.setURI('');
    const map = { albedo, normal, orm };
    cache.set(key, map);
    return map;
  }

  const touched = new Set();
  let uvAdded = 0, uvKept = 0, textured = 0;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const position = prim.getAttribute('POSITION');
      const normal = prim.getAttribute('NORMAL');
      if (!position || !normal) continue;

      if (prim.getAttribute('TEXCOORD_0')) uvKept++;
      else {
        const count = position.getCount();
        const uv = new Float32Array(count * 2);
        const p = [0, 0, 0], n = [0, 0, 0];
        for (let i = 0; i < count; i++) {
          position.getElement(i, p);
          normal.getElement(i, n);
          const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
          let u, v;
          if (az >= ax && az >= ay) [u, v] = [p[0], p[1] * (n[2] >= 0 ? 1 : -1)];
          else if (ax >= ay) [u, v] = [p[2] * (n[0] >= 0 ? -1 : 1), p[1]];
          else [u, v] = [p[0] * (n[1] < 0 ? 1 : -1), p[2]];
          uv[i * 2] = u / UV_METERS;
          uv[i * 2 + 1] = v / UV_METERS;
        }
        prim.setAttribute('TEXCOORD_0', doc.createAccessor()
          .setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
        uvAdded++;
      }

      const material = prim.getMaterial();
      if (!material) continue;
      const name = material.getName() || '';
      if ((material.getEmissiveFactor?.() || []).some((v) => v > 0)) continue;
      if (/_light|light_|glass|canopy|glow/i.test(name)) continue;
      if (NEVER_TEXTURE.test(name)) continue;
      // esk_* roles belong to the everyday-kit pass, which owns their UVs and shared wear tile.
      // Treating them here would apply a second, competing tile to the same surface.
      if (/^esk_/.test(name)) continue;
      // Only genuinely unmapped surfaces: an existing albedo means the author chose that look
      // (ice, paint, a decal face) and adding relief over it is not this pass's call.
      if (material.getBaseColorTexture() || material.getNormalTexture()) continue;

      const tile = getTile(tileFor(name));
      if (!material.getBaseColorTexture()) material.setBaseColorTexture(tile.albedo);
      if (tile.normal && !material.getNormalTexture()) material.setNormalTexture(tile.normal);
      if (tile.orm) {
        material.setMetallicRoughnessTexture(tile.orm);
        material.setOcclusionTexture(tile.orm);
      }
      material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
      textured++;
      touched.add(name);
    }
  }

  if (!DRY) await io().write(file, doc);
  return { id, uvAdded, uvKept, textured, materials: [...touched] };
}

const all = ONLY || fs.readdirSync(path.join(ROOT, 'assets/ships/parts/places'))
  .filter((f) => f.endsWith('.glb')).map((f) => f.replace(/\.glb$/, ''));

console.log(`${DRY ? 'DRY RUN ' : ''}${all.length} bodies, ${UV_METERS} m per tile`);
for (const id of all) {
  try {
    const r = await textureBody(id);
    if (r.textured || r.uvAdded) {
      console.log(`  ${r.id.padEnd(38)} uv+${String(r.uvAdded).padStart(2)} uv=${String(r.uvKept).padStart(2)} textures=${String(r.textured).padStart(2)} [${r.materials.join(' ')}]`);
    }
  } catch (e) {
    console.log(`  ${id.padEnd(38)} FAILED ${e.message}`);
  }
}
