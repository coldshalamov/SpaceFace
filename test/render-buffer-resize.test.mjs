import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import {
  createPackageDetachManifest, dropPackageDetachManifest, isPackageGeometryDetached,
  presentedDetachRehydrateInFlight, rehydrateDetachedGeometries,
} from '../src/render/packageCpuDetach.js';
import { prepareStartupGeometryResidency } from '../src/render/residencyManager.js';
import { createCrowdRange } from '../src/render/instanceLayer/instanceLayer.js';
import { render } from '../src/render/renderer.js';
import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';

test('a packed hull range follows motion and tail removal in both cameras without releasing its rows', t => {
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(), finish = new THREE.MeshStandardMaterial();
  const range = createCrowdRange(scene, box, finish, 'Hull', {});
  t.after(() => { range.dispose(); finish.dispose(); box.dispose(); });
  assert.ok(range.reserve(2) >= 2);
  const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.PerspectiveCamera(60, 1, .1, 200).projectionMatrix);
  const right = new THREE.PerspectiveCamera(60, 1, .1, 200);
  right.position.x = 50;
  right.updateMatrixWorld();
  const side = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(right.projectionMatrix, right.matrixWorldInverse));
  function pose(i, x) {
    range.mesh.setMatrixAt(i, new THREE.Matrix4().setPosition(x, 0, -10));
    range.poses.mark(i);
  }
  pose(0, 50);
  pose(1, 52);
  range.publish(2, true);
  const { mesh } = range;
  assert.equal(mesh.frustumCulled, true);
  assert.equal(view.intersectsObject(mesh), false);
  assert.equal(side.intersectsObject(mesh), true);
  pose(1, 0);
  range.publish(2, true);
  assert.equal(view.intersectsObject(mesh), true);
  range.publish(1, true);
  assert.equal(view.intersectsObject(mesh), false);
  assert.equal(side.intersectsObject(mesh), true);
  range.publish(1, false);
  assert.equal(mesh.frustumCulled, false);
});

// Run the game's upload, version and disposal paths. Only the GL driver is fake.
const vendor = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
function webgl(name) {
  const start = vendor.indexOf(`function ${name}(`);
  return new Function(`return ${vendor.slice(start, vendor.indexOf('\n}\n', start) + 2)}`)();
}

test('retiring a part releases every geometry it used and leaves other VAOs live', () => {
  let made = 0;
  const dropped = [];
  const owner = webgl('WebGLBindingStates')({
    getParameter: () => 8, createVertexArray: () => ++made,
    bindVertexArray() {}, deleteVertexArray: id => dropped.push(id),
  }, {});
  const program = { id: 2, getActiveAttributeNames: () => [], getAttributes: () => ({}) };
  const left = { id: 40, isInstancedMesh: true }, right = { ...left, id: 41 };
  const wing = { id: 7, attributes: {} }, flap = { ...wing, id: 9 };
  const draw = (part, geometry, wireframe = false) => owner.setup(part, { wireframe }, program, geometry, null);
  draw(left, wing); draw(left, flap); draw(right, wing); draw(left, flap, true);
  draw({}, wing);
  owner.releaseStatesOfObject(left);
  owner.releaseStatesOfObject(left);
  assert.deepEqual(dropped.toSorted(), [1, 2, 4]);
  draw(right, wing); draw({}, wing);
  assert.equal(made, 5, 'the other batched part and the ordinary draw stay bound');
  owner.releaseStatesOfGeometry(wing);
  owner.releaseStatesOfObject(right);
  assert.deepEqual(dropped.toSorted(), [1, 2, 3, 4, 5]);
  draw(left, wing);
  owner.releaseStatesOfProgram(program);
  draw(left, wing);
  owner.dispose();
  owner.releaseStatesOfObject(left);
  assert.deepEqual(dropped.toSorted(), [1, 2, 3, 4, 5, 6, 7]);
});

