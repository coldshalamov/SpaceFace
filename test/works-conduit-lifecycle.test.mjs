import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as THREE from 'three';

import {
  createConduitMountLifecycle,
  createWorksConduitMaterialScope,
  isolateWorksConduitMaterials,
  worksConduitRegisterSemantics,
} from '../src/ui/asteroid/asteroidRenderer3d.js';
import { centeredWorksConduitPorts, createWorksPartLoader, WorksConduitLayer } from '../src/ui/asteroid/worksPartLoader.js';

test('fixed conduit seats skip frame transforms across zoom, but follow the board and remounts', async () => {
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const blueprint = {
    primitives: ['lod0', 'lod1'].map((lod, i) => ({
      geometry, material, matrix: new THREE.Matrix4().makeTranslation(0, i + 1, 0),
      name: `LOD${i}_flow_mesh`, tags: { lod },
    })),
    markers: [],
  };
  const loader = createWorksPartLoader({
    renderer: {},
    lease: { load: async () => blueprint, release() {}, isActive: () => true },
  });
  const id = 'place_works_conduit_lane_corner';
  const templates = await loader.acquireWorksConduitTemplates([id]);
  const board = new THREE.Group();
  const layer = new WorksConduitLayer();
  const dot = new THREE.Object3D();
  board.add(layer, dot);
  board.position.set(2, 4, 7);
  board.rotation.z = 0.43;
  const mount = (x) => {
    const seat = new THREE.Group();
    seat.position.set(x, -3.3, 0.14);
    seat.rotation.z = Math.PI / 2;
    const source = templates.instantiate(id);
    source.rotation.x = Math.PI / 2;
    seat.add(source);
    layer.add(seat);
    return { seat, source };
  };
  const checkPose = ({ seat, source }) => {
    const base = board.matrixWorld.clone().multiply(layer.matrix).multiply(seat.matrix).multiply(source.matrix);
    for (const mesh of source.children) {
      assert.deepEqual(mesh.matrixWorld.elements, base.clone().multiply(mesh.matrix).elements);
    }
  };
  const first = mount(1.1);
  let visits = 0;
  const update = first.seat.updateMatrixWorld;
  first.seat.updateMatrixWorld = function (force) { visits++; update.call(this, force); };
  board.updateMatrixWorld(true);
  checkPose(first);
  loader.setRegister('site');
  dot.position.x = 5;
  board.updateMatrixWorld(true);
  assert.equal(visits, 1, 'the forced scene walk stops before the fixed seat');
  assert.deepEqual(first.source.children.map(mesh => mesh.visible), [false, true]);
  assert.deepEqual(dot.matrixWorld.elements, board.matrixWorld.clone().multiply(dot.matrix).elements);
  board.scale.setScalar(0.7);
  board.updateMatrixWorld();
  checkPose(first);
  assert.equal(visits, 2);
  // A bounds query can see an interim parent transform even if the next
  // rendered frame returns to exactly the previous board position.
  board.position.x = 11;
  const observed = first.source.children[1].getWorldPosition(new THREE.Vector3());
  board.position.x = 2;
  board.updateMatrixWorld(true);
  checkPose(first);
  assert.equal(visits, 3);
  const restored = new THREE.Vector3().setFromMatrixPosition(first.source.children[1].matrixWorld);
  assert.ok(Math.abs(observed.x - restored.x - 9) < 1e-6);
  const next = mount(-6.6);
  layer.remove(first.seat);
  loader.releaseWorksPart(first.source);
  board.updateMatrixWorld();
  checkPose(next);
  assert.ok(next.seat.matrixWorld.equals(board.matrixWorld.clone().multiply(next.seat.matrix)));
  loader.releaseWorksPart(next.source);
  templates.release();
  loader.dispose();
});

