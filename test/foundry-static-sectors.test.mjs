import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BoxGeometry, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Matrix4, Vector3,
} from 'three';
import { partitionFoundryStaticChunks } from '../src/render/arenaSets/foundryStaticSectors.js';

function chunk(name, geometry, x, z) {
  return { name, geometry, matrix: new Matrix4().makeTranslation(x, 0, z), material: {} };
}

test('Foundry static ownership is row-major with deterministic interior seams and apron clamps', () => {
  const geometry = new BoxGeometry(12, 6, 10);
  const westApron = chunk('west apron', geometry, -2710, -2250);
  const northInner = chunk('north inner', geometry, -1300, -1000);
  const northEastInner = chunk('north east inner', geometry, 0, -1000);
  const northEast = chunk('north east', geometry, 1300, -1000);
  const southWest = chunk('south west', geometry, -2600, 0);
  const southInner = chunk('south inner', geometry, -1300, 0);
  const southEastInner = chunk('south east inner', geometry, 0, 0);
  const southApron = chunk('south apron', geometry, 2950, 2250);
  const southEast = chunk('south east', geometry, 1300, 0);
  const source = [southApron, northInner, southEast, westApron, southWest, northEast,
    southEastInner, northEastInner, southInner];

  const { sectors, fallback } = partitionFoundryStaticChunks(source);
  assert.deepEqual(sectors.map(({ id, row, column, footprint }) => [id, row, column, footprint]), [
    [0, 0, 0, { minX: -2600, maxX: -1300, minZ: -2000, maxZ: 0 }],
    [1, 0, 1, { minX: -1300, maxX: 0, minZ: -2000, maxZ: 0 }],
    [2, 0, 2, { minX: 0, maxX: 1300, minZ: -2000, maxZ: 0 }],
    [3, 0, 3, { minX: 1300, maxX: 2600, minZ: -2000, maxZ: 0 }],
    [4, 1, 0, { minX: -2600, maxX: -1300, minZ: 0, maxZ: 2000 }],
    [5, 1, 1, { minX: -1300, maxX: 0, minZ: 0, maxZ: 2000 }],
    [6, 1, 2, { minX: 0, maxX: 1300, minZ: 0, maxZ: 2000 }],
    [7, 1, 3, { minX: 1300, maxX: 2600, minZ: 0, maxZ: 2000 }],
  ]);
  assert.deepEqual(sectors.map(sector => sector.chunks), [
    [westApron], [northInner], [northEastInner], [northEast],
    [southWest], [southInner], [southEastInner], [southApron, southEast],
  ]);
  assert.equal(sectors[7].chunks[0], southApron);
  assert.deepEqual(sectors[7].bounds.min.toArray(), [1294, -3, -5]);
  assert.deepEqual(sectors[7].bounds.max.toArray(), [2956, 3, 2255]);
  assert.deepEqual(fallback, []);
});

test('the transformed bounds choose ownership and keep cross-sector geometry intact', () => {
  const geometry = new BoxGeometry(40, 8, 100);
  const matrix = new Matrix4().makeRotationY(Math.PI / 2).scale(new Vector3(2, 3, 1));
  matrix.setPosition(-1300, 6, -10);
  const rotated = { name: 'rotated frame', geometry, matrix, material: {} };

  const offsetGeometry = new BufferGeometry();
  const positions = new InterleavedBuffer(new Float32Array([0, 80, -3, -4, 0, 100, 3, 4]), 4);
  offsetGeometry.setAttribute('position', new InterleavedBufferAttribute(positions, 3, 1));
  const offset = chunk('off-center part', offsetGeometry, -1350, -600);
  const { sectors } = partitionFoundryStaticChunks([offset, rotated]);

  assert.deepEqual(sectors[1].chunks, [offset, rotated]);
  assert.deepEqual(sectors[1].bounds.min.toArray(), [-1350, -6, -604]);
  assert.deepEqual(sectors[1].bounds.max.toArray(), [-1250, 18, 30]);
  assert.ok(sectors[0].bounds.isEmpty());
  assert.ok(sectors[5].bounds.isEmpty());
  assert.equal(geometry.boundingBox, null);
  assert.equal(offsetGeometry.boundingBox, null);
  assert.equal(rotated.matrix, matrix);
});

test('cached GPU-only bounds can route while unbounded chunks keep ordered fallback', () => {
  const bounded = new BoxGeometry(10, 10, 10);
  const unreadable = new BoxGeometry(10, 10, 10);
  bounded.computeBoundingBox();
  bounded.getAttribute('position').array = null;
  unreadable.getAttribute('position').array = null;
  const keep = chunk('bounded uploaded chunk', bounded, 2200, 1800);
  const firstFallback = chunk('uploaded without bounds', unreadable, 2200, 1800);
  const invalidMatrix = chunk('invalid transform', bounded, NaN, 1800);
  const { sectors, fallback } = partitionFoundryStaticChunks([firstFallback, keep, invalidMatrix]);

  assert.deepEqual(sectors[7].chunks, [keep]);
  assert.deepEqual(sectors[7].bounds.max.toArray(), [2205, 5, 1805]);
  assert.deepEqual(fallback, [firstFallback, invalidMatrix]);
  assert.deepEqual(bounded.boundingBox.max.toArray(), [5, 5, 5]);
});
