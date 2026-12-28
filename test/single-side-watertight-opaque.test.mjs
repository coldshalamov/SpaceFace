import test from 'node:test';
import assert from 'node:assert/strict';
import { Document } from '@gltf-transform/core';
import { singleSideWatertightOpaque } from '../scripts/lib/singleSideWatertightOpaque.mjs';
import { repairPartWinding } from '../scripts/lib/repairPartWinding.mjs';

const points = [[0,0,0], [1,0,0], [0,1,0], [0,0,1]];
const faces = [[0,2,1], [0,1,3], [0,3,2], [1,2,3]];
function fixture({ shells = [{}], name = 'Material_Hull', indexed = true } = {}) {
  const doc = new Document();
  const mat = doc.createMaterial(name).setDoubleSided(true);
  const buf = doc.createBuffer();
  const attr = (type, array) => doc.createAccessor().setBuffer(buf).setType(type).setArray(array);
  const positions = [], indices = [], normals = [], tangents = [], uv = [];
  for (const { scale = 1, origin = 0, reverse = [], omit = [] } of shells) {
    for (const [f, triangle] of faces.entries()) {
      if (omit.includes(f)) continue;
      const vs = reverse.includes(f) ? triangle.toReversed() : triangle;
      for (const v of vs) {
        indices.push(indices.length);
        positions.push(...points[v].map(x => origin + scale * x));
        normals.push(...[[0,0,-1], [0,-1,0], [-1,0,0], [1,1,1]][f].map(n => reverse.includes(f) ? -n : n));
        tangents.push(1,0,0,1);
        uv.push(f/4, v/4);
      }
    }
  }
  const prim = doc.createPrimitive().setMaterial(mat)
    .setAttribute('POSITION', attr('VEC3', Float32Array.from(positions)))
    .setAttribute('NORMAL', attr('VEC3', Float32Array.from(normals)))
    .setAttribute('TANGENT', attr('VEC4', Float32Array.from(tangents)))
    .setAttribute('TEXCOORD_0', attr('VEC2', Float32Array.from(uv)));
  if (indexed) prim.setIndices(attr('SCALAR', Uint16Array.from(indices)));
  doc.createMesh('Solid').addPrimitive(prim);
  return { doc, mat, prim };
}

test('front-side proof tolerates UV splits and translation, but checks every shell independently', () => {
  for (const indexed of [false,true]) {
    const large = {scale: 50};
    const small = {scale: .125, origin: 1048576};
    const good = fixture({shells: [large, small], indexed});
    assert.equal(singleSideWatertightOpaque({dryRun:true})(good.doc).flippedTriangles, 8);
    assert.equal(good.mat.getDoubleSided(), true);
    assert.equal(singleSideWatertightOpaque()(good.doc).flippedTriangles, 8);
    assert.equal(good.mat.getDoubleSided(), false);
    for (const bad of [{reverse:[0]}, {reverse:[0,1,2,3]}, {omit:[0]}]) {
      const {doc, mat} = fixture({shells: [large, {...small, ...bad}], indexed});
      assert.equal(singleSideWatertightOpaque()(doc).flippedTriangles, 0);
      assert.equal(mat.getDoubleSided(), true);
    }
  }
});

test('nonmanifold duplicates, actual cracks and a single open primitive veto a shared material', () => {
  const duplicate = fixture({shells: [{},{}]});
  const slit = fixture();
  slit.prim.getAttribute('POSITION').getArray()[0] = .000001;
  const shared = fixture();
  const open = shared.prim.clone();
  open.setIndices(open.getIndices().clone().setArray(new Uint16Array([0,1,2])));
  shared.doc.createMesh('Sheet').addPrimitive(open);
  for (const {doc, mat} of [duplicate, slit, shared]) {
    assert.equal(singleSideWatertightOpaque()(doc).flippedTriangles, 0);
    assert.equal(mat.getDoubleSided(), true);
  }
});

test('repair is scoped to reviewed rigid solids and leaves vents, glazing, cavities and skinning alone', () => {
  const reversed = {reverse:[0,1,2,3]};
  const arbitrary = fixture({shells:[{}, {...reversed, origin:.1, scale:.1}]});
  assert.equal(repairPartWinding(arbitrary.doc, 'unreviewed'), 0);
  assert.equal(repairPartWinding(arbitrary.doc, 'engine_industrial'), 0);
  assert.equal(singleSideWatertightOpaque()(arbitrary.doc).flippedTriangles, 0);
  const skin = fixture({shells:[reversed]});
  skin.prim.setAttribute('JOINTS_0',skin.prim.getAttribute('TANGENT'));
  for (const {doc} of [skin, fixture({shells:[{...reversed, omit:[1]}]}),
    fixture({name:'Material_Glass', shells:[reversed]})]) {
    assert.equal(repairPartWinding(doc, 'engine_industrial'), 0);
    assert.equal(singleSideWatertightOpaque()(doc).flippedTriangles, 0);
  }
});

test('correcting a cap retains its UV frame and leaves shared sibling buffers intact', () => {
  const {doc, prim} = fixture({shells:[{reverse:[0]}]});
  const oldIndex = prim.getIndices(), oldNormal = prim.getAttribute('NORMAL');
  const uv = prim.getAttribute('TEXCOORD_0'), position = prim.getAttribute('POSITION');
  assert.equal(repairPartWinding(doc, 'engine_industrial'), 1);
  assert.equal(repairPartWinding(doc, 'engine_industrial'), 0);
  assert.deepEqual([...oldIndex.getArray().slice(0,3)], [0,1,2]);
  assert.deepEqual([...prim.getIndices().getArray().slice(0,3)], [0,2,1]);
  assert.equal(oldNormal.getArray()[2], 1);
  assert.equal(prim.getAttribute('NORMAL').getArray()[2], -1);
  assert.equal(prim.getAttribute('TANGENT').getArray()[3], -1);
  assert.equal(prim.getAttribute('TANGENT').getArray()[15], 1);
  assert.equal(prim.getAttribute('POSITION'), position);
  assert.equal(prim.getAttribute('TEXCOORD_0'), uv);
  assert.equal(singleSideWatertightOpaque()(doc).flippedTriangles, 4);
});
