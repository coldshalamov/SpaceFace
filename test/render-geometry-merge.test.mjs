// W1-GEOM-MERGE: every runtime and load-time geometry merge in src/render goes through
// mergeCompatibleGeometries, which checks attribute layouts before calling Three's
// mergeGeometries — so a wreck merge can never print the `make sure "uv" attribute exists`
// console error again, and a missing uv is filled zeroed instead of failing the merge.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeCompatibleGeometries } from '../src/render/geometryMerge.js';

function quad({ withUv = true, normalItemSize = 3, indexed = true } = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0,
  ], 3));
  const normals = normalItemSize === 3
    ? [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]
    : [0, 1, 0, 1, 0, 1, 1, 1];
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, normalItemSize));
  if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  if (indexed) g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

test('compatible indexed quads merge with the right vertex and index count', () => {
  const a = quad(), b = quad();
  const merged = mergeCompatibleGeometries([a, b]);
  assert.ok(merged, 'merge should succeed for matching layouts');
  assert.equal(merged.getAttribute('position').count, 8);
  assert.equal(merged.index.count, 12);
});

test('a geometry without uv merges beside one with uv: zero-filled uv, no console error', () => {
  const a = quad(), b = quad({ withUv: false });
  const stub = [];
  const originalError = console.error;
  console.error = (...args) => stub.push(args.join(' '));
  let merged;
  try {
    merged = mergeCompatibleGeometries([a, b]);
  } finally {
    console.error = originalError;
  }
  assert.equal(stub.length, 0, `console.error must stay silent, saw: ${stub.join(' | ')}`);
  assert.ok(merged, 'merge should succeed when the only gap is a missing uv');
  assert.equal(merged.getAttribute('position').count, 8);
  const uv = merged.getAttribute('uv');
  assert.ok(uv, 'merged geometry carries a uv attribute');
  assert.equal(uv.itemSize, 2);
  assert.equal(uv.count, 8);
  // The input that lacked uv gets zero-filled uv; the input that had it keeps its values.
  assert.deepEqual([...uv.array.slice(0, 8)], [0, 0, 1, 0, 1, 1, 0, 1]);
  assert.deepEqual([...uv.array.slice(8, 16)], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('a mismatched normal itemSize returns null and never reaches Three', () => {
  const a = quad(), b = quad({ normalItemSize: 2 });
  const stub = [];
  const originalError = console.error;
  console.error = (...args) => stub.push(args.join(' '));
  let merged;
  try {
    merged = mergeCompatibleGeometries([a, b]);
  } finally {
    console.error = originalError;
  }
  console.error = originalError;
  assert.equal(merged, null);
  assert.equal(stub.length, 0, `console.error must stay silent, saw: ${stub.join(' | ')}`);
});

test('mixed index presence and any other missing attribute return null without calling Three', () => {
  const stub = [];
  const originalError = console.error;
  console.error = (...args) => stub.push(args.join(' '));
  try {
    assert.equal(mergeCompatibleGeometries([quad(), quad({ indexed: false })]), null);
    // colour present on one piece only: not a uv-shaped gap, clean null
    const withColor = quad();
    withColor.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
    assert.equal(mergeCompatibleGeometries([withColor, quad()]), null);
    assert.equal(mergeCompatibleGeometries([]), null);
  } finally {
    console.error = originalError;
  }
  assert.equal(stub.length, 0, `console.error must stay silent, saw: ${stub.join(' | ')}`);
});

test('useGroups still produces one group per input, like the direct Three call did', () => {
  const merged = mergeCompatibleGeometries([quad(), quad()], { useGroups: true });
  assert.ok(merged);
  assert.equal(merged.groups.length, 2);
});
