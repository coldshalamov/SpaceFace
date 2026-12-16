import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { ordinaryWholeShipVisualForEntity } from '../src/data/wholeShipVisualIdentity.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { wholeShipLodFileForEntity } from '../src/render/partsLibrary.js';
import { inspectReleaseAssetPair } from '../src/contracts/assetReleaseValidation.js';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const hash = (a) => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
function geometry(n) { return n.getMesh()?.listPrimitives().map(p => ({
  material: p.getMaterial()?.getName(), indices: p.getIndices() ? hash(p.getIndices().getArray()) : null,
  attributes: Object.fromEntries(p.listSemantics().map(s => [s, hash(p.getAttribute(s).getArray())])),
})); }
function contractNode(n) { return { world: n.getWorldMatrix(), extras: n.getExtras(), parent: n.getParentNode()?.getName() || null }; }

for (const [ship, hostile] of [['dart', 'wasp_swarmer'], ['rig', 'reaver_pirate']]) test(`${hostile} resolves its own packaged authored tiers`, async () => {
  const entity = { type: 'ship', team: 1, data: { lootTableId: hostile } };
  const selected = ordinaryWholeShipVisualForEntity(entity, { requiredWholeShip: true });
  assert.equal(selected.file, `wholeships/ashline_${ship}.glb`);
  assert.equal(selected.lodFamily, undefined,
    'the base package carries the complete LOD0/1/2 tier contract in-file; no external sibling is referenced');
  const source = await io.read(`assets/ships/parts/wholeships/ashline_${ship}.glb`);
  const release = await io.read(`assets/ships/release/parts/wholeships/ashline_${ship}.glb`);
  const sourceNodes = source.getRoot().listNodes();
  for (const tier of [1, 2]) {
    const file = `wholeships/ashline_${ship}_lod${tier}.glb`;
    assert.equal(wholeShipLodFileForEntity(entity, `lod${tier}`), selected.file,
      `complete in-file tiers keep the base package for lod${tier}`);
    const binding = lookupAsset(`assets/ships/release/parts/${file}`);
    assert.ok(binding);
    assert.equal(binding.runtimeAssetId, source.getRoot().getAsset().extras.spacefaceAsset.assetId);
    const pkg = JSON.parse(await readFile(binding.metadataUrl));
    assert.equal(pkg.contentHash, binding.hash);
    const packagedPath = binding.metadataUrl.replace(/[^/]+$/, pkg.render.uri);
    const packagedBytes = await readFile(packagedPath);
    assert.equal(packagedBytes.byteLength, pkg.render.bytes);
    assert.equal(createHash('sha256').update(packagedBytes).digest('hex'), pkg.render.sha256,
      'the renderer receives the exact packaged geometry declared by the verified manifest');
    const packaged = await io.read(packagedPath);
    const packagedNodes = new Map(packaged.getRoot().listNodes().map(n => [n.getName(), n]));
    for (const role of ['Hull', 'Mechanical']) {
      const name = `LOD${tier}_MOTION_HULL_CORE_${role}`;
      assert.ok(packagedNodes.get(name)?.getMesh(), `${name} exists as real packaged geometry`);
      assert.ok(pkg.runtime.primitives.some(primitive => primitive.name === name), `${name} is in the runtime table`);
    }
    const authored = await io.read(`assets/ships/parts/${file}`);
    const authoredNodes = authored.getRoot().listNodes();
    const tierNames = sourceNodes.filter(n => n.getName().startsWith(`LOD${tier}_`)).map(n => n.getName());
    assert.deepEqual(authoredNodes.filter(n => n.getName().startsWith(`LOD${tier}_`)).map(n => n.getName()).sort(), tierNames.sort());
    for (const n of authoredNodes) {
      const name = n.getName();
      const original = sourceNodes.find(x => x.getName() === name);
      assert.ok(original, name);
      assert.deepEqual(contractNode(n), contractNode(original), name);
      // Offline collapsed Hull/Mechanical tiers preserve Warning/Livery carry-over and tier-appropriate
      // retro nozzle geometry; non-tier contract meshes (collision, canopy, lights, drive) match verbatim.
      if (!name.startsWith(`LOD${tier}_MOTION_HULL_CORE_Hull`) && !name.startsWith(`LOD${tier}_MOTION_HULL_CORE_Mechanical`)) {
        assert.deepEqual(geometry(n), geometry(original), name);
      }
    }
    const path = `assets/ships/release/parts/${file}`;
    const pair = inspectReleaseAssetPair(`assets/ships/parts/${file}`, path, { root: process.cwd() });
    assert.equal(pair.ok, true, JSON.stringify(pair.issues));
    const decoded = await io.read(path);
    const collision = d => { const n = d.getRoot().listNodes().find(x => x.getName() === 'COLLISION_HULL'); return { node: contractNode(n), geometry: geometry(n) }; };
    assert.deepEqual(collision(decoded), collision(release), 'release collision unchanged from base');
  }
});

test('a faction-specific Rig keeps its own body and does not borrow the base family', () => {
  const visual = ordinaryWholeShipVisualForEntity({ type: 'ship', factionId: 'faction_quiet', data: { lootTableId: 'reaver_pirate' } }, { requiredWholeShip: true });
  assert.equal(visual.file, 'wholeships/ashline_rig_quiet.glb');
  assert.equal(visual.lodFamily, undefined);
  assert.equal(wholeShipLodFileForEntity({
    type: 'ship', factionId: 'faction_quiet', data: { lootTableId: 'reaver_pirate' },
  }, 'lod2'), 'wholeships/ashline_rig_quiet.glb',
  'the quiet rig package carries its own complete in-file tiers');
});
