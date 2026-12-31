// The material cook changes the GLB bytes after Blender writes the bank.
// Only seal the cooked workshop if all three tiers still carry the same arm.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deepStrictEqual, strictEqual } from 'node:assert';

export function sealPatchworkArm(root) {
  const ships = join(root, 'assets/ships');
  const path = join(ships, 'motions/sable-patchwork.motion.json');
  const source = readFileSync(path, 'utf8');
  const bank = JSON.parse(source);
  strictEqual(bank.bindings.length, 4);
  strictEqual(bank.sourceAssetId, 'SF_SHIP_SABLE_PATCHWORK');
  let digest;
  for (const suffix of ['', '_lod1', '_lod2']) {
    const file = 'sable_patchwork' + suffix + '.glb';
    const bytes = readFileSync(join(ships, 'parts/wholeships', file));
    const doc = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    strictEqual(doc.scenes[doc.scene ?? 0].extras.spacefaceAsset.assetId, bank.sourceAssetId, file);
    if (!suffix) digest = createHash('sha256').update(bytes).digest('hex');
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
        : 'SF_SHIP_SABLE_PATCHWORK_ROOT', label);
    }
  }
  if (digest !== bank.sourceGlbSha256) {
    writeFileSync(path, source.replace(bank.sourceGlbSha256, digest).replaceAll('\r\n', '\n'));
  }
}
