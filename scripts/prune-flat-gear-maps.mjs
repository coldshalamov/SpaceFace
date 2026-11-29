// Drop redundant flat normal/ORM maps from gear bodies that already have a detailed machinery set.
//
// skid-quad and skid-trio carry a bespoke 1024px `normal` and `orm` pair whose payloads compress to
// ~2 KB and ~1.6 KB: that is a constant, not a surface. Each still costs a full decode and ~2.7 MB
// of decoded VRAM in every package that mounts it. The same bodies also carry the detailed
// forge_machinery normal/ORM set, so pointing the flat pair's material at that set costs nothing
// and removes the waste.
//
//   node scripts/prune-flat-gear-maps.mjs --dry-run
//   node scripts/prune-flat-gear-maps.mjs
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry-run');
const GEAR = 'assets/ships/parts/gear';
// A generic name like "normal" is the authoring tool's own, not a shared set we should touch.
const REPLACEMENT = /forge_machinery_(normal|orm)$/;

const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

for (const f of fs.readdirSync(path.join(ROOT, GEAR)).filter((n) => n.endsWith('.glb'))) {
  const file = path.join(ROOT, GEAR, f);
  const doc = await io().read(file);
  const root = doc.getRoot();
  const all = root.listTextures();
  const machineryNormal = all.find((t) => (t.getName() || '') === 'forge_machinery_normal');
  const machineryOrm = all.find((t) => (t.getName() || '') === 'forge_machinery_orm');
  if (!machineryNormal || !machineryOrm) continue;

  let moved = 0, disposed = 0;
  const live = new Set();
  for (const m of root.listMaterials()) {
    if (!m.getBaseColorTexture()) continue;
    const n = m.getNormalTexture();
    const mr = m.getMetallicRoughnessTexture();
    const nName = n?.getName() || '';
    const mrName = mr?.getName() || '';
    // Only the bare generic names, and only when a detailed set exists to take their place.
    if (n && nName === 'normal' && !REPLACEMENT.test(nName)) { m.setNormalTexture(machineryNormal); moved++; }
    if (mr && mrName === 'orm') { m.setMetallicRoughnessTexture(machineryOrm); moved++; }
    if (m.getOcclusionTexture()?.getName() === 'orm') m.setOcclusionTexture(machineryOrm);
  }
  // Recompute liveness after rebinding, then drop the now-unused generic pair only.
  for (const m of root.listMaterials()) {
    for (const t of [m.getBaseColorTexture(), m.getNormalTexture(), m.getMetallicRoughnessTexture(), m.getOcclusionTexture(), m.getEmissiveTexture()]) {
      if (t) live.add(t);
    }
  }
  for (const t of all) {
    const n = t.getName() || '';
    if (live.has(t)) continue;
    if (n !== 'normal' && n !== 'orm') continue;
    t.dispose();
    disposed++;
  }
  if (moved || disposed) {
    console.log(`  ${f.padEnd(22)} rebound=${moved} pruned=${disposed}${DRY ? ' (dry run)' : ''}`);
    if (!DRY) await io().write(file, doc);
  }
}
