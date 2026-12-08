import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, InstancedMesh, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Sprite, SpriteMaterial } from 'three';
import { createDrawCensus, classifyDrawable, isDrawCensusQueryArmed } from '../src/render/frameStats.js';
import { createBloom } from '../src/render/bloom.js';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';

function fakeRenderer(autoReset = false) {
  return { info: { autoReset, render: { calls: 0, triangles: 0 } } };
}
function mesh(name, geo, mat, extra = {}) {
  return { isMesh: true, name, geometry: { uuid: geo, groups: [], drawRange: { count: Infinity } },
    material: { uuid: mat }, parent: null, userData: {}, castShadow: false, ...extra };
}

test('passes are lapped from the renderer counters, per preset', () => {
  const census = createDrawCensus({ armed: true, getPreset: () => 'high' });
  const r = fakeRenderer();
  for (let f = 0; f < 2; f++) {
    census.beginFrame(); census.lapStart(r);
    r.info.render.calls += 100; r.info.render.triangles += 5000; census.lap(r, 'scene');
    r.info.render.calls += 6; census.lap(r, 'composite');
    census.endFrame();
  }
  const snap = census.snapshot();
  assert.equal(snap.high.frames, 2);
  assert.equal(snap.high.passes.scene.callsPerFrame, 100);
  assert.equal(snap.high.passes.composite.callsPerFrame, 6);
});

test('autoReset counters read the pass total directly', () => {
  const census = createDrawCensus({ armed: true, getPreset: () => 'low' });
  const r = fakeRenderer(true);
  census.beginFrame(); census.lapStart(r);
  r.info.render.calls = 40; census.lap(r, 'scene');
  census.endFrame();
  assert.equal(census.snapshot().low.passes.scene.callsPerFrame, 40);
});

test('the scene walk reports k per category: draws over distinct geometry+material keys', () => {
  const census = createDrawCensus({ sampleEvery: 1, getPreset: () => 'high' });
  census.arm();
  const rock = (i) => mesh('asteroid' + i, 'g1', 'm1', { castShadow: true });
  const objects = [rock(1), rock(2), rock(3), rock(4), mesh('ship hull', 'g2', 'm2'), mesh('ship hull b', 'g3', 'm3')];
  const scene = { traverseVisible(fn) { objects.forEach(fn); } };
  assert.equal(census.beginFrame(), true);
  census.sampleScene(scene);
  census.endFrame();
  const snap = census.snapshot().high;
  assert.equal(snap.categories.rock.draws, 4);
  assert.equal(snap.categories.rock.distinctKeys, 1);
  assert.equal(snap.categories.rock.k, 4);
  assert.equal(snap.categories.rock.shadowCasters, 4);
  assert.equal(snap.categories.hull.k, 1);
  assert.equal(snap.sceneDraws, 6);
  assert.equal(snap.k, 2);
});

test('classifyDrawable uses name, tag and parent', () => {
  assert.equal(classifyDrawable(mesh('x', 'g', 'm', { userData: { sfCategory: 'pickup' } })), 'pickup');
  assert.equal(classifyDrawable(mesh('plasma bolt', 'g', 'm')), 'projectile');
  assert.equal(classifyDrawable(mesh('zz', 'g', 'm')), 'other');
});

test('an unarmed census keeps no books: nothing is lapped, folded or read until it is armed', () => {
  const census = createDrawCensus({ sampleEvery: 1, getPreset: () => 'medium' });
  const r = fakeRenderer();
  let reads = 0;
  const info = r.info.render;
  let calls = info.calls;
  Object.defineProperty(info, 'calls', { get() { reads++; return calls; }, set(v) { calls = v; }, configurable: true });
  for (let f = 0; f < 120; f++) {
    assert.equal(census.beginFrame(), false);
    census.lapStart(r);
    calls += 5; census.lap(r, 'scene');
    census.endFrame();
  }
  assert.deepEqual(census.snapshot(), {}, 'an unarmed census snapshot is empty');
  assert.equal(reads, 0, 'the renderer counters are never read while unarmed');
  census.arm();
  assert.equal(census.beginFrame(), true);
  census.lapStart(r);
  calls += 5; census.lap(r, 'scene');
  census.endFrame();
  const snap = census.snapshot().medium;
  assert.equal(snap.frames, 1, 'armed, it records from that frame');
  assert.equal(snap.passes.scene.callsPerFrame, 5);
});

