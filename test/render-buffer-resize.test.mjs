import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import {
  createPackageDetachManifest, dropPackageDetachManifest, isPackageGeometryDetached,
  rehydrateDetachedGeometries,
} from '../src/render/packageCpuDetach.js';
import { prepareStartupGeometryResidency } from '../src/render/residencyManager.js';
import { createInstanceLayer } from '../src/render/instanceLayer/instanceLayer.js';

// Run the game's upload, version and disposal paths. Only the GL driver is fake.
const vendor = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
function webgl(name) {
  const start = vendor.indexOf(`function ${name}(`);
  return new Function(`return ${vendor.slice(start, vendor.indexOf('\n}\n', start) + 2)}`)();
}

function fixture(t) {
  const gl = {
    ARRAY_BUFFER: 0x8892, FLOAT: 0x1406, STATIC_DRAW: THREE.StaticDrawUsage,
    createBuffer: () => ({}), deleteBuffer(buffer) { buffer.deleted = true; },
    bindBuffer() {}, bufferData() {}, bufferSubData() {},
  };
  const info = { render: { frame: 0 }, memory: { geometries: 0 }, spacefaceSubmission() {} };
  const listeners = { geometries: new Set(), instancedMeshes: new Set() };
  const bindings = { reset() {}, releaseStatesOfGeometry() {}, releaseStatesOfObject() {} };
  const attributes = webgl('WebGLAttributes')(gl, info);
  const geometries = webgl('WebGLGeometries')(gl, attributes, info, bindings, listeners);
  const objects = webgl('WebGLObjects')(gl, geometries, attributes, bindings, info, listeners);
  const renderer = {
    initGeometryBuffers: objects.initBuffers,
    getRenderTarget() {}, setRenderTarget() {}, render() { assert.fail('expected direct upload'); },
  };
  function decode() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0], 3));
    const data = new THREE.InterleavedBuffer(new Float32Array([0,0,1,0,0, 0,0,1,1,0, 0,0,1,0,1]), 5);
    geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(data, 3, 0));
    geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(data, 2, 3));
    return geometry;
  }
  const geometry = decode();
  const contentHash = 'resize';
  const manifest = createPackageDetachManifest({ contentHash, resources: [geometry] },
    { redecode: decode, collectResources: donor => [donor] });
  t.after(() => dropPackageDetachManifest(contentHash, manifest));
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 2);
  return {
    mesh, geometry,
    upload: (paceQueue = async () => {}) => prepareStartupGeometryResidency(renderer, mesh,
      { yieldToMain: async () => {}, paceQueue }),
    refill: async () => assert.equal((await rehydrateDetachedGeometries([geometry])).geometries, 1),
    draw(object = mesh) {
      info.render.frame++;
      objects.update(object);
      return attributes.get(object.geometry.getAttribute('uv'));
    },
  };
}

test('a package refilled after an empty upload rebuilds the GPU buffer before flight', async t => {
  const { geometry, upload, refill, draw } = fixture(t);
  await upload();
  const initial = draw();
  assert.equal(initial.size, 60);
  assert.ok(isPackageGeometryDetached(geometry));
  geometry.dispose();
  const empty = draw();
  assert.equal(empty.size, 0);
  await refill();
  const live = draw();
  assert.equal(empty.buffer.deleted, true);
  assert.notEqual(live.buffer, empty.buffer);
  assert.equal(live.size, initial.size);
  assert.equal(geometry.attributes.normal.data, geometry.attributes.uv.data);
  assert.equal(geometry.attributes.uv.getY(2), 1);
});

test('a borrowed instance view releases an empty allocation even if the source never drew it', async t => {
  const { geometry, upload, refill, draw } = fixture(t);
  const layer = createInstanceLayer();
  layer.registerArchetype('hull', [{ geometry, material: new THREE.MeshStandardMaterial() }]);
  layer.freeze();
  t.after(() => layer.dispose());
  const view = layer.root.children[0];
  await upload();
  geometry.dispose();
  const empty = draw(view);
  assert.equal(empty.size, 0);
  await refill();
  assert.equal(draw(view).size, 60);
  assert.equal(empty.buffer.deleted, true);
  assert.equal(draw(view).buffer, draw().buffer);
});

test('an instance-only upload cannot retire a pending geometry refill', async t => {
  const { mesh, upload, refill, draw } = fixture(t);
  await upload();
  const initial = draw();
  mesh.instanceMatrix.needsUpdate = true;
  // The admission was planned against a resident mesh. Its package is re-decoded
  // while the instance matrices wait for their turn on the GPU queue.
  await upload(refill);
  const live = draw();
  assert.equal(live.buffer, initial.buffer);
  assert.equal(live.size, 60);
  assert.equal(live.version, mesh.geometry.attributes.uv.data.version);
});
