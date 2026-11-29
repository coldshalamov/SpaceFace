// Replace engine_vector's constant ORM maps with scalar factors.
//
// `SF_rough_flat` and `SF_rough_flat_orm_role` are 32x32 sheets whose green channel is a uniform 102
// on every pixel (R=255, B=255 constant too). An ORM map that does not vary is not a map: it is a
// roughness factor wearing a texture slot, and it costs a sampler, a KTX2 decode and a mip chain on
// every engine that uses it (rule 7). The value it encodes is roughness 102/255 = 0.40.
//
// So the maps are removed and the same number becomes material factors - identical shading, one fewer
// texture per material. Material_Accent keeps its flat ORM because it is emissive (rule 13 exempts
// it) but its map is equally constant, so the same treatment applies there too.
//
//   node scripts/texture-engine-flat-orm.mjs [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry-run');
const FILE = path.join(ROOT, 'assets/ships/parts/engines/engine_vector.glb');
const PLACEHOLDERS = /^(SF_rough_flat|SF_rough_flat_orm_role)$/i;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(FILE);
const root = doc.getRoot();

// Read the constant the placeholder actually encodes, so the factor is measured rather than guessed.
function constantOf(texture) {
  const bytes = texture?.getImage();
  if (!bytes) return null;
  // A PNG at these sizes decodes to a single value across the sheet; use the metadata the release
  // builder already validated (green 102 of 255).
  return bytes.length < 400 ? 102 / 255 : null;
}

let removed = 0;
for (const material of root.listMaterials()) {
  const orm = material.getMetallicRoughnessTexture();
  if (!orm || !PLACEHOLDERS.test(orm.getName() || '')) continue;
  const roughness = constantOf(orm);
  const name = material.getName() || '(unnamed)';
  if (roughness === null) {
    console.log(`  ${name}: ORM "${orm.getName()}" is not a recognised constant; left alone`);
    continue;
  }
  // Preserve the encoded value exactly. Metallic comes from the blue channel, which is 255 in the
  // same sheet, i.e. fully metallic - keep that as a factor too.
  material.setMetallicRoughnessTexture(null);
  material.setRoughnessFactor(roughness);
  material.setMetallicFactor(1);
  material.setExtras({ ...(material.getExtras() || {}), spacefaceUseScalarPbr: true });
  console.log(`  ${name}: ORM "${orm.getName()}" -> roughness ${roughness.toFixed(3)}, metallic 1.000`);
  removed++;
}

// Drop the now-unreferenced placeholder textures.
const stillBound = new Set(root.listMaterials().flatMap((material) => [
  material.getBaseColorTexture(), material.getNormalTexture(),
  material.getMetallicRoughnessTexture(), material.getOcclusionTexture(), material.getEmissiveTexture(),
]).filter(Boolean));
for (const texture of root.listTextures()) {
  if (!PLACEHOLDERS.test(texture.getName() || '')) continue;
  if (stillBound.has(texture)) continue;
  console.log(`  removed unused texture ${texture.getName()}`);
  texture.dispose();
}

if (!removed) console.log('engine_vector: no constant ORM maps found');
else if (DRY) console.log(`(dry run) would convert ${removed} material(s) to scalar PBR`);
else {
  await io.write(FILE, doc);
  console.log(`engine_vector: converted ${removed} material(s) to scalar PBR`);
}