test('geometry uploads once per frame and interleaved page, until invalidated or disposed', () => {
  const info = { memory: { geometries: 0 } };
  const visits = [];
  const owners = webgl('WebGLGeometries')({ ARRAY_BUFFER: 1 },
    { update: page => visits.push(page), remove() {} }, info,
    { releaseStatesOfGeometry() {} }, { geometries: new Set() });
  const geometry = new THREE.BufferGeometry();
  const page = new THREE.InterleavedBuffer(new Float32Array(18), 6);
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(page, 3, 0));
  geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(page, 3, 3));
  owners.update(geometry, 0);
  owners.update(geometry, 0);
  assert.deepEqual(visits, [page]);
  owners.update(geometry, 1);
  owners.invalidate(geometry);
  owners.update(geometry, 1);
  owners.update(geometry); // Out-of-frame upload must not suppress the next projection.
  owners.update(geometry, 1);
  assert.equal(visits.length, 5);
  assert.equal(info.memory.geometries, 1);
  geometry.dispose();
  assert.equal(info.memory.geometries, 0);
  owners.update(geometry, 1);
  assert.equal(visits.length, 6);
  geometry.dispose();
});

test('the index binding follows a replaced native buffer without changing attribute identity', () => {
  const owners = webgl('WebGLAttributes')({});
  const index = new THREE.GLBufferAttribute({}, 0x1403, 1, 2, 3);
  const first = owners.update(index, 0x8893);
  assert.equal(first.buffer, index.buffer);
  assert.equal(first.bytesPerElement, 2);
  assert.equal(owners.update(index, 0x8893), first);
  index.setBuffer({});
  index.needsUpdate = true;
  assert.equal(owners.update(index, 0x8893).buffer, index.buffer);
  assert.notEqual(owners.get(index), first);
});

function context() {
  const gl = {
    ARRAY_BUFFER: 0x8892, FLOAT: 0x1406, STATIC_DRAW: THREE.StaticDrawUsage,
    createBuffer: () => ({}), deleteBuffer(buffer) { buffer.deleted = true; },
    bindBuffer() {}, bufferData() {}, bufferSubData() {},
  };
  const info = { programs: [], render: { frame: 0 }, memory: { geometries: 0 }, spacefaceSubmission() {} };
  const listeners = { geometries: new Set(), instancedMeshes: new Set() };
  const released = new Set();
  const bindings = {
    reset() {}, releaseStatesOfGeometry(g) { released.add(g); }, releaseStatesOfObject() {},
  };
  const renderer = {
    info, __sfPresentedPass: true,
    getRenderTarget() {}, setRenderTarget() {}, render() { assert.fail('expected direct upload'); },
    renderBufferDirect() { return 'drawn'; },
  };
  const attributes = webgl('WebGLAttributes')(gl, info, renderer);
  const geometries = webgl('WebGLGeometries')(gl, attributes, info, bindings, listeners);
  const objects = webgl('WebGLObjects')(gl, geometries, attributes, bindings, info, listeners);
  renderer.initGeometryBuffers = objects.initBuffers;
  renderer.invalidateGeometryUpload = objects.invalidateGeometry;
  createUnreadyDrawableGuard(renderer);
  return {
    renderer, released,
    project(object) {
      info.render.frame++;
      objects.update(object);
      return attributes.get(object.geometry.getAttribute('uv'));
    },
    present(object) {
      return renderer.renderBufferDirect(null, object.parent, object.geometry, object.material, object, null);
    },
  };
}

function fixture(t) {
  const main = context();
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
  const scene = new THREE.Scene();
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), 2);
  scene.add(mesh);
  const range = createCrowdRange(scene, geometry, mesh.material, 'hull', { surfaces: [geometry] });
  range.reserve(1);
  range.publish(1);
  t.after(() => range.dispose());
  return {
    mesh, geometry, main, view: range.mesh,
    upload: (paceQueue = async () => {}) => prepareStartupGeometryResidency(main.renderer, mesh,
      { yieldToMain: async () => {}, paceQueue }),
    refill: async () => assert.equal((await rehydrateDetachedGeometries([geometry])).geometries, 1),
    draw: () => main.project(mesh),
  };
}

