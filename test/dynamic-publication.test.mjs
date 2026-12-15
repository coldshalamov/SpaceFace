import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferAttribute, DataTexture, FloatType, RGBAFormat } from 'three';
import { createBufferPublisher } from '../src/render/dynamicBufferRanges.js';

function ack(store) {
  store.clearUpdateRanges();
  if (store.isDataTexture) store.onUpdate(store);
  else store.onUploadCallback();
}

function covered(store, offset) {
  return store.updateRanges.some(({start, count}) => start <= offset && offset < start + count);
}

test('distant writes stay disjoint across culling, then dense formation motion publishes once', () => {
  const data = new Float32Array(2048);
  const attr = new BufferAttribute(data, 4);
  const publish = createBufferPublisher(attr);
  assert.equal(publish(0, 512), data.byteLength);
  ack(attr);
  data[0] = data[1000] = 1;
  assert.equal(publish(0, 512), 8);
  assert.equal(attr.updateRanges.length, 2);
  const first = attr.version;
  assert.equal(publish(0, 512), 0);
  assert.equal(attr.version, first);
  data[500] = 2;
  publish(125, 1);
  for (const offset of [0, 500, 1000]) assert.ok(covered(attr, offset));
  assert.ok(!covered(attr, 900));
  ack(attr);
  assert.equal(publish(0, 512), 0);
  data.fill(3, 256, 1024);
  assert.equal(publish(64, 192), 768 * 4);
  assert.deepEqual(attr.updateRanges, [{ start: 256, count: 768 }]);
  ack(attr);
  assert.equal(publish(0, 512), 0);
});

test('matrix textures preserve unacknowledged rows and split a change at a scanline', () => {
  const data = new Float32Array(128 * 8 * 4);
  const texture = new DataTexture(data, 128, 8, RGBAFormat, FloatType);
  const publish = createBufferPublisher(texture, 16);
  publish(0, 256);
  ack(texture);
  data[513] = data[2051] = 1;
  assert.equal(publish(0, 256), 32);
  assert.equal(texture.updateRanges.length, 2);
  data.fill(3, 1008, 1040);
  const previous = texture.version;
  publish(63, 2);
  assert.ok(texture.version > previous, 'inline pose uniforms see a change even before a texture draw');
  for (const offset of [513, 1008, 1023, 1024, 1039, 2051]) assert.ok(covered(texture, offset));
  for (const {start, count} of texture.updateRanges) {
    assert.equal(start % 4, 0);
    assert.equal(count % 4, 0);
    assert.equal(Math.floor(start / 512), Math.floor((start + count - 1) / 512));
  }
  ack(texture);
  assert.equal(publish(0, 256), 0);
  texture.image = { width: 128, height: 8, data: data.slice() };
  assert.equal(publish(0, 1), data.byteLength);
  assert.equal(texture.updateRanges.length, 0, 'new storage requires a complete image');
  ack(texture);
  assert.equal(publish(0, 256), 0);
});
