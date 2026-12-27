import assert from 'node:assert/strict';
import test from 'node:test';
import { Document } from '@gltf-transform/core';
import { bakePlacePanels, refitPlacePanels } from '../scripts/lib/refitPlacePanels.mjs';

const GATE = 'SF_PLACE_GATE_JUMP_RING';

function fixture() {
  const doc = new Document();
  const buf = doc.createBuffer();
  const accessor = (type, array, norm = false) => doc.createAccessor().setType(type)
    .setBuffer(buf).setArray(array).setNormalized(norm);
  const p = accessor('VEC3', new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32000, 0, 0, 0, 0]), true);
  // First corner retained the bevel normal. Second tangent is parallel to
  // the repaired face normal. Third is gentle shading. Last is unreferenced.
  const n = accessor('VEC3', new Int8Array([90, 0, 90, 127, 0, 0, 0, 6, 127, -127, 0, 0]), true);
  const t = accessor('VEC4', new Int8Array([90, 0, -90, -127, 0, 0, -127, 127, 127, 0, 0, 127, 0, 0, 127, 127]), true);
  const ix = accessor('SCALAR', new Uint16Array([0, 1, 2, 3, 3, 3]));
  const part = () => doc.createPrimitive().setIndices(ix).setAttribute('POSITION', p)
    .setAttribute('NORMAL', n).setAttribute('TANGENT', t);
  const attach = (name, mesh = doc.createMesh().addPrimitive(part())) => doc.createNode(name).setMesh(mesh);
  return { doc, n, t, ix, p, attach };
}

test('lod panel repair preserves hero accessors, near-correct faces, topology and tangent handedness', () => {
  const { doc, attach, n, t, ix, p } = fixture();
  const hero = attach('LOD0_Armor').getMesh().listPrimitives()[0];
  const part = attach('LOD1_Armor').getMesh().listPrimitives()[0];
  assert.equal(refitPlacePanels(doc, GATE), 2);
  assert.equal(part.getAttribute('POSITION'), p);
  assert.equal(part.getIndices(), ix);
  assert.equal(hero.getAttribute('NORMAL'), n);
  assert.equal(hero.getAttribute('TANGENT'), t);
  assert.deepEqual(Array.from(n.getArray().slice(0, 3)), [90, 0, 90]);
  assert.deepEqual(Array.from(t.getArray().slice(0, 4)), [90, 0, -90, -127]);
  const normal = part.getAttribute('NORMAL'), tangent = part.getAttribute('TANGENT');
  assert.deepEqual(Array.from(normal.getArray()), [0, 0, 127, 0, 0, 127, 0, 6, 127, -127, 0, 0]);
  assert.deepEqual(Array.from(tangent.getArray().slice(0, 8)), [127, 0, 0, -127, 127, 0, 0, 127]);
  assert.equal(refitPlacePanels(doc, GATE), 0, 'idempotent');
});

test('other families, articulated parts, lenses and shared meshes retain their shading', () => {
  const { doc, attach } = fixture();
  const hero = attach('LOD0_Armor');
  attach('LOD1_Armor', hero.getMesh());
  for (const name of ['LOD2_CANOPY', 'LOD2_MOTION_GATE_TIP_5_Hull', 'LOD1_Beacon_Amber', 'LOD2_Lights_Cyan']) attach(name);
  assert.equal(refitPlacePanels(doc, GATE), 0);
  attach('LOD2_Hull_pale');
  assert.equal(refitPlacePanels(doc, 'SF_WHOLESHIP_ASHLINE_RIG'), 0);
  assert.equal(refitPlacePanels(doc, 'SF_PLACE_STATION_MILITARY'), 2);
});

test('a fixed overhang subtracts sky only from its own tier, without a separate shadow mesh', async () => {
  const { doc, attach } = fixture();
  const deck = attach('LOD1_Hull');
  const other = attach('LOD0_Hull');
  const movable = attach('LOD1_MOTION_GATE_TIP_1_Hull').setTranslation([0, 0, .2]);
  const occluder = attach('LOD1_Armor').setTranslation([-2, -2, .4]).setScale([9, 9, 1]);
  const lens = attach('LOD1_Lights_Cyan');
  const part = node => node.getMesh().listPrimitives()[0];
  const sky = node => part(node).getExtras().spacefaceCavity;
  part(deck).setExtras({ fitting: 'berth' });
  await bakePlacePanels(doc, GATE);
  assert.ok(sky(deck) && sky(deck) !== '00');
  assert.equal(sky(deck).length, 2, 'four vertex samples in two bytes');
  assert.equal(part(deck).getExtras().fitting, 'berth');
  assert.equal(sky(other), undefined);
  assert.equal(sky(movable), undefined);
  assert.equal(sky(lens), undefined);
  assert.equal(doc.getRoot().listMeshes().length, 5);
  assert.equal(part(occluder).getIndices(), part(deck).getIndices());
});

test('thin, widely spaced navigation lights keep their geometry but skip a redundant depth pass', async () => {
  const { doc, attach } = fixture();
  const trim = attach('LOD2_HOOK_NAV_PORT_1'), solid = attach('LOD0_Lights_Warm');
  const plate = attach('LOD1_Hull'), part = node => node.getMesh().listPrimitives()[0];
  trim.getMesh().setName(trim.getName());
  trim.setName('');
  doc.createNode('LOD2_HOOK_NAV_PORT_1').addChild(trim);
  const positions = part(trim).getAttribute('POSITION').clone().setArray(new Int16Array([
    -32767, 0, 0, -32700, 0, 0, -32767, 250, 0,
     32767, 0, 0,  32700, 0, 0,  32767, 250, 0,
  ]));
  const indices = part(trim).getIndices().clone().setArray(new Uint16Array([0, 1, 2, 3, 5, 4]));
  for (const node of [trim, plate]) {
    part(node).setAttribute('POSITION', positions).setIndices(indices).setExtras({ original: 7 })
      .setAttribute('NORMAL', null).setAttribute('TANGENT', null);
  }
  await bakePlacePanels(doc, GATE);
  assert.deepEqual(part(trim).getExtras(), { original: 7, spacefaceSparseTrim: true });
  assert.equal(part(plate).getExtras().spacefaceSparseTrim, undefined);
  assert.equal(part(solid).getExtras().spacefaceSparseTrim, undefined);
  assert.equal(part(trim).getIndices(), indices);
  assert.equal(part(trim).getAttribute('POSITION'), positions);
});