test('a failing opening rehearsal restores the display and nested target before normal submission', () => {
  const tile = new THREE.WebGLRenderTarget(32, 32);
  const world = new THREE.WebGLRenderTarget(1280, 720);
  const viewport = new THREE.Vector4(0, 0, 1536, 864), scissor = viewport.clone();
  let current = tile, face = 3, mip = 1, clipped = false;
  const renderer = {
    autoClear: false, info: { programs: [] },
    getRenderTarget: () => current, getActiveCubeFace: () => face, getActiveMipmapLevel: () => mip,
    setRenderTarget(target, cube = 0, level = 0) { current = target; face = cube; mip = level; },
    getViewport: out => out.copy(viewport), setViewport: value => viewport.copy(value),
    getScissor: out => out.copy(scissor), setScissor: value => scissor.copy(value),
    getScissorTest: () => clipped, setScissorTest(value) { clipped = value; },
    render() {
      assert.equal(current, world);
      viewport.set(0, 0, 1, 1);
      scissor.copy(viewport);
      clipped = true;
      throw new Error('interrupted rehearsal');
    },
  };
  const owner = Object.assign(Object.create(render), {
    renderer, scene: new THREE.Scene(), cam: { obj: new THREE.PerspectiveCamera() },
    state: { mode: 'flight', render: {} }, _renderGraph: { sceneTarget: world },
    _dynamicBuffers: { arm: () => null },
    _renderPostRoute() {
      assert.equal(this.state.render.openingFirstDrawShadowSweep.reason, 'error:interrupted rehearsal');
      assert.equal(renderer.autoClear, false);
      assert.equal(current, tile);
      assert.deepEqual([face, mip], [3, 1]);
      assert.deepEqual(viewport.toArray(), [0, 0, 1536, 864]);
      assert.deepEqual(scissor.toArray(), viewport.toArray());
      assert.equal(clipped, false);
      return false;
    },
  });
  assert.equal(owner.drawPreparedFrame(), false);
});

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

test('a cold preview upload cannot block flight on the same package', async t => {
  const { main, mesh, view, upload } = fixture(t);
  const preview = context();
  await upload();
  const initial = main.project(mesh);
  assert.equal(initial.size, 60);
  assert.equal(preview.project(view).size, 0);
  assert.equal(main.present(mesh), 'drawn');
  assert.equal(main.present(view), 'drawn');
  assert.equal(presentedDetachRehydrateInFlight(), null);
});

test('recovery removes only the cold renderer allocation and bindings without disposing live geometry', async t => {
  const { main, geometry, mesh, view, upload, refill } = fixture(t);
  const preview = context();
  await upload();
  const initial = main.project(view);
  const empty = preview.project(view);
  assert.equal(empty.size, 0);
  const disposals = [];
  for (const g of [geometry, view.geometry]) g.addEventListener('dispose', () => disposals.push(g.name));
  await refill();
  assert.deepEqual(disposals, []);
  assert.equal(main.released.size, 0);
  assert.equal(main.project(mesh).buffer, initial.buffer);
  assert.deepEqual(preview.released, new Set([geometry, view.geometry]));
  assert.equal(empty.buffer.deleted, true);
  assert.equal(preview.project(view).size, 60);
  assert.equal(preview.project(view).buffer, preview.project(mesh).buffer);
});

test('a surface carrier presented alone queues its own refill and draws with restored bytes', async t => {
  const { view, upload } = fixture(t);
  const preview = context();
  await upload();
  const empty = preview.project(view);
  assert.equal(empty.size, 0);
  assert.equal(preview.present(view), undefined);
  const refill = presentedDetachRehydrateInFlight();
  assert.ok(refill);
  assert.equal((await refill).geometries, 1);
  assert.equal(empty.buffer.deleted, true);
  assert.equal(preview.project(view).size, 60);
  assert.equal(preview.present(view), 'drawn');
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