test('arm() arms the walk and resets the frame counter', () => {
  const census = createDrawCensus({ sampleEvery: 3, getPreset: () => 'medium' });
  for (let f = 0; f < 5; f++) {
    assert.equal(census.beginFrame(), false);
    census.endFrame();
  }
  census.arm();
  assert.equal(census.beginFrame(), false);
  assert.equal(census.beginFrame(), false);
  assert.equal(census.beginFrame(), true);
  census.arm(false);
  for (let f = 0; f < 6; f++) assert.equal(census.beginFrame(), false);

  const armed = createDrawCensus({ sampleEvery: 1, armed: true });
  assert.equal(armed.beginFrame(), true);
  armed.reset();
  assert.equal(armed.beginFrame(), true);
});

test('isDrawCensusQueryArmed reads the drawcensus query flag', () => {
  assert.equal(isDrawCensusQueryArmed(''), false);
  assert.equal(isDrawCensusQueryArmed('?perf=1'), false);
  assert.equal(isDrawCensusQueryArmed('?drawcensus'), true);
  assert.equal(isDrawCensusQueryArmed('?drawcensus=1'), true);
  assert.equal(isDrawCensusQueryArmed('?drawcensus=true'), true);
  assert.equal(isDrawCensusQueryArmed('?drawcensus=0'), false);
  assert.equal(isDrawCensusQueryArmed('?drawcensus=false'), false);
  assert.equal(isDrawCensusQueryArmed('?foo=bar&drawcensus'), true);
});
function realCam() {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  return camera;
}

function walkOnce(scene, camera) {
  const census = createDrawCensus({ sampleEvery: 1, armed: true, getPreset: () => 'high' });
  census.beginFrame();
  census.sampleScene(scene, camera);
  census.endFrame();
  return census.snapshot().high;
}

function realMesh(name, x, y, z, extra = {}) {
  const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  m.name = name;
  m.position.set(x, y, z);
  return Object.assign(m, extra);
}

test('the scene walk culls meshes and sprites outside the camera frustum', () => {
  const scene = new Scene();
  const front = realMesh('asteroid front', 0, 0, -5);
  const behind = realMesh('ship behind', 0, 0, 5);
  const behindNoCull = realMesh('station nocull', 0, 0, 5);
  behindNoCull.frustumCulled = false;
  const spriteFront = new Sprite(new SpriteMaterial());
  spriteFront.name = 'vfx spark';
  spriteFront.position.set(0, 0, -5);
  const spriteBehind = new Sprite(new SpriteMaterial());
  spriteBehind.name = 'pickup chip';
  spriteBehind.position.set(0, 0, 5);
  scene.add(front, behind, behindNoCull, spriteFront, spriteBehind);
  scene.updateMatrixWorld(true);
  const snap = walkOnce(scene, realCam());
  assert.equal(snap.categories.rock.draws, 1, 'mesh in front is counted');
  assert.equal(snap.categories.station.draws, 1, 'frustumCulled = false behind the camera is counted');
  assert.equal(snap.categories.vfx.draws, 1, 'sprite in front is counted');
  assert.equal(snap.categories.hull, undefined, 'mesh behind the camera is skipped');
  assert.equal(snap.categories.pickup, undefined, 'sprite behind the camera is skipped');
  assert.equal(snap.sceneDraws, 3);
});

test('the scene walk respects camera layers', () => {
  const scene = new Scene();
  const onLayer2 = realMesh('asteroid layered', 0, 0, -5);
  onLayer2.layers.set(2);
  scene.add(onLayer2);
  scene.updateMatrixWorld(true);
  const camera = realCam();
  assert.equal(walkOnce(scene, camera).sceneDraws, 0, 'layer 2 mesh is skipped for a layer-0 camera');
  camera.layers.enable(2);
  assert.equal(walkOnce(scene, camera).sceneDraws, 1, 'counted once the camera enables layer 2');
});

