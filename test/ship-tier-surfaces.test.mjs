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

test('Swarm retains markings on each articulated vane and both Lode finishes at lower cost', async () => {
  for (const file of ['swarm_warden', 'swarm_anchor', 'swarm_jackal', 'ashline_lode', 'ashline_lode_vael']) {
    const doc = await read(file), root = doc.getRoot();
    const nodes = new Map(root.listNodes().map(node => [node.getName(), node]));
    const parts = root.listNodes().flatMap(n => (n.getMesh()?.listPrimitives() || []).map(p => ({
      n, parent: n.getParentNode(), matrix: n.getWorldMatrix(), p, material: p.getMaterial(),
      index: p.getIndices(), attrs: p.listAttributes(),
    })));
    await fitShipDistancePanels(doc, root.getDefaultScene().getExtras().spacefaceAsset.assetId);
    assert.equal(root.listNodes().length, nodes.size);
    const saved = [0, 0, 0];
    const fixed = {
      swarm_anchor: ['Armor', 'Mechanical', 'MechanicalDark', 'Beacon_Amber'],
      swarm_jackal: ['Armor', 'Mechanical', 'MechanicalDark'],
      swarm_warden: ['Hull', 'Armor', 'MechanicalDark'],
    }[file];
    for (const { n, parent, matrix, p, material, index, attrs } of parts) {
      const name = n.getName();
      assert.equal(n.getParentNode(), parent, name);
      assert.deepEqual(n.getWorldMatrix(), matrix, name);
      assert.equal(p.getMaterial(), material, name);
      assert.equal(n.getMesh().listPrimitives().length, 1, name);
      if (/^LOD[12]_/.test(name) && !name.includes('HOOK_')) {
        saved[Number(name[3])] += index.getCount() - p.getIndices().getCount();
      } else if (name.startsWith('LOD0_') && fixed?.includes(name.slice(5))) {
        saved[0] += index.getCount() - p.getIndices().getCount();
        assert.ok(p.getIndices().getCount() >= index.getCount(), name);
      } else {
        assert.equal(p.getIndices(), index, name);
        p.listAttributes().forEach((a, i) => assert.equal(a, attrs[i], name));
      }
    }
    if (fixed) {
      assert.ok(-saved[0] > 0 && -saved[0] <= 700 * 3, file + ' near fitting budget');
      for (const level of [0, 1, 2]) {
        const at = part => overhead(nodes.get('LOD' + level + '_' + part));
        if (file === 'swarm_anchor') {
          const lamp = at('Beacon_Amber');
          assert.ok(lamp(-.4, 0)?.y > 1.6);
          assert.equal(lamp(-.4, 1.1), null, 'aperture leaves a dark rim');
          assert.ok(at('MechanicalDark')(-.4, 1.1)?.y > 1.57);
        }
        for (const sign of [-1, 1]) {
          if (file === 'swarm_jackal') assert.ok(at('Armor')(1, 3.18 * sign)?.y > 1.05);
          if (file === 'swarm_warden') assert.ok(at('Armor')(-.1, .89 * sign)?.y > 1.29);
        }
      }
    }
    for (const level of [1, 2]) {
      const prefix = 'LOD' + level + '_';
      assert.ok(saved[level] > 0, file + ' ' + prefix);
      if (file === 'swarm_jackal') continue;
      if (file.startsWith('ashline_lode')) {
        const ram = overhead(nodes.get(prefix + 'MOTION_HULL_CORE_Hull'));
        for (const z of [-.35, .35]) for (const x of [6.2, 7.6, 9]) {
          const band = ram(x - .62 * Math.abs(z), z);
          assert.equal(Math.round(255 * band.red), file.endsWith('vael') ? 16 : 255);
          assert.ok(ram(x - .75, z)?.red < .025, 'bare steel between chevrons');
        }
        continue;
      }
      const warden = file === 'swarm_warden';
      if (warden) assert.ok(overhead(nodes.get(prefix + 'Livery'))(2, 0)?.y > 1.22);
      else assert.ok(overhead(nodes.get(prefix + 'MOTION_ANCHOR_VANE_FORE_Lights_Cyan'))(5.6, .45)?.y > .77);
      for (const side of [-1, 1]) {
        const vane = prefix + (warden ? 'MOTION_WARDEN_SHIELD_' : 'MOTION_ANCHOR_VANE_')
          + (side < 0 ? 'PORT_' : 'STARBOARD_');
        const paint = overhead(nodes.get(vane + 'Lights_Cyan') || nodes.get(vane + 'Armor'));
        const x = warden ? .36 : -5.6, z = side * (warden ? 4.5 : 3);
        assert.ok(Math.abs(paint(x, z)?.y - (warden ? .55 : .67)) < .01, vane);
        assert.equal(paint(x + .24, z), null, 'no broad light shards');
        assert.equal(overhead(nodes.get(vane + 'Hull'))(x, z), null, 'no overlapping deck');
      }
    }
  }
});

