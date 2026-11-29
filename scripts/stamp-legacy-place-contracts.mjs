// Stamp the canonical-root spacefaceAsset contract on legacy place sources that predate it.
//
// A handful of older place bodies (crystal/stone landmarks and fragments) carry the asset-level
// contract but not the per-scene and per-root-node copies that build-place-release-assets.mjs
// requires. Without them the release lane refuses the asset, so those bodies can never be rebuilt
// or carry a surface fix. This adds the missing copies; it changes no geometry, material or texture.
//
//   node scripts/stamp-legacy-place-contracts.mjs --dry-run
//   node scripts/stamp-legacy-place-contracts.mjs
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry-run');

const IDs = process.argv.filter((a) => !a.startsWith('-')).slice(2);
const targets = IDs.length ? IDs : [
  'place_phoebe_shard_sphere',
  'place_haumea_fracture_mouth',
  'place_hush_gap',
  'place_hyperion_caved_shaft',
];

for (const id of targets) {
  const p = path.join(ROOT, 'assets/ships/parts/places', `${id}.glb`);
  if (!fs.existsSync(p)) { console.log(`${id}: MISSING`); continue; }
  const doc = await io.read(p);
  const root = doc.getRoot();
  const asset = root.getAsset();
  const contract = asset.extras?.spacefaceAsset;
  if (!contract) { console.log(`${id}: no asset-level contract, skipping`); continue; }

  let scenes = 0, nodes = 0;
  for (const scene of root.listScenes()) {
    if (scene.getExtras()?.spacefaceAsset) continue;
    scene.setExtras({ ...(scene.getExtras() || {}), spacefaceAsset: { ...contract } });
    scenes++;
  }
  // Canonical root = the node the default scene actually instantiates.
  const defaultScene = root.getDefaultScene() || root.listScenes()[0];
  const roots = defaultScene ? defaultScene.listChildren() : [];
  for (const node of roots) {
    if (node.getExtras()?.spacefaceAsset) continue;
    node.setExtras({ ...(node.getExtras() || {}), spacefaceAsset: { ...contract } });
    nodes++;
  }
  if (!scenes && !nodes) { console.log(`${id}: already stamped`); continue; }
  if (!DRY) await io.write(p, doc);
  console.log(`${id}: ${DRY ? 'would stamp' : 'stamped'} scenes=${scenes} rootNodes=${nodes} (roots found: ${roots.length})`);
}