test('invisible materials and zero-count instanced meshes make no draws', () => {
  const objects = [];
  const hiddenSingle = mesh('asteroid hidden single', 'g1', 'm1');
  hiddenSingle.material = { uuid: 'm1', visible: false };
  objects.push(hiddenSingle);

  const hiddenArray = mesh('asteroid hidden array', 'g2', 'mx');
  hiddenArray.material = [{ uuid: 'm2', visible: false }, { uuid: 'm3', visible: false }];
  hiddenArray.geometry = { uuid: 'g2', groups: [], drawRange: { count: Infinity } };
  objects.push(hiddenArray);

  const halfVisible = mesh('asteroid half visible', 'g3', 'mx');
  halfVisible.material = [{ uuid: 'm4' }, { uuid: 'm5', visible: false }];
  halfVisible.geometry = {
    uuid: 'g3', drawRange: { count: Infinity },
    groups: [
      { start: 0, count: 6, materialIndex: 0 },
      { start: 6, count: 6, materialIndex: 1 },
    ],
  };
  objects.push(halfVisible);

  const emptyInstanced = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 4);
  emptyInstanced.name = 'rock empty instanced';
  emptyInstanced.count = 0;
  const liveInstanced = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 4);
  liveInstanced.name = 'wreck live instanced';
  liveInstanced.count = 2;

  const scene = new Scene();
  scene.add(emptyInstanced, liveInstanced);
  scene.updateMatrixWorld(true);
  const fakeScene = { traverseVisible(fn) { objects.forEach(fn); scene.traverseVisible(fn); } };
  const snap = walkOnce(fakeScene);
  assert.equal(snap.categories.rock.draws, 1, 'only the half-visible mesh draws; invisible materials and the empty instanced mesh add nothing');
  assert.equal(snap.categories.wreck.draws, 1, 'live instanced mesh counts once per visible material');
  assert.equal(snap.categories.wreck.instanced, 1);
  assert.equal(snap.categories.other, undefined, 'the all-invisible array creates no category at all');
});

test('half-visible material arrays count only their visible groups', () => {
  const halfVisible = mesh('asteroid half visible', 'g3', 'mx');
  halfVisible.material = [{ uuid: 'm4' }, { uuid: 'm5', visible: false }];
  halfVisible.geometry = {
    uuid: 'g3', drawRange: { count: Infinity },
    groups: [
      { start: 0, count: 6, materialIndex: 0 },
      { start: 6, count: 6, materialIndex: 1 },
    ],
  };
  const scene = { traverseVisible(fn) { [halfVisible].forEach(fn); } };
  const snap = walkOnce(scene);
  assert.equal(snap.categories.rock.draws, 1, 'one visible group of two is one draw');
});

function keyFake(name, geoId, geoUuid, matId, matUuid) {
  return {
    isMesh: true, name,
    geometry: { id: geoId, uuid: geoUuid, groups: [], drawRange: { count: Infinity } },
    material: { id: matId, uuid: matUuid },
    parent: null, userData: {}, castShadow: false,
  };
}

test('draw keys prefer numeric geometry/material ids over uuids', () => {
  const sameIds = [
    keyFake('asteroid a', 7, 'geoUuidA', 3, 'matUuidA'),
    keyFake('asteroid b', 7, 'geoUuidB', 3, 'matUuidB'),
  ];
  let scene = { traverseVisible(fn) { sameIds.forEach(fn); } };
  let snap = walkOnce(scene);
  assert.equal(snap.categories.rock.distinctKeys, 1, 'same numeric ids key together even with different uuids');
  assert.equal(snap.categories.rock.k, 2);

  const differentIds = [
    keyFake('asteroid a', 7, 'geoUuidSame', 3, 'matUuidSame'),
    keyFake('asteroid b', 8, 'geoUuidSame', 3, 'matUuidSame'),
  ];
  scene = { traverseVisible(fn) { differentIds.forEach(fn); } };
  snap = walkOnce(scene);
  assert.equal(snap.categories.rock.distinctKeys, 2, 'different numeric ids key apart even with the same uuid');
  assert.equal(snap.categories.rock.k, 1);

  const uuidOnly = [
    mesh('asteroid a', 'g1', 'm1'),
    mesh('asteroid b', 'g1', 'm1'),
    mesh('asteroid c', 'g2', 'm1'),
  ];
  scene = { traverseVisible(fn) { uuidOnly.forEach(fn); } };
  snap = walkOnce(scene);
  assert.equal(snap.categories.rock.distinctKeys, 2, 'fakes without numeric ids fall back to uuid keying');
  assert.equal(snap.categories.rock.k, 1.5);
});
function chainNode(name, userData = {}) {
  return { name: name || '', userData, parent: null };
}
function chain(...nodes) {
  for (let i = nodes.length - 1; i > 0; i--) nodes[i].parent = nodes[i - 1];
  return nodes[nodes.length - 1];
}