test('working hulls retain their fittings and keep changes off the drives and articulated pieces', async () => {
  const samples = [
    ['mothlight', 'BrushedMetal', -2, 7, 1.69],
    ['kilnback', 'Mechanical', -4.35, 4.95, 3.38],
    ['red_kite', 'MechanicalDark', 1, -3.06, .935],
    ['towline_odo', 'Hull', 2.22, .99, 2.73],
    ['towline_kit', 'Hull', -5.16, -.85, 2.11],
    ['towline_mara', 'Hull', 4.1, -7.1, 1.72],
  ];
  for (const [name, part, x, z, min] of samples) for (const tier of [0, 1, 2]) {
    const file = name + (tier ? '_lod' + tier : '');
    const doc = await read(file), root = doc.getRoot();
    const nodes = root.listNodes(), materials = root.listMaterials();
    const rigid = nodes.filter(n => /HOOK|SOCKET|MOTION/.test(n.getName())).map(node => ({
      node, transform: node.getWorldMatrix(), parent: node.getParentNode(),
      geometry: node.getMesh()?.listPrimitives().map(p => [p.getIndices(), ...p.listAttributes()]),
    }));
    await fitShipDistancePanels(doc, root.getDefaultScene().getExtras().spacefaceAsset.assetId);
    assert.equal(root.listNodes().length, nodes.length);
    assert.equal(root.listMaterials().length, materials.length);
    for (const { node, transform, parent, geometry } of rigid) {
      assert.deepEqual(node.getWorldMatrix(), transform, node.getName());
      assert.equal(node.getParentNode(), parent);
      geometry?.forEach((before, i) => {
        const p = node.getMesh().listPrimitives()[i];
        [p.getIndices(), ...p.listAttributes()].forEach((attr, j) => assert.equal(attr, before[j], file));
      });
    }
    const key = name === 'kilnback' && tier === 1 ? 'Armor' : part;
    const top = overhead(nodes.find(n => n.getName() === 'LOD' + tier + '_' + key))(x, z);
    assert.ok(top?.y > min, file + ' missing ' + key + ' at ' + [x, z] + ', height ' + top?.y);
  }
});

test('the recorder refit leaves the moving organs, actual status notches and tow sockets intact', async () => {
  for (const name of ['borrowed_voice_a', 'borrowed_voice_b', 'borrowed_voice_c', 'thimble_recorder']) {
    const doc = await read(name), root = doc.getRoot(), nodes = root.listNodes();
    const parts = nodes.filter(n => /MOTION_|SOCKET_|Lights_Cyan/.test(n.getName())).map(node => ({
      node, matrix: node.getWorldMatrix(), p: node.getMesh()?.listPrimitives()[0],
    })).map(part => ({ ...part, pos: part.p?.getAttribute('POSITION') }));
    const shell = nodes.find(n => n.getName() === (name.startsWith('thimble') ? 'LOD0_MechanicalDark' : 'LOD0_Hull'));
    const [skin] = shell.getMesh().listPrimitives(), before = skin.getAttribute('POSITION');
    await fitShipDistancePanels(doc, root.getDefaultScene().getExtras().spacefaceAsset.assetId);
    assert.equal(root.listNodes().length, nodes.length);
    assert.notEqual(skin.getAttribute('POSITION'), before);
    assert.ok(parts.some(({ pos }) => pos));
    for (const { node, matrix, p, pos } of parts) {
      assert.deepEqual(node.getWorldMatrix(), matrix, node.getName());
      assert.equal(p?.getAttribute('POSITION'), pos, node.getName());
    }
    for (const attr of skin.listAttributes()) {
      assert.equal(attr.getCount(), skin.getAttribute('POSITION').getCount());
      assert.ok(attr.getArray().every(Number.isFinite));
    }
  }
});

test('both Warden pump outlets open onto the stern and retain their authored hook at all three distances', async () => {
  for (const suffix of ['', '_lod1', '_lod2']) {
    const doc = await read('manifold_warden' + suffix), root = doc.getRoot();
    const nodes = root.listNodes();
    const drive = nodes.find(n => n.getName() === 'LOD0_HOOK_DRIVE_CORE');
    const before = drive.getMesh().listPrimitives()[0].getAttribute('POSITION');
    const rings = nodes.find(n => n.getName() === 'LOD0_Beacon_Amber').getMesh().listPrimitives()[0];
    const ringIndex = rings.getIndices();
    await fitShipDistancePanels(doc, 'SF_WHOLESHIP_MANIFOLD_WARDEN');
    assert.equal(drive.getMesh().listPrimitives()[0].getAttribute('POSITION'), before);
    assert.equal(rings.getIndices(), ringIndex);
    const rays = [-5.4, 5.4].map(z => new Ray(new Vector3(-45, -2.8, z), new Vector3(1, 0, 0)));
    const front = [Infinity, Infinity], names = [];
    const hit = new Vector3();
    for (const node of nodes) {
      if (!node.getName().startsWith('LOD0_') || !node.getMesh()) continue;
      const world = new Matrix4().fromArray(node.getWorldMatrix());
      for (const p of node.getMesh().listPrimitives()) {
        const pos = p.getAttribute('POSITION'), index = p.getIndices().getArray();
        const points = Array.from({ length: pos.getCount() }, (_, i) =>
          new Vector3().fromArray(pos.getElement(i, [])).applyMatrix4(world));
        for (let i = 0; i < index.length; i += 3) {
          for (let j = 0; j < rays.length; j++) {
            if (rays[j].intersectTriangle(points[index[i]], points[index[i + 1]], points[index[i + 2]], false, hit)
                && hit.x < front[j]) {
              front[j] = hit.x;
              names[j] = node.getName();
            }
          }
        }
      }
    }
    assert.deepEqual(names, [drive.getName(), drive.getName()], suffix);
  }
});
