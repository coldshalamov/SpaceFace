// Apply one shared wear map to selected everyday-kit structural surfaces.
// Author UVs without changing geometry or adding materials and draw calls.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { basename, resolve } from 'node:path';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = fileURLToPath(new URL('../', import.meta.url));
const texturePath = resolve(root, 'assets/incubator/everyday_space_kit/textures/parts_rack_wear.png');
const rolesByAsset = {
  parts_rack: [
    'esk_paint_service_blue', 'esk_struct_alloy', 'esk_bare_steel', 'esk_patch_plate',
    'esk_paint_civic_bone', 'esk_paint_industrial_ochre', 'esk_pipe_steel',
  ],
  ore_sorter: ['esk_scorch', 'esk_paint_industrial_ochre', 'esk_truss_galv', 'esk_bare_steel'],
  illicit_transfer_frame: ['esk_paint_logistics_teal', 'esk_patch_plate', 'esk_paint_industrial_ochre', 'esk_bare_steel', 'esk_struct_alloy', 'esk_scorch'],
};

export async function textureEverydayPart(input, output = input, asset = basename(input, '.glb')) {
  const roles = rolesByAsset[asset];
  if (!roles) throw new Error(`unsupported everyday asset: ${asset}`);
  const texturedRoles = new Set(roles);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input);
  const buffer = doc.getRoot().listBuffers()[0];
  if (!buffer) throw new Error('parts rack has no geometry buffer');
  const texture = doc.createTexture('parts_rack_wear').setMimeType('image/png')
    .setImage(await readFile(texturePath));
  const covered = new Set();
  let plates = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const plate = asset === 'parts_rack' && /^plate[0-4]$/.test(node.getName());
    if (plate) plates++;
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      const normal = primitive.getAttribute('NORMAL');
      if (!position || !normal) throw new Error(`${node.getName()} lacks positions or normals`);
      const uv = new Float32Array(position.getCount() * 2);
      const p = [], n = [];
      for (let i = 0; i < position.getCount(); i++) {
        position.getElement(i, p);
        normal.getElement(i, n);
        let u, v;
        if (plate) [u, v] = [p[0] / 5.6 + 0.5, p[1] / 3.3 + 0.5];
        else if (Math.abs(n[1]) >= Math.abs(n[0]) && Math.abs(n[1]) >= Math.abs(n[2])) [u, v] = [p[0] / 3, p[2] / 3];
        else if (Math.abs(n[0]) >= Math.abs(n[2])) [u, v] = [p[2] / 3, p[1] / 3];
        else [u, v] = [p[0] / 3, p[1] / 3];
        uv[i * 2] = u;
        uv[i * 2 + 1] = v;
      }
      primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2)
        .setArray(uv).setBuffer(buffer));
      const material = primitive.getMaterial();
      if (material) material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
      if (texturedRoles.has(material?.getName())) {
        material.setBaseColorTexture(texture);
        covered.add(material.getName());
      }
    }
  }
  if ((asset === 'parts_rack' && plates !== 5) || covered.size !== texturedRoles.size) {
    throw new Error(`unexpected ${asset} layout: ${plates} plates, ${covered.size} textured roles`);
  }
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-everyday-parts.mjs input.glb [output.glb]');
  await textureEverydayPart(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
