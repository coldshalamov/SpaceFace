// Finish the Forge throwables with surface values and maps suited to their geology.
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const files = process.argv.slice(2);
if (!files.length) throw new Error('Usage: node tools/art/apply-throwable-rock-finish.mjs <rock source.glb> [...]');
const surface = new URL('../../assets/ships/release/surfaces/rock-triplanar/', import.meta.url);
function tile(name, grade) {
  const image = sharp(fileURLToPath(new URL(name, surface))).resize(256, 256);
  if (grade) image.modulate(grade);
  return image.png().toBuffer();
}
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const surfaces = new Map();

const cookedRockColours = {
  Material_Stone: [0.021, 0.023, 0.018, 1],
  Material_Stone_deep: [0.015, 0.017, 0.013, 1],
  Material_Emissive_NavGreen: [0.046, 0.16, 0.055, 1],
};

const finishes = {
  ice: {
    shard: 'FrozenIce', roughness: 0.80, relief: 0.28, stoneKey: 'stone.frozen',
    colours: {
      Material_Stone: [0.57, 0.67, 0.75, 1],
      Material_Stone_deep: [0.30, 0.40, 0.50, 1],
      Material_Stone_strata: [0.46, 0.55, 0.64, 1],
      Material_FrozenIce: [0.72, 0.86, 0.94, 1],
    },
  },
  crystal: {
    shard: 'Amethyst', roughness: 0.34, relief: 0.12, stoneKey: 'stone.amethyst',
    shardGrade: { brightness: 1.55, saturation: 0.78 },
    stoneGrade: { saturation: 0.18 },
    colours: {
      Material_Stone: [0.68, 0.75, 0.84, 1],
      Material_Stone_deep: [0.37, 0.43, 0.51, 1],
      Material_Stone_strata: [0.51, 0.61, 0.72, 1],
      Material_Amethyst: [0.95, 0.87, 1.00, 1],
    },
  },
};

for (const file of files) {
  const document = await io.read(file);
  const root = document.getRoot();
  const assetContract = root.getAsset().extras?.spacefaceAsset;
  const kind = /^place_rock_(ice|crystal|cooked_rock)_(?:boulder|monolith|pebble)$/.exec(assetContract?.partId)?.[1];
  if (!kind) throw new Error(`${file}: expected a Forge ice, crystal or cooked rock throwable`);
  if (kind === 'cooked_rock') {
    const materials = root.listMaterials();
    const fissure = materials.find(material => material.getName() === 'Material_Emissive_NavGreen');
    const strength = fissure?.getExtension('KHR_materials_emissive_strength');
    if (!strength) throw new Error(`${file}: expected the cooked rock fissure material`);
    for (const material of materials) {
      const colour = cookedRockColours[material.getName()];
      if (colour) material.setBaseColorFactor(colour);
    }
    // Keep the green mineral cue while confining the hot edge to the fissure.
    fissure.setEmissiveFactor([0.23, 0.70, 0.31]);
    strength.setEmissiveStrength(0.72);
    await io.write(file, document);
    continue;
  }
  const { shard, roughness, relief, stoneKey, colours, shardGrade, stoneGrade } = finishes[kind];
  if (!surfaces.has(kind)) {
    surfaces.set(kind, await Promise.all([
      tile(`${kind}_basecolor.jpg`, shardGrade),
      tile(`${kind}_normal.png`),
      stoneGrade ? tile(`${kind}_basecolor.jpg`, stoneGrade) : null,
    ]));
  }
  const [albedo, normal, stone] = surfaces.get(kind);
  const beforeTextures = root.listTextures();
  const rime = root.listMaterials().find(material => material.getName() === 'Material_Ceramic_ice');
  const shards = root.listMaterials().find(material => ['Material_Canopy', `Material_${shard}`].includes(material.getName()));
  if (!shards || !root.listMaterials().some(material => material.getName() === 'Material_Stone')) {
    throw new Error(`${file}: expected rock and vein materials`);
  }
  if (rime) {
    // The ice surface supplies its own frost. The old plates put a machinery grid on rime.
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh?.listPrimitives().every(primitive => primitive.getMaterial() === rime)) continue;
      if (!/^LOD[012]_Ceramic_ice$/.test(node.getName()) || node.listChildren().length) {
        throw new Error(`${file}: unexpected rime mesh ${node.getName()}`);
      }
      node.dispose();
      mesh.dispose();
    }
    rime.dispose();
  }
  shards.setName(`Material_${shard}`).setAlphaMode('OPAQUE').setDoubleSided(false)
    .setExtension('KHR_materials_specular', null);
  for (const node of root.listNodes()) {
    if (/^LOD[012]_CANOPY$/.test(node.getName())) node.setName(node.getName().replace('CANOPY', shard));
  }

  const baseColourMap = document.createTexture(`throwable_${kind}_albedo`).setMimeType('image/png').setImage(albedo);
  const normalMap = document.createTexture(`throwable_${kind}_normal`).setMimeType('image/png').setImage(normal);
  const stoneMap = stone
    ? document.createTexture(`throwable_${kind}_host_albedo`).setMimeType('image/png').setImage(stone)
    : baseColourMap;
  for (const material of root.listMaterials()) {
    const colour = colours[material.getName()];
    if (!colour) continue;
    const isShard = material === shards;
    material.setBaseColorFactor(colour).setBaseColorTexture(isShard ? baseColourMap : stoneMap)
      .setNormalTexture(normalMap).setNormalScale(isShard ? relief : 0.52)
      .setRoughnessFactor(isShard ? roughness : 0.86).setMetallicFactor(0)
      .setMetallicRoughnessTexture(null).setOcclusionTexture(null)
      .setExtras({ ...material.getExtras(), spacefaceMaterialRole: 'geology',
        forgeFinish: 'stone', forgeKey: isShard ? stoneKey : material.getExtras().forgeKey });
  }
  for (const texture of beforeTextures) {
    if (texture.listParents().every(parent => parent === root)) texture.dispose();
  }
  const updateContract = contract => ({ ...contract, factorOnlyMaterials: (contract.factorOnlyMaterials || [])
    .filter(name => name !== 'Material_Canopy' && !Object.hasOwn(colours, name)) });
  root.getAsset().extras.spacefaceAsset = updateContract(assetContract);
  for (const owner of [...root.listScenes(), ...root.listNodes()]) {
    const extras = owner.getExtras();
    if (extras.spacefaceAsset) owner.setExtras({ ...extras, spacefaceAsset: updateContract(extras.spacefaceAsset) });
  }
  await io.write(file, document);
}