test('an ancestor entity tag overrides a misleading leaf mesh name', () => {
  const leaf = chain(
    chainNode('', { kind: 'ship' }),
    chainNode(''),
    chainNode(''),
    chainNode('SparkTrailDebrisMesh'),
  );
  assert.equal(classifyDrawable(leaf), 'hull');
});

test('the nearest tagged ancestor wins', () => {
  const pickupLeaf = chain(
    chainNode('', { kind: 'station' }),
    chainNode('', { kind: 'pickup' }),
    chainNode(''),
  );
  assert.equal(classifyDrawable(pickupLeaf), 'pickup');

  const vfxLeaf = chain(
    chainNode('', { kind: 'ship' }),
    chainNode('', { sfCategory: 'vfx' }),
  );
  assert.equal(classifyDrawable(vfxLeaf), 'vfx');
});

test('userData.entityType on an ancestor classifies like kind', () => {
  const rockLeaf = chain(chainNode('', { entityType: 'asteroid' }), chainNode(''));
  assert.equal(classifyDrawable(rockLeaf), 'rock');
  const wreckLeaf = chain(chainNode('', { entityType: 'wreck' }), chainNode(''));
  assert.equal(classifyDrawable(wreckLeaf), 'wreck');
});

test('renderer entity tags map to their categories', () => {
  const tagged = (data) => classifyDrawable(chain(chainNode('', data), chainNode('')));
  for (const kind of ['ship', 'drone', 'fauna', 'machine']) {
    assert.equal(tagged({ kind }), 'hull', kind);
  }
  assert.equal(tagged({ kind: 'asteroid' }), 'rock');
  assert.equal(tagged({ asteroidInstancePool: true }), 'rock');
  for (const kind of ['projectile', 'mine', 'vectormine', 'bomb', 'charge', 'massSeed', 'masslineSnareAnchor']) {
    assert.equal(tagged({ kind }), 'projectile', kind);
  }
  assert.equal(tagged({ spacefaceWeaponBoltPool: true }), 'projectile');
  assert.equal(tagged({ kind: 'pickup' }), 'pickup');
  assert.equal(tagged({ kind: 'payload' }), 'pickup');
  assert.equal(tagged({ kind: 'wreck' }), 'wreck');
  for (const kind of ['station', 'place', 'beacon', 'prop', 'scenario-prop', 'machineProp', 'alienGrowth']) {
    assert.equal(tagged({ kind }), 'station', kind);
  }
  assert.equal(tagged({ floorMarksSystem: true }), 'vfx');
  assert.equal(tagged({ deepFieldRecipeId: 'nebula_01' }), 'backdrop');
});

test('the name regex fallback still classifies untagged chains', () => {
  const bgLeaf = chain(chainNode('SpaceBackground'), chainNode(''));
  assert.equal(classifyDrawable(bgLeaf), 'backdrop');
  assert.equal(classifyDrawable(chain(chainNode('plasma bolt'))), 'projectile');
  assert.equal(classifyDrawable(chain(chainNode('zz'))), 'other');
});
test('autoReset laps never re-attribute a skipped pass while info.frame is unchanged', () => {
  const census = createDrawCensus({ sampleEvery: 1, armed: true, getPreset: () => 'high' });
  const r = fakeRenderer(true);
  r.info.render.frame = 0;
  census.beginFrame();
  census.lapStart(r);
  r.info.render.frame += 1; r.info.render.calls = 30;
  census.lap(r, 'scene');
  // The distortion pass never draws: no render() means info.frame does not advance.
  census.lap(r, 'distortion');
  r.info.render.frame += 1; r.info.render.calls = 4;
  census.lap(r, 'composite');
  census.endFrame();
  const passes = census.snapshot().high.passes;
  assert.equal(passes.scene.callsPerFrame, 30);
  assert.equal(passes.distortion, undefined, 'the skipped pass is never charged the prior totals');
  assert.equal(passes.composite.callsPerFrame, 4);
});

