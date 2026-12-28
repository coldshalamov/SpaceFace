import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createVisualFactory, invalidateVisualFactoryCaches } from '../src/render/visualFactory.js';

test.afterEach(() => invalidateVisualFactoryCaches());

const payloads = {
  bomb_frag: 'FragPip', bomb_concussion: 'ConcussionPip', bomb_singularity: 'NeutronSlugPip',
  bomb_goo: 'TarburstPip', bomb_emp: 'StaticBombTip', bomb_thermite: 'ThermitePip',
  bomb_scrambler: 'HavocPip', bomb_anchor: 'BallastPip',
};

test('every drift bomb shares its castings, with independent live fuses and moving hardware', () => {
  const factory = createVisualFactory();
  const geometries = new Set();
  let draws = 0, triangles = 0;
  for (const [bombId, name] of Object.entries(payloads)) {
    const e = { type: 'bomb', id: 31, data: { bombId, visualRadius: 2, armed: false } };
    const a = factory.build(e), b = factory.build({ ...e, id: 32 });
    assert.equal(a.scale.x, 2);
    assert.equal(a.userData.payloadId, bombId);
    for (const mesh of a.children) {
      const twin = b.getObjectByName(mesh.name);
      assert.equal(mesh.geometry, twin.geometry);
      assert.equal(mesh.material, twin.material);
      assert.equal(mesh.geometry.groups.length, 0);
      geometries.add(mesh.geometry);
      draws++;
      triangles += mesh.geometry.index.count / 3;
    }
    const pip = a.getObjectByName(name), dim = pip.material;
    a.userData.updateRuntimeState({ data: { armed: true } }, 500);
    assert.equal(pip.material.name, 'BombPipArmed_' + bombId);
    assert.equal(pip.scale.x, 1.18);
    assert.equal(b.getObjectByName(name).material, dim);
    if (bombId === 'bomb_goo') assert.notEqual(a.getObjectByName('TarburstBladder').scale.x, 1.15);
    if (bombId === 'bomb_singularity') {
      assert.equal(a.getObjectByName('NeutronSlugGyroA').rotation.z, 1.55);
      assert.equal(a.getObjectByName('NeutronSlugGyroB').rotation.x, Math.PI / 2 + 1.1);
    }
    a.userData.updateRuntimeState(e, 1000);
    assert.equal(pip.material, dim);
    assert.equal(pip.scale.x, 1);
  }
  assert.ok(draws <= 26);
  assert.ok(triangles <= 4100);
  const v = [new Vector3(), new Vector3(), new Vector3()], n = new Vector3();
  let bytes = 0;
  for (const g of geometries) {
    const { position, normal } = g.attributes;
    bytes += g.index.array.byteLength;
    for (const attribute of Object.values(g.attributes)) bytes += attribute.array.byteLength;
    for (let i = 0; i < g.index.count; i += 3) {
      for (let j = 0; j < 3; j++) v[j].fromBufferAttribute(position, g.index.getX(i + j));
      n.fromBufferAttribute(normal, g.index.getX(i));
      assert.ok(v[1].sub(v[0]).cross(v[2].sub(v[0])).dot(n) > 0, 'nondegenerate outward triangle');
    }
  }
  assert.ok(bytes <= 82744, 'packed bomb set fits the previous shared geometry allocation');
});

test('snare anchors keep square and diamond poses, a shared chassis and distinct live rails', () => {
  const factory = createVisualFactory();
  const end = endpoint => factory.build({ type: 'masslineSnareAnchor', id: endpoint, radius: 3, data: { endpoint } });
  const a = end('A'), b = end('B');
  assert.equal(a.rotation.y, 0);
  assert.equal(b.rotation.y, Math.PI / 4);
  assert.equal(a.children.length, 2);
  assert.equal(b.children.length, 2);
  assert.equal(a.children[0].geometry, b.children[0].geometry);
  assert.equal(a.children[1].geometry, b.children[1].geometry);
  assert.equal(a.children[1].material.emissive.getHex(), 0x7de0ff);
  assert.equal(b.children[1].material.emissive.getHex(), 0xffb45f);
  assert.equal(b.scale.x, 3);
});
