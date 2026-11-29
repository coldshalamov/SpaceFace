// Replace the neutral 4x4/1024 placeholder base-colour on engine accent surfaces with a real
// detail tile, and drop placeholder normal/ORM binds that carry no information.
//
// These parts were authored with `spaceface_neutral_*` images: a placeholder that exists so the
// material has *a* map slot filled. A 4x4 or flat 1024 neutral map is not a texture; it is a
// constant, and it is why these engines read as smooth plastic beside detailed hulls.
//
//   node scripts/texture-engine-placeholders.mjs --dry-run
//   node scripts/texture-engine-placeholders.mjs
import fs from 'node:fs';
import path from 'node:path';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

const ROOT = process.cwd();
// Every part family that can carry a placeholder map.
const FAMILIES = ['engines', 'cockpits', 'fins', 'gear', 'greebles', 'weapons', 'pods', 'hulls', 'places', 'works'];
const DRY = process.argv.includes('--dry-run');
const UV_METERS = 1.6;
// Purpose-written engine surface: fine brushed metal with heat staining and soot, authored for
// exactly this role.
const DETAIL = 'assets/incubator/texture_library/source/engine_housing_graphite_soot.png';

const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const isPlaceholder = (name) => /spaceface_neutral/i.test(name || '');

// Bodies whose placeholder maps are handled by a pinned compiler contract, not by a source sweep.
// fin-wedge's authoring tool marks its neutral maps so renderPackageCompiler's
// normalizeFinWedgeRuntimeDefaults can retain the established runtime policy; stripping them here
// breaks that contract and the package refuses to compile.
const SKIP_FILES = new Set(['fin_wedge.glb']);

async function fix(file) {
  const doc = await io().read(file);
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  if (!buffer) throw new Error(`${file}: no buffer`);

  let replacedBase = 0, droppedNormal = 0, droppedOrm = 0, uvAdded = 0;
  const touched = new Set();

  // One detail texture per document, bound only where a placeholder base colour was.
  let detail = null;
  const getDetail = () => {
    if (!detail) {
      detail = doc.createTexture('engine_detail_soot').setMimeType('image/png')
        .setImage(fs.readFileSync(path.join(ROOT, DETAIL)));
      detail.setURI('');
    }
    return detail;
  };

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial();
      if (!material) continue;
      const name = material.getName() || '';

      // Placeholder normal/ORM maps are constants; removing them lets the scalar factors speak and
      // stops a full map decoding for nothing.
      const ntex = material.getNormalTexture();
      if (ntex && isPlaceholder(ntex.getName())) { material.setNormalTexture(null); droppedNormal++; }
      const mrt = material.getMetallicRoughnessTexture();
      if (mrt && isPlaceholder(mrt.getName())) { material.setMetallicRoughnessTexture(null); droppedOrm++; }
      const occ = material.getOcclusionTexture();
      if (occ && isPlaceholder(occ.getName())) material.setOcclusionTexture(null);

      const base = material.getBaseColorTexture();
      if (!base || !isPlaceholder(base.getName())) continue;

      // A placeholder base colour IS the visible surface here, so give it real detail. Needs UVs.
      if (!prim.getAttribute('TEXCOORD_0')) {
        const position = prim.getAttribute('POSITION');
        const normal = prim.getAttribute('NORMAL');
        if (!position || !normal) continue;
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
      material.setBaseColorTexture(getDetail());
      replacedBase++;
      touched.add(name);
    }
  }

  // Drop textures nobody references any more, so no package ships a placeholder for nothing.
  // gltf-transform's dispose() on a texture is only safe when no material still binds it, and a
  // texture can share an image with another texture, so this checks the live set by identity.
  const live = new Set();
  for (const m of root.listMaterials()) {
    for (const t of [m.getBaseColorTexture(), m.getNormalTexture(), m.getMetallicRoughnessTexture(), m.getOcclusionTexture(), m.getEmissiveTexture()]) {
      if (t) live.add(t);
    }
  }
  let pruned = 0;
  for (const t of root.listTextures()) {
    if (live.has(t)) continue;
    // Only prune textures that this sweep is responsible for: placeholder images.
    if (!isPlaceholder(t.getName())) continue;
    t.dispose();
    pruned++;
  }

  if (!DRY) await io().write(file, doc);
  return { file: path.basename(file), replacedBase, droppedNormal, droppedOrm, uvAdded, pruned, materials: [...touched] };
}

const files = [];
for (const family of FAMILIES) {
  const dir = path.join(ROOT, 'assets/ships/parts', family);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith('.glb') && !SKIP_FILES.has(f)) files.push(path.join(dir, f));
  }
}

console.log(`${DRY ? 'DRY RUN ' : ''}${files.length} part bodies, placeholder sweep`);
for (const f of files) {
  try {
    const r = await fix(f);
    if (r.replacedBase || r.droppedNormal || r.droppedOrm || r.pruned) {
      console.log(`  ${r.file.padEnd(30)} base->detail=${r.replacedBase} droppedN=${r.droppedNormal} droppedOrm=${r.droppedOrm} uv+${r.uvAdded} pruned=${r.pruned} [${r.materials.join(' ')}]`);
    }
  } catch (e) {
    console.log(`  ${path.basename(f).padEnd(30)} FAILED ${e.message}`);
  }
}
