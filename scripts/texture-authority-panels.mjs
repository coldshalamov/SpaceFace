import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const root = fileURLToPath(new URL('../', import.meta.url));
export async function textureAuthorityPanels(input, output = input, asset = basename(input, '.glb')) {
  const role = ['crusher_module', 'drill_platform_cold'].includes(asset) ? 'esk_paint_industrial_ochre'
    : ['utility_module', 'habitat_pod', 'habitat_pod_derelict', 'construction_frame', 'passenger_platform', 'shuttle_dock'].includes(asset) ? 'esk_paint_civic_bone'
    : ['repair_scaffold', 'repair_scaffold_bent', 'welding_drone'].includes(asset) ? 'esk_paint_service_blue' : 'esk_paint_authority_navy';
  const roles = asset === 'crusher_module' ? [role, 'esk_armor_plate'] : [role];
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input), buffer = doc.getRoot().listBuffers()[0];
  // The canopy's lights sit beneath its glass. Keep the released canopy's
  // front-face-only rendering; double-sided glass obscures those lights.
  if (asset === 'passenger_platform' || asset === 'shuttle_dock') {
    const glass = doc.getRoot().listMaterials().find((material) => material.getName() === 'esk_glass');
    if (!glass) throw new Error(`Missing civic glass: ${asset}`);
    glass.setDoubleSided(false);
  }
  const wear = doc.createTexture('authority_panels').setMimeType('image/png')
    .setImage(await readFile(resolve(root, 'assets/incubator/everyday_space_kit/textures/authority_panels.png')));
  let count = 0;
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    const material = primitive.getMaterial();
    if (!roles.includes(material?.getName())) continue;
    const position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
    if (!position || !normal) throw new Error(`missing geometry: ${node.getName()}`);
    const uv = new Float32Array(position.getCount() * 2), p = [], n = [];
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); normal.getElement(i, n);
      let u, v;
      if (Math.abs(n[1]) >= Math.abs(n[0]) && Math.abs(n[1]) >= Math.abs(n[2])) [u, v] = [p[0] / 3, p[2] / 3];
      else if (Math.abs(n[0]) >= Math.abs(n[2])) [u, v] = [p[2] / 3, p[1] / 3];
      else [u, v] = [p[0] / 3, p[1] / 3];
      uv[2*i] = u; uv[2*i+1] = v;
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
    material.setBaseColorTexture(wear);
    material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
    count++;
  }
  if (!count) throw new Error(`No ${role} panels found`);
  await io.write(output, doc);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-authority-panels.mjs input.glb [output.glb]');
  await textureAuthorityPanels(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
