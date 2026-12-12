import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Float32BufferAttribute } from 'three';
import { bindFoundryStaticGeometry, createFoundryStaticIndexPrefix } from '../src/render/arenaSets/foundryStaticIndexPrefix.js';

function indexedGeometry(indices, IndexArray = Uint16Array) {
  const geometry = new BufferGeometry();
  const positions = new Float32Array((Math.max(...indices) + 1) * 3);
  positions[positions.length - 3] = 80;
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(new IndexArray(indices), 1));
  return geometry;
}

function drawnIndices(geometry) {
  const { start, count } = geometry.drawRange;
  return [...geometry.index.array.subarray(start, start + count)];
}

test('the hall pack can feed two cameras without sharing visibility, GPU handles or the mutable prefix', () => {
  const indices = [0, 1, 2, 3, 4, 5, 5, 6, 3, 7, 8, 9];
  const product = indexedGeometry(indices);
  product.computeBoundingBox();
  product.computeBoundingSphere();
  const first = bindFoundryStaticGeometry(product);
  const second = bindFoundryStaticGeometry(product);
  assert.equal(first.attributes.position.array, second.attributes.position.array);
  assert.notEqual(first.attributes.position, second.attributes.position);
  assert.notEqual(first.index.array.buffer, second.index.array.buffer);
  const counts = [3, 0, 6, 0, 0, 0, 0, 3];
  const a = createFoundryStaticIndexPrefix(first, counts, product.index.array);
  const b = createFoundryStaticIndexPrefix(second, counts, product.index.array);
  a.applyMask(0b10000001);
  b.applyMask(0b00000100);
  assert.deepEqual(drawnIndices(first), [0, 1, 2, 7, 8, 9]);
  assert.deepEqual(drawnIndices(second), [3, 4, 5, 5, 6, 3]);
  assert.deepEqual([...product.index.array], indices);
  assert.throws(() => createFoundryStaticIndexPrefix(first, counts, first.index.array), /separate complete index/);
});

test('noncontiguous sectors keep one material index and retain the all-sector bounds', () => {
  const canonical = [0, 1, 2, 3, 4, 5, 5, 6, 3, 7, 8, 9];
  const geometry = indexedGeometry(canonical);
  const index = geometry.index;
  const array = index.array;
  geometry.computeBoundingSphere();
  const sphere = geometry.boundingSphere;
  const originalSphere = sphere.clone();
  const prefix = createFoundryStaticIndexPrefix(geometry, [3, 0, 6, 0, 0, 0, 0, 3]);

  assert.equal(index.usage, DynamicDrawUsage);
  assert.equal(prefix.applyMask(0xff), false);
  assert.deepEqual(drawnIndices(geometry), canonical);
  assert.equal(index.version, 0);

  assert.equal(prefix.applyMask(0b10000001), true);
  assert.deepEqual(drawnIndices(geometry), [0, 1, 2, 7, 8, 9]);
  assert.deepEqual(index.updateRanges, [{ start: 3, count: 3 }]);
  assert.equal(index.version, 1);
  index.clearUpdateRanges();

  assert.equal(prefix.applyMask(0b10000011), false, 'an unpopulated sector changes no indices or range');
  assert.equal(prefix.applyMask(0b00000001), true);
  assert.deepEqual(geometry.drawRange, { start: 0, count: 3 });
  assert.equal(prefix.applyMask(0), true);
  assert.deepEqual(geometry.drawRange, { start: 0, count: 0 });
  assert.equal(prefix.applyMask(0), false);
  assert.equal(prefix.applyMask(0b10000001), true, 'the earlier bytes remain resident across shrinking');
  assert.deepEqual(drawnIndices(geometry), [0, 1, 2, 7, 8, 9]);
  assert.equal(index.version, 1);
  assert.deepEqual(index.updateRanges, []);

  assert.equal(prefix.applyMask(0xff), true);
  assert.deepEqual(drawnIndices(geometry), canonical);
  assert.deepEqual(index.updateRanges, [{ start: 3, count: 3 }]);
  assert.equal(index.version, 2);
  assert.equal(geometry.index, index);
  assert.equal(geometry.index.array, array);
  assert.equal(geometry.boundingSphere, sphere);
  assert.ok(sphere.equals(originalSphere));
});

test('multiple masks before upload retain a single dirty span and full-width indices', () => {
  const canonical = [0, 1, 2, 3, 4, 5, 70000, 70001, 70002, 9, 10, 11];
  const geometry = indexedGeometry(canonical, Uint32Array);
  const prefix = createFoundryStaticIndexPrefix(geometry, [3, 3, 3, 3, 0, 0, 0, 0]);
  const index = geometry.index;

  assert.equal(prefix.applyMask(0b0110), true);
  assert.deepEqual(geometry.drawRange, { start: 3, count: 6 });
  assert.deepEqual(drawnIndices(geometry), [3, 4, 5, 70000, 70001, 70002]);
  assert.equal(index.version, 0, 'adjacent sectors just select the resident range');
  assert.deepEqual(index.updateRanges, []);

  assert.equal(prefix.applyMask(0b0101), true);
  assert.deepEqual(drawnIndices(geometry), [0, 1, 2, 70000, 70001, 70002]);
  const [range] = index.updateRanges;
  assert.deepEqual(range, { start: 3, count: 3 });

  assert.equal(prefix.applyMask(0b0100), true);
  assert.deepEqual(geometry.drawRange, { start: 3, count: 3 });
  assert.equal(index.version, 1, 'a compacted block still supports direct range selection');
  assert.equal(index.updateRanges[0], range, 'range-only selection retains the previous pending upload');
  assert.equal(prefix.applyMask(0b1010), true);
  assert.deepEqual(drawnIndices(geometry), [3, 4, 5, 9, 10, 11]);
  assert.equal(index.version, 2);
  assert.equal(index.updateRanges.length, 1);
  assert.equal(index.updateRanges[0], range);
  assert.deepEqual(range, { start: 0, count: 6 });

  index.clearUpdateRanges();
  assert.equal(prefix.applyMask(0b1111), true);
  assert.deepEqual(drawnIndices(geometry), canonical);
  assert.equal(index.version, 3);
  assert.equal(index.updateRanges[0], range);
  assert.deepEqual(range, { start: 0, count: 6 });
  assert.equal(geometry.boundingSphere.radius, 40);
});