test('shared conduit mouths meet centered ports and reuse fitted geometry on remount', async () => {
  const cols = 5;
  const center = 12;
  const neighbors = [[1, 7], [2, 13], [4, 17], [8, 11]];
  const fitRequests = [];
  for (const family of ['lane', 'power']) {
    for (const [bit, neighbor] of neighbors) {
      const shared = new Set([center, ...neighbors.map(([, idx]) => idx).filter(idx => idx !== neighbor)]);
      const centered = centeredWorksConduitPorts(15, 2, 2, cols, cols, shared);
      assert.equal(centered, bit, 'the shared part centers exactly its unshifted neighbor face');
      fitRequests.push({
        assetId: `place_works_conduit_${family}_cross`, centered, rotation: 0,
        offset: family === 'lane' ? -0.44 : 0.44, halfCell: 1.1,
        halfWidth: family === 'lane' ? 0.55 : 0.24,
      });
    }
  }
  const terminal = {
    assetId: 'place_works_conduit_lane_end', offset: -0.44, rotation: Math.PI / 2,
    halfCell: 1.1, halfWidth: 0.55,
    centered: centeredWorksConduitPorts(1, 2, 2, cols, cols, new Set([center])),
  };
  assert.equal(terminal.centered, 1, 'a machine without an overlay converges on its centered socket');
  fitRequests.push(terminal);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Int16BufferAttribute([
    0, 8192, 0,                   // shared body center
    0, 8192, -32767,              // north
    32767, 8192, 0,               // east
    0, 8192, 32767,               // south
    -32767, 8192, 0,              // west
    4096, 8192, -32767,           // off-center mouth samples
    32767, 8192, 4096,
    -4096, 8192, 32767,
    -32767, 8192, -4096,
  ], 3, true));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([
    0, 0, 0, 1, 1, 1, 1, 0, 0.5, 0.5, 0.1, 0.9, 0.9, 0.9, 0.9, 0.1, 0.4, 0.6,
  ], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
  const pose = new THREE.Matrix4().makeScale(1.1, 0.24, 1.1);
  const prim = {
    geometry, matrix: pose, name: 'LOD0_Merged_Material_Atlas',
    material: new THREE.MeshStandardMaterial(), tags: { lod: 'lod0' },
  };
  const blueprint = { primitives: [prim], markers: [] };
  let clones = 0;
  const clone = geometry.clone.bind(geometry);
  geometry.clone = () => { clones++; return clone(); };
  const loader = createWorksPartLoader({
    renderer: {},
    lease: { load: async () => blueprint, release() {}, isActive: () => true },
  });
  const ids = [...new Set(fitRequests.map(fit => fit.assetId))];
  const first = await loader.acquireWorksConduitTemplates(ids, { portFits: fitRequests });
  const fittedByRequest = new Map();
  for (const fit of fitRequests) {
    const group = first.instantiate(fit.assetId, fit);
    const mesh = group.children[0];
    fittedByRequest.set(fit, mesh.geometry);
    assert.equal(mesh.material, prim.material, 'port alignment retains the authored atlas material');
    assert.deepEqual(mesh.geometry.index.array, geometry.index.array);
    assert.deepEqual(mesh.geometry.getAttribute('uv').array, geometry.getAttribute('uv').array);
    const frame = new THREE.Matrix4().makeRotationZ(fit.rotation)
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).multiply(pose);
    const read = (buffer, i) => new THREE.Vector3().fromBufferAttribute(buffer.getAttribute('position'), i).applyMatrix4(frame);
    const sourceFace = fit === terminal ? 2 : fit.centered;
    const vertexFaces = [0, 1, 2, 4, 8, 1, 2, 4, 8];
    for (let i = 0; i < vertexFaces.length; i++) {
      const before = read(geometry, i);
      const after = read(mesh.geometry, i);
      const expectedOffset = vertexFaces[i] === sourceFace ? 0 : fit.offset;
      assert.ok(Math.abs(after.x + fit.offset - before.x - expectedOffset) < 1e-6);
      assert.ok(Math.abs(after.y + fit.offset - before.y - expectedOffset) < 1e-6);
      assert.ok(Math.abs(after.z - before.z) < 1e-6, 'fitting a mouth retains the authored height');
    }
    loader.releaseWorksPart(group);
  }
  first.release();
  const allocated = clones;
  assert.equal(allocated, fitRequests.length);
  const second = await loader.acquireWorksConduitTemplates(ids, { portFits: fitRequests });
  for (const fit of fitRequests) {
    const group = second.instantiate(fit.assetId, fit);
    assert.equal(group.children[0].geometry, fittedByRequest.get(fit), 'same layout shares its previously fitted geometry');
    loader.releaseWorksPart(group);
  }
  assert.equal(clones, allocated, 'unchanged remount does not clone geometry again');
  second.release();
  loader.dispose();
});

