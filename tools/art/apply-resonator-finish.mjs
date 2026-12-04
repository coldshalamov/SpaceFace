// Calibrate the Resonator's source materials and remove its detached locator mesh.
// Run after exporting the engine source, before the SG-04 release and package builds.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const file = process.argv[2];
if (!file || process.argv.length !== 3) throw new Error('Usage: node tools/art/apply-resonator-finish.mjs <engine source.glb>');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(file);
const root = document.getRoot();
const engine = root.listNodes().find(node => node.getName() === 'engine_resonator');
const materials = root.listMaterials();
const accent = materials.find(material => material.getName() === 'Material_Accent');
const mechanical = materials.find(material => material.getName() === 'Material_Mechanical');
if (!engine || !accent || !mechanical || !accent.getBaseColorTexture() || !accent.getNormalTexture()) {
  throw new Error('Expected the authored Resonator with both textured finish roles');
}

// The suspended core is solid hardware. Only the small nozzle lip and the resonating hoops
// share the powered accent. The existing mechanical finish is also used for the fasteners,
// plates and embedded detail around the drive body.
for (const node of root.listNodes()) {
  if (node.getName() !== 'HOOK_DRIVE_CORE' && !node.getName().startsWith('DET_')) continue;
  if (node.getName() === 'DET_resonance_port' && node.listChildren().length === 0) {
    // This old locator mesh sits outside the assembly and reads as a floating block.
    const mesh = node.getMesh();
    node.dispose();
    if (mesh?.listParents().every(parent => parent === root)) mesh.dispose();
    continue;
  }
  for (const primitive of node.getMesh()?.listPrimitives() || []) {
    if (primitive.getMaterial() === accent) primitive.setMaterial(mechanical);
  }
}

accent.setBaseColorFactor([0.16, 0.085, 0.24, 1]);
accent.setRoughnessFactor(0.52);
accent.setMetallicFactor(0.42);
accent.setEmissiveFactor([0.038, 0.014, 0.088]);
accent.setExtras({ ...accent.getExtras(), spacefaceDriveFinish: 'solid-emitter' });
mechanical.setExtras({ ...mechanical.getExtras(), spacefaceDriveFinish: 'hardware' });
await io.write(file, document);
