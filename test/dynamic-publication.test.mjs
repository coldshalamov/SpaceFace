import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BoxGeometry, BufferAttribute, Color, DataTexture, FloatType, Group, InstancedMesh,
  Matrix4, MeshBasicMaterial, OrthographicCamera, RGBAFormat,
} from 'three';
import { createBufferPublisher, createRowPublisher } from '../src/render/dynamicBufferRanges.js';
import { createStaticWorldCells } from '../src/render/staticWorldCells.js';

function ack(store) {
  store.clearUpdateRanges();
  if (store.isDataTexture) store.onUpdate(store);
  else store.onUploadCallback();
}

function covered(store, offset) {
  return store.updateRanges.some(({start, count}) => start <= offset && offset < start + count);
}

test('two cameras leave disjoint decoration edits pending, with independent pose and colour runs', () => {
  const root = new Group();
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 68);
  root.add(mesh);
  let row = 0;
  const add = (x, z, red) => {
    mesh.setMatrixAt(row, new Matrix4().makeTranslation(x, 0, z));
    mesh.setColorAt(row++, new Color(red, 0, 0));
  };
  // Each camera sees one of each pair, with the same 62 intervening rows.
  // A horizontal pan swaps slots 0 and 64. A vertical pan swaps only 32.
  for (let i = 0; i <= 64; i++) {
    if (i === 0 || i === 64) {
      add(-270, 0, 0);
      add(270, 0, 1);
    } else if (i === 32) {
      add(0, -270, 1);
      add(0, 270, 1);
    } else add(0, 0, 0);
  }
  const cells = createStaticWorldCells(root, [mesh]);
  function view(x, z) {
    const camera = new OrthographicCamera(-180, 180, 180, -180, 1, 600);
    camera.position.set(x, 300, z);
    camera.up.set(0, 0, -1);
    camera.lookAt(x, 0, z);
    return camera;
  }
  const { instanceMatrix: poses, instanceColor: colors } = mesh;
  cells.publish(view(-180, -180));
  assert.equal(mesh.count, 65);
  ack(poses);
  ack(colors);

  cells.publish(view(180, -180));
  assert.equal(poses.updateRanges.length, 2);
  assert.equal(colors.updateRanges.length, 2);
  const colorVersion = colors.version;
  const second = view(180, 180);
  cells.publish(second);
  assert.equal(poses.updateRanges.length, 3);
  assert.equal(colors.version, colorVersion, 'same paint on the replacement row');
  for (const slot of [0, 64]) {
    assert.ok(covered(poses, slot * 16 + 12));
    assert.ok(covered(colors, slot * 3));
  }
  assert.ok(covered(poses, 32 * 16 + 14));
  assert.ok(!covered(poses, 16 * 16) && !covered(colors, 32 * 3));
  ack(poses);
  ack(colors);

  const poseVersion = poses.version;
  const bake = palette => { palette[3 + 1] = palette[67 * 3 + 1] = 1; };
  cells.refreshColors(mesh, bake);
  assert.equal(colors.updateRanges.length, 2);
  assert.ok(covered(colors, 1) && covered(colors, 64 * 3 + 1));
  const bakedVersion = colors.version;
  ack(colors);
  cells.refreshColors(mesh, bake);
  cells.publish(second);
  assert.equal(poses.version, poseVersion);
  assert.equal(colors.version, bakedVersion);
  assert.deepEqual(poses.updateRanges, []);
  assert.deepEqual(colors.updateRanges, []);
});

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

test('bounded ranges bridge pending neighbours and fall back by backing type on overflow', () => {
  const attr = new BufferAttribute(new Float32Array(2048), 1);
  const publish = createBufferPublisher(attr);
  publish(0, 2048);
  ack(attr);
  for (const index of [900, 200, 100, 150]) {
    attr.array[index] = 1;
    publish(index, 1);
  }
  assert.deepEqual(attr.updateRanges, [{ start: 100, count: 101 }, { start: 900, count: 1 }]);
  ack(attr);
  const texture = new DataTexture(new Float32Array(32 * 9 * 4), 32, 9, RGBAFormat, FloatType);
  const publishTexture = createBufferPublisher(texture);
  publishTexture(0, 32 * 9);
  ack(texture);
  for (let row = 0; row < 9; row++) {
    attr.array[32 + row * 128] = 2;
    texture.image.data[row * 128] = 2;
  }
  assert.equal(publish(0, 2048), 1025 * 4);
  assert.deepEqual(attr.updateRanges, [{ start: 32, count: 1025 }]);
  assert.equal(publishTexture(0, 32 * 9), texture.image.data.byteLength);
  assert.deepEqual(texture.updateRanges, [], 'overflow requests a complete image, never a cross-row range');
});

