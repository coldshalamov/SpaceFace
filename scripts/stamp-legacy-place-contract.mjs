// Give a legacy place source the same spacefaceAsset contract its siblings declare.
//
// `place_sedna_ringworld_arc` was authored before the source-release contract existed, so it ships
// only `{assetId}` at asset level and nothing on its scene or root node. The release builder refuses
// such a source ("requires scene and canonical-root spacefaceAsset contracts") - which is why its
// authored relief map never reached the shipped package even though the authoring file has one.
//
// The contract written here is the exact one `texture-landmark-panels.mjs` stamps for the other
// legacy landmarks (io_reach, nyx_false_gate): same axes, same normal convention, same ORM channel
// order, legacyPart true. Nothing about geometry, materials or images is touched.
//
//   node scripts/stamp-legacy-place-contract.mjs --id=place_sedna_ringworld_arc [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry-run');
const idArg = process.argv.find((a) => a.startsWith('--id='));
if (!idArg) throw new Error('Usage: node scripts/stamp-legacy-place-contract.mjs --id=<place id> [--dry-run]');
const id = idArg.slice(5);

const file = path.join(ROOT, 'assets/ships/parts/places', `${id}.glb`);
if (!fs.existsSync(file)) throw new Error(`missing ${file}`);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(file);
const root = doc.getRoot();

const contract = {
  contractVersion: 1,
  assetId: id,
  partId: id,
  slot: 'place',
  category: 'places',
  forward: '+X',
  up: '+Y',
  starboard: '+Z',
  unit: 'metre',
  normalConvention: 'OpenGL',
  ormChannels: 'R=AO,G=Roughness,B=Metallic',
  textureCompression: 'PNG-source',
  legacyPart: true,
  factorOnlyMaterials: [],
};

const asset = root.getAsset();
asset.extras = { ...(asset.extras || {}), spacefaceAsset: { ...(asset.extras?.spacefaceAsset || {}), ...contract } };

const scenes = root.listScenes();
if (!scenes.length) throw new Error(`${id}: no scene`);
for (const scene of scenes) scene.setExtras({ ...(scene.getExtras() || {}), spacefaceAsset: contract });

const rootNodes = scenes[0].listChildren();
if (!rootNodes.length) throw new Error(`${id}: no scene root`);
for (const node of rootNodes) node.setExtras({ ...(node.getExtras() || {}), spacefaceAsset: contract });

if (!DRY) await io.write(file, doc);
console.log(`${DRY ? 'DRY ' : ''}${id}: stamped asset + ${scenes.length} scene(s) + ${rootNodes.length} root node(s)`);