test('authored conduit lifecycle atomically swaps clones before releasing their templates', async () => {
  const events = [];
  let next = 0;
  const scopes = [];
  const lifecycle = createConduitMountLifecycle({
    createScope() { const scope = createWorksConduitMaterialScope(); scopes.push(scope); return scope; },
    releaseScope(scope) { scope.dispose(); },
    async acquireTemplates(ids) {
      events.push(`acquire:${ids.join(',')}`);
      let released = false;
      return {
        instantiate(id) { return { id, n: ++next }; },
        release() {
          if (released) return false;
          released = true;
          events.push(`templates-release:${ids.join(',')}`);
          return true;
        },
      };
    },
    prepare(source, desired) { return { id: source.id, n: source.n, desired }; },
    mount(record) { events.push(`mount:${record.n}`); },
    unmount(record) { events.push(`unmount:${record.n}`); },
    release(source) { events.push(`release:${source.n}`); },
  });
  const first = await lifecycle.rebuild([
    { assetId: 'power-straight' },
    { assetId: 'power-straight' },
    { assetId: 'lane-corner' },
  ]);
  assert.equal(first.status, 'authored');
  assert.equal(lifecycle.currentScope, scopes[0]);
  assert.deepEqual(lifecycle.mountedRecords().map(r => r.n), [1, 2, 3]);
  assert.deepEqual(events.slice(0, 4), [
    'acquire:power-straight,lane-corner', 'mount:1', 'mount:2', 'mount:3',
  ]);
  const second = await lifecycle.rebuild([{ assetId: 'lane-end' }]);
  assert.equal(second.status, 'authored');
  assert.equal(lifecycle.currentScope, scopes[1]);
  assert.deepEqual(lifecycle.mountedRecords().map(r => r.n), [4]);
  assert.ok(events.indexOf('mount:4') < events.indexOf('unmount:1'), 'replacement mounts before retiring the old batch');
  const priorRelease = events.indexOf('release:1');
  const priorTemplateRelease = events.indexOf('templates-release:power-straight,lane-corner');
  assert.ok(priorRelease >= 0 && priorTemplateRelease > priorRelease, 'clones release before old templates');
  assert.equal(lifecycle.stats().templateCount, 1);
});

test('deferred or failed replacement keeps the mounted conduit batch visible', async () => {
  const mounted = new Set();
  let replacementReady;
  let calls = 0;
  const lifecycle = createConduitMountLifecycle({
    acquireTemplates() {
      calls += 1;
      if (calls === 1) return Promise.resolve({
        ids: ['old'], instantiate: () => ({ id: 'old' }), release: () => true,
      });
      if (calls === 2) return new Promise((resolve) => { replacementReady = resolve; });
      return Promise.resolve(null);
    },
    prepare(source) { return { source }; },
    mount(record) { mounted.add(record.source.id); },
    unmount(record) { mounted.delete(record.source.id); },
    release() {},
  });
  await lifecycle.rebuild([{ assetId: 'old' }]);
  const pending = lifecycle.rebuild([{ assetId: 'new' }]);
  assert.deepEqual([...mounted], ['old'], 'old batch remains while replacement is loading');
  replacementReady({
    ids: ['new'], instantiate: () => ({ id: 'new' }), release: () => true,
  });
  assert.equal((await pending).status, 'authored');
  assert.deepEqual([...mounted], ['new'], 'swap happens only after the complete replacement stages');
  assert.equal((await lifecycle.rebuild([{ assetId: 'broken' }])).status, 'failed');
  assert.deepEqual([...mounted], ['new'], 'failed replacement preserves the prior visible batch');
});

test('stale authored conduit arrivals release their template set exactly once and never mount', async () => {
  let resolveTemplates;
  let releases = 0;
  let mounts = 0;
  const lifecycle = createConduitMountLifecycle({
    acquireTemplates: () => new Promise((resolve) => { resolveTemplates = resolve; }),
    prepare: () => ({ ok: true }),
    mount: () => { mounts += 1; },
    unmount: () => {},
    release: () => {},
  });
  const pending = lifecycle.rebuild([{ assetId: 'power-cross' }]);
  lifecycle.cancel();
  resolveTemplates({
    instantiate: () => ({ id: 'power-cross' }),
    release: () => { releases += 1; return releases === 1; },
  });
  assert.equal((await pending).status, 'cancelled');
  assert.equal(mounts, 0);
  assert.equal(releases, 1);
});