test('sparse crowd overflow skips the untouched middle on both matrix carriers', () => {
  for (const store of [new BufferAttribute(new Float32Array(2048 * 16), 16),
    new DataTexture(new Float32Array(2048 * 16), 128, 64, RGBAFormat, FloatType)]) {
    const poses = createRowPublisher(store, 16);
    poses.mark(0, 2048);
    poses.flush();
    ack(store);
    // Hold back the first draw. The ninth edit lands in the middle of the earlier eight.
    for (const slot of [921, 1, 909, 897, 13, 19, 915, 7]) poses.mark(slot);
    poses.flush();
    poses.mark(903);
    poses.flush();
    assert.deepEqual(store.updateRanges, [
      { start: 16, count: 19 * 16 },
      { start: 897 * 16, count: 25 * 16 },
    ]);
    ack(store);
    poses.mark(2, 9);
    poses.flush();
    assert.deepEqual(store.updateRanges, [{ start: 32, count: 9 * 16 }]);
  }
});

test('crowd rows retain pending changes across culling and coalesce sequential writes', () => {
  const poses = new BufferAttribute(new Float32Array(128 * 16), 16);
  const rows = createRowPublisher(poses);
  rows.mark(2);
  rows.mark(3);
  rows.flush();
  const version = poses.version;
  rows.flush();
  assert.equal(poses.version, version, 'clean frame');
  rows.mark(64, 3);
  rows.flush();
  assert.equal(poses.version, version + 1);
  assert.deepEqual(poses.updateRanges, [{ start: 32, count: 32 }, { start: 1024, count: 48 }]);
  ack(poses);
  assert.deepEqual(poses.updateRanges, []);

  const texture = new DataTexture(new Float32Array(8 * 12 * 4), 8, 12, RGBAFormat, FloatType);
  const matrix = createRowPublisher(texture, 16);
  matrix.mark(0);
  matrix.flush();
  assert.deepEqual(texture.updateRanges, [], 'initial allocation');
  ack(texture);
  matrix.mark(1, 2);
  matrix.flush();
  assert.deepEqual(texture.updateRanges, [{ start: 16, count: 16 }, { start: 32, count: 16 }]);
  matrix.mark(4, 16);
  matrix.flush();
  matrix.mark(0);
  matrix.flush();
  assert.deepEqual(texture.updateRanges, [], 'complete fallback survives a refused draw');
  ack(texture);
  matrix.mark(3);
  matrix.flush();
  assert.deepEqual(texture.updateRanges, [{ start: 48, count: 16 }]);
});

test('crowd palette and pose runs cross eight scanlines without publishing the reserved tail', () => {
  for (const [width, stride] of [[5, 20], [16, 16]]) {
    const texture = new DataTexture(new Float32Array(width * 64 * 4), width, 64, RGBAFormat, FloatType);
    const rows = createRowPublisher(texture, stride);
    ack(texture);
    const perLine = width * 4 / stride;
    for (let seat = 3 * perLine; seat < 17 * perLine; seat++) rows.mark(seat);
    rows.flush();
    assert.equal(texture.updateRanges.length, 14);
    for (let i = 0; i < 14; i++) {
      assert.deepEqual(texture.updateRanges[i], { start: (3 + i) * width * 4, count: width * 4 });
    }
    // No draw acknowledged this change. Overlapping and earlier edits must
    // merge with the pending run, without uploading all 64 reserved lines.
    rows.mark(perLine);
    rows.mark(15 * perLine, 3 * perLine);
    rows.flush();
    assert.equal(texture.updateRanges.length, 16);
    assert.ok(covered(texture, width * 4));
    assert.ok(covered(texture, 18 * width * 4 - 1));
    assert.ok(!covered(texture, 18 * width * 4));
    ack(texture);
    rows.mark(37 * perLine);
    rows.flush();
    assert.deepEqual(texture.updateRanges, [{ start: 37 * width * 4, count: stride }]);
  }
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
