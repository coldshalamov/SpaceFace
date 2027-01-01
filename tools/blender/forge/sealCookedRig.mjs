// The material cook changes the GLB bytes after Blender writes the bank.
// Check every pivot in the single NPC package or all three separate
// workshop tiers before recording the final source for the animation.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deepStrictEqual, strictEqual } from 'node:assert';

const pivots = new Map([
  ['sable_patchwork', 4],
  ['iron_maw', 2],
  ['salvage_cutter', 4],
  ['pallet_jack', 1],
  ['scissorwake', 3],
]);

export function sealCookedRig(root, entry, files) {
  const count = pivots.get(entry.file);
  if (!count) return;
  const ships = join(root, 'assets/ships');
  const path = join(ships, 'motions', entry.file.replaceAll('_', '-') + '.motion.json');
  const source = readFileSync(path, 'utf8');
  const bank = JSON.parse(source);
  strictEqual(bank.bindings.length, count);
  strictEqual(bank.sourceAssetId, entry.asset_id);
  strictEqual(files.length, entry.separate_lods || entry.file === 'sable_patchwork' ? 3 : 1);
  strictEqual(files[0], entry.file);
  let digest;
  for (const name of files) {
    const file = name + '.glb';
    const bytes = readFileSync(join(ships, 'parts/wholeships', file));
    const doc = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    strictEqual(doc.scenes[doc.scene ?? 0].extras.spacefaceAsset.assetId, bank.sourceAssetId, file);
    if (name === entry.file) digest = createHash('sha256').update(bytes).digest('hex');
    for (const { id, node, parent, restPose } of bank.bindings) {
      const pivots = doc.nodes.filter(n => n.name === node);
      const label = file + ' ' + id;
      strictEqual(pivots.length, 1, label);
      const pivot = pivots[0];
      strictEqual(pivot.matrix, undefined, label);
      deepStrictEqual(pivot.translation ?? [0, 0, 0], restPose.translation, label);
      deepStrictEqual(pivot.rotation ?? [0, 0, 0, 1], restPose.rotation, label);
      deepStrictEqual(pivot.scale ?? [1, 1, 1], restPose.scale, label);
      const index = doc.nodes.indexOf(pivot);
      const owner = doc.nodes.find(n => n.children?.includes(index));
      strictEqual(owner?.name, parent ? bank.bindings.find(b => b.id === parent).node
        : entry.npc_root, label);
    }
  }
  if (digest !== bank.sourceGlbSha256) {
    writeFileSync(path, source.replace(bank.sourceGlbSha256, digest).replaceAll('\r\n', '\n'));
  }
}
