import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Ray, Vector3 } from 'three';
import { fitShipDistancePanels } from '../scripts/lib/shipDistancePanels.mjs';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const read = stem => io.read('assets/ships/release/parts/wholeships/' + stem + '.glb');

// Sample actual upward-facing triangles. A retained but unused vertex
// (or a census bin containing a socket) cannot satisfy a surface check.
function overhead(node) {
  const [p] = node.getMesh().listPrimitives();
  const pos = p.getAttribute('POSITION'), color = p.getAttribute('COLOR_0');
  const world = new Matrix4().fromArray(node.getWorldMatrix());
  const xyz = Array.from({ length: pos.getCount() }, (_, i) =>
    new Vector3().fromArray(pos.getElement(i, [])).applyMatrix4(world));
  const idx = p.getIndices().getArray();
  return (x, z) => {
    const ray = new Ray(new Vector3(x, 10, z), new Vector3(0, -1, 0)), hit = new Vector3();
    let top = null;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      if (ray.intersectTriangle(xyz[a], xyz[b], xyz[c], true, hit) && (!top || hit.y > top.y)) {
        top = { y: hit.y, red: color?.getElement(a, [])[0] };
      }
    }
    return top;
  };
}

test('Hornet keeps the graphite wing bands and both socket-aligned gun rails in distant flight', async () => {
  for (const tier of ['lod1', 'lod2']) {
    const doc = await read('hornet_production_v1_' + tier);
    await fitShipDistancePanels(doc, 'SF_HORNET_PRODUCTION_V1');
    const nodes = new Map(doc.getRoot().listNodes().map(n => [n.getName(), n]));
    const deck = overhead(nodes.get('LOD0_Hull')), metal = overhead(nodes.get('LOD0_Mechanical'));
    for (const side of ['Port', 'Starboard']) {
      const [x, , z] = nodes.get('SOCKET_Weapon_' + side).getWorldTranslation();
      assert.ok(deck(-.95, Math.sign(z) * 1.60)?.red < .05, side + ' stripe');
      assert.ok(deck(-1.7, Math.sign(z) * 1.60)?.red > .95, side + ' paint');
      if (tier === 'lod2') {
        assert.ok(metal(x - .1, z)?.y > .05, side + ' barrel');
        assert.ok(metal(x - 2.4, z)?.y > .12, side + ' sleeve');
        assert.equal(metal(x, z), null, side + ' socket must remain ahead of muzzle');
      }
    }
  }
});

test('Kestrel retains its two painted shoulder bands and nine radiator ribs per flank', async () => {
  for (const level of [1, 2]) {
    const doc = await read('kestrel_lod' + level);
    await fitShipDistancePanels(doc, 'SF_K0_KESTREL_BORROWED_TIME_V4');
    const surface = key => overhead(doc.getRoot().listNodes().find(n => n.getName() === 'LOD' + level + '_' + key));
    const metal = surface('Mechanical'), cyan = surface('Livery'), orange = surface('Warning'), deck = surface('Armor');
    for (const side of [-1, 1]) {
      for (const [paint, x] of [[cyan, 0], [orange, 1]]) {
        const z = side * 4.5, height = paint(x, z)?.y - deck(x, z)?.y;
        assert.ok(height > .005 && height < .04, 'paint should sit on the shoulder');
        assert.equal(paint(.7, z), null, 'exposed armour between bands');
      }
      for (let i = 0; i < 9; i++) {
        const x = 3.4 - 1.35 * i;
        assert.ok(metal(x, 6.5 * side)?.y > .5, 'rib ' + i);
        assert.equal(metal(x, 6.6 * side), null);
        if (i < 8) assert.equal(metal(x - .675, 6.5 * side), null, 'daylight between ribs');
      }
    }
  }
});

test('separate tiers save triangles without changing close art, mounts, lamps or moving parts', async () => {
  for (const file of ['hornet_production_v1', 'kestrel', 'drifter_production_v1']) {
    for (const suffix of ['', '_lod1', '_lod2']) {
      const doc = await read(file + suffix), root = doc.getRoot();
      const nodes = root.listNodes(), matrices = nodes.map(n => n.getWorldMatrix());
      const parts = nodes.flatMap(n => (n.getMesh()?.listPrimitives() ?? []).map(p => ({
        name: n.getName(), p, index: p.getIndices(), material: p.getMaterial(), attrs: p.listAttributes(),
      })));
      await fitShipDistancePanels(doc, root.getDefaultScene().getExtras().spacefaceAsset.assetId);
      assert.equal(root.listNodes().length, nodes.length);
      nodes.forEach((n, i) => assert.deepEqual(n.getWorldMatrix(), matrices[i], n.getName()));
      let saved = 0;
      for (const { name, p, index, material, attrs } of parts) {
        assert.equal(p.getMaterial(), material);
        saved += index.getCount() - p.getIndices().getCount();
        if (suffix && /^LOD[012]_(MOTION_HULL_CORE_)?(Hull|Mechanical|MechanicalDark|Armor|Livery|Warning)$/.test(name)) continue;
        assert.equal(p.getIndices(), index, name);
        p.listAttributes().forEach((a, i) => assert.equal(a, attrs[i], name));
      }
      assert.ok(suffix ? saved > 0 : saved === 0, file + suffix);
    }
  }
});