function censusRendererHarness(autoReset) {
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: false, maxSamples: 0 },
    autoClear: true,
    info: { autoReset, render: { calls: 0, triangles: 0, frame: 0 } },
    shadowMap: { enabled: false, autoUpdate: false, needsUpdate: false, render() {} },
    _target: null,
    setRenderTarget(target) { renderer._target = target; },
    getRenderTarget() { return renderer._target; },
    setViewport() {},
    getViewport(out) { if (out) { out.x = 0; out.y = 0; out.z = 0; out.w = 0; return out; } return { x: 0, y: 0, z: 0, w: 0 }; },
    setScissor() {},
    getScissor(out) { if (out) { out.x = 0; out.y = 0; out.z = 0; out.w = 0; return out; } return { x: 0, y: 0, z: 0, w: 0 }; },
    setScissorTest() {},
    getScissorTest() { return false; },
    clear() {},
    render() {
      const info = renderer.info.render;
      if (autoReset) { info.calls = 0; info.triangles = 0; }
      info.frame += 1;
      info.calls += 3;
      info.triangles += 120;
    },
    getClearAlpha() { return 1; },
    getClearColor(scratch) { return scratch; },
    setClearColor() {},
  };
  return renderer;
}

for (const autoReset of [true, false]) {
  test(`one shared census covers both the bloom and render-graph routes (autoReset: ${autoReset})`, () => {
    let preset = 'medium';
    const drawCensus = createDrawCensus({ sampleEvery: 3, getPreset: () => preset });
    const renderer = censusRendererHarness(autoReset);
    const bloom = createBloom(renderer, 640, 360, {
      getPreset: () => preset,
      drawCensus,
    });
    const graph = new SpaceRenderGraph(renderer, { drawCensus, ao: true, bloom: true, bloomStrength: 1 });
    graph.setSize(640, 360);
    try {
      const scene = new Scene();
      const camera = realCam();

      bloom.render(scene, camera);
      assert.deepEqual(drawCensus.snapshot(), {}, 'an unarmed census keeps no books on either route');
      drawCensus.arm();
      bloom.render(scene, camera);
      const medium = drawCensus.snapshot().medium;
      assert.equal(medium.sampledFrames, 0, 'armed frame 1 of 3 never walks the scene');
      for (const name of ['scene', 'bloom', 'composite']) {
        assert.ok(medium.passes[name] && medium.passes[name].callsPerFrame > 0, `medium laps ${name}`);
      }
      if (autoReset) {
        assert.equal(medium.passes.distortion, undefined, 'the skipped distortion pass is never falsely charged');
      } else {
        assert.ok(!(medium.passes.distortion && medium.passes.distortion.callsPerFrame > 0),
          'a skipped distortion pass attributes zero calls');
      }

      preset = 'high';
      assert.equal(typeof graph.render(scene, camera, {}), 'boolean');
      const high = drawCensus.snapshot().high;
      assert.equal(high.sampledFrames, 0, 'armed frame 2 of 3 never walks the scene');
      assert.ok(high.passes.scene && high.passes.scene.callsPerFrame > 0, 'high laps scene');
      assert.ok(high.passes.normal && high.passes.normal.callsPerFrame > 0, 'high laps normal');
      assert.equal(high.passes.ao.callsPerFrame, 9, 'three ao quad draws of 3 calls each land in one lap group');
      assert.equal(high.passes.bloom.callsPerFrame, 21, 'seven bloom pyramid draws land in one lap group');
      assert.equal(high.passes.composite.callsPerFrame, 3);
      assert.equal(high.frames, 1);

      drawCensus.arm();
      drawCensus.beginFrame(); drawCensus.beginFrame();
      const walkScene = new Scene();
      const frontMesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
      frontMesh.userData.kind = 'ship';
      frontMesh.position.set(0, 0, -5);
      const behindMesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
      behindMesh.userData.kind = 'ship';
      behindMesh.position.set(0, 0, 5);
      walkScene.add(frontMesh, behindMesh);
      walkScene.updateMatrixWorld(true);
      graph.render(walkScene, camera, {});
      const walked = drawCensus.snapshot().high;
      assert.equal(walked.sampledFrames, 1, 'the armed graph frame walks the scene once');
      assert.equal(walked.categories.hull.draws, 1, 'only the in-front hull is counted');
    } finally {
      bloom.dispose();
      graph.dispose();
    }
  });
}