test('conduit hook shells are shared by component while only lane flow samplers are cloned', () => {
  const map = new THREE.Texture();
  const normalMap = new THREE.Texture();
  const aoMap = new THREE.Texture();
  const source = new THREE.MeshStandardMaterial({ map, normalMap, aoMap });
  const meshA = new THREE.Mesh(new THREE.BoxGeometry(), source);
  const meshB = new THREE.Mesh(new THREE.BoxGeometry(), source);
  const meshC = new THREE.Mesh(new THREE.BoxGeometry(), source);
  const scope = createWorksConduitMaterialScope();
  const first = isolateWorksConduitMaterials([meshA], { family: 'lane', key: 'alpha', scope });
  const same = isolateWorksConduitMaterials([meshB], { family: 'lane', key: 'alpha', scope });
  const second = isolateWorksConduitMaterials([meshC], { family: 'lane', key: 'beta', scope });
  assert.notEqual(meshA.material, source);
  assert.equal(meshA.material, meshB.material, 'one shell is reused by a family/network component');
  assert.notEqual(meshA.material, meshC.material, 'different networks are isolated');
  assert.notEqual(meshA.material.map, map);
  assert.equal(meshA.material.map, meshB.material.map, 'same component shares its flow sampler');
  assert.notEqual(meshA.material.map, meshC.material.map, 'different components do not share flow phase');
  assert.equal(meshA.material.normalMap, normalMap, 'normal sampler remains static/shared');
  assert.equal(meshA.material.aoMap, aoMap, 'ORM sampler remains static/shared');
  first.flowSampler.offset.x = 0.37;
  assert.equal(map.offset.x, 0, 'atlas source sampler stays untouched');
  assert.equal(same.flowSampler.offset.x, 0.37, 'same component retains its shared phase');
  assert.equal(second.flowSampler.offset.x, 0, 'other component stays untouched');
  let updates = 0;
  const visit = (component, lens, dt) => { updates++; component.texturePhase += dt * lens; };
  scope.forEachComponent(visit, 2, 0.5);
  assert.equal(updates, 2, 'three cells update just two network materials');
  assert.equal(same.texturePhase, 1, 'shared cells advance the sampler once');
  scope.dispose();
  scope.forEachComponent(visit, 2, 0.5);
  assert.equal(updates, 2, 'disposed networks leave the update set');
});

test('register and resize semantics preserve resident conduit placement without a topology acquire', () => {
  const work = worksConduitRegisterSemantics('work', 120);
  const site = worksConduitRegisterSemantics('site', 19);
  assert.equal(work.laneOffset, site.laneOffset, 'register flip does not reposition resident seats');
  assert.equal(work.laneOffset, 0.2 * 2.2, 'shared cells split by the same 0.20*S on both board axes');
  assert.equal(work.laneWidthWu, 1.10, 'work register reports the authored 1.10 WU lane envelope');
  assert.equal(site.laneWidthWu, 1.10, 'site register reports the same authored lane envelope');
  assert.equal(work.laneWidth, site.laneWidth);
  assert.equal(work.powerWidth, site.powerWidth);
  assert.ok(work.laneWidthPx > site.laneWidthPx, 'probe widths track the active register projection');
  const source = readFileSync(new URL('../src/ui/asteroid/asteroidRenderer3d.js', import.meta.url), 'utf8');
  // 41f97ab3bf renamed the old resize() path to resizeView() in the cached-board-rectangle refactor.
  const resize = source.slice(source.indexOf('function resizeView()'), source.indexOf('// ---------------------------------------------------------------- rock', source.indexOf('function resizeView()')));
  assert.match(resize, /refreshAuthoredOverlayRegisterMetrics\(\)/);
  assert.doesNotMatch(resize, /(?:rebuildOverlays|acquireWorksConduitTemplates)\s*\(/,
    'resize updates resident probe metrics without topology/template work');
});
