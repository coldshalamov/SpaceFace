// Finish the enclosed sensor pane on the recessed modular cockpit.
// Usage: node tools/art/calibrate-cockpit-glazing.mjs <source.glb> <candidate.glb>
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsIOR } from '@gltf-transform/extensions';

const [source, candidate] = process.argv.slice(2);
if (!source || !candidate || process.argv.length !== 4) {
  throw new Error('Usage: node tools/art/calibrate-cockpit-glazing.mjs <source.glb> <candidate.glb>');
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(source);
const root = document.getRoot();
const assetId = root.getDefaultScene()?.getExtras().spacefaceAsset?.assetId;
assert.equal(assetId, 'SF_COCKPIT_RECESSED', 'Expected the recessed modular cockpit source');

const glass = root.listMaterials().find(material => material.getName() === 'Material_Glass');
assert(glass?.getExtension('KHR_materials_transmission'), 'Expected the export with transmissive glazing');

// These sealed optics sit against solid armor. Keep their dielectric sheen and
// slight instrument light without a screen-space transmission pass.
const ior = document.createExtension(KHRMaterialsIOR).createIOR().setIOR(1.45);
glass.setExtension('KHR_materials_ior', ior);
glass.setExtension('KHR_materials_transmission', null);
glass.setExtension('KHR_materials_emissive_strength', null);
glass.setDoubleSided(false);

glass.setBaseColorFactor([0.028, 0.058, 0.071, 1]);
glass.setMetallicRoughnessTexture(null);
glass.setRoughnessFactor(0.24);
glass.setEmissiveFactor([0.002, 0.006, 0.008]);

const accent = root.listMaterials().find(material => material.getName() === 'Material_Accent');
assert(accent, 'Expected the original illuminated sensor accents');
accent.setEmissiveFactor([0.019, 0.071, 0.085]);
const streak = root.listNodes().find(node => node.getName() === 'DET_canopy_wear_streak');
assert(streak?.getMesh() && streak.listChildren().length === 0, 'Expected the detached wear streak');
const streakMesh = streak.getMesh();
assert(root.listNodes().every(node => node === streak || node.getMesh() !== streakMesh), 'Expected an unshared wear-streak mesh');
streak.dispose();
streakMesh.dispose();

await writeFile(candidate, await io.writeBinary(document), { flag: 'wx' });
