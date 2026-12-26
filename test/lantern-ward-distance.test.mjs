import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getLoadSession, stageLoadSession } from '../src/core/loadSession.js';
import { lanternWardHardwareSpec } from '../src/data/lanternWardHardware.js';
import { LANTERN_WARD_SECTOR, LANTERN_WARD_ANCHOR } from '../src/data/lanternWardLayout.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { entityVisualCullRadius } from '../src/render/visualCullRadius.js';
import { presentedLodWidthPx, resolvePresentedLodLevel } from '../src/render/lod.js';
import { materializeLanternWardDressing } from '../src/world/lanternWardDressing.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { createRenderEntityFrame, beginRenderEntityFrame, classifyRenderEntity } from '../src/render/renderEntityFrame.js';
import { render, POST_PROCESS_ROUTE } from '../src/render/renderer.js';

function survey(root) {
  const parts = [], lamps = [];
  let triangles = 0;
  root.traverseVisible(node => {
    if (!node.isMesh) return;
    parts.push(node.id);
    triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
    if (node.material.emissiveIntensity > 0) lamps.push(node.id);
  });
  return { parts, lamps, triangles };
}

test('the view under Helios keeps actual Ward lights and articulation with cheaper distant structure', t => {
  const state = { entities: new Map(), world: {} };
  materializeLanternWardDressing({ state, _spawnPlaceProp: () => null }, { id: LANTERN_WARD_SECTOR }, {
    pois: [{ poiId: LANTERN_WARD_ANCHOR, pos: { x: 1680, z: -820 } }], dressing: [],
  });
  const hardware = ['cradle', 'lamp', 'service_face', 'receiver', 'obstruction'].map((role, i) =>
    ({ ...lanternWardHardwareSpec(role), id: i + 800, occupantGeneration: 3 }));
  const factory = installVisualOverrides(createVisualFactory(), {
    releaseMode: true, directAuthoredMount: true, authoredWholeShipsOnly: true,
  });
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 2000);
  const viewport = { width: 1920, height: 1080 };
  let nearCalls = 0, farCalls = 0, nearTriangles = 0, farTriangles = 0, warm = 0;
  for (const entity of [...hardware, ...state.world.dressing.rows]) {
    const root = factory.build(entity);
    const data = root.userData, role = entity.data.lanternWardRole;
    t.after(() => data.disposeLanternWardVisual());
    const radius = entityVisualCullRadius(entity, root);
    const project = () => {
      const px = presentedLodWidthPx(data, entity.pos, radius, camera, viewport, false, entity.type);
      const level = resolvePresentedLodLevel(data.lod, px, 1, false, entity.type);
      data.updateLod(level);
      return level;
    };
    const before = survey(root);
    nearCalls += before.parts.length;
    nearTriangles += before.triangles;
    camera.position.set(1122, -7, -395);
    assert.equal(project(), 'lod1', role);
    const distant = survey(root);
    assert.ok(distant.parts.length > 0 && distant.parts.length < before.parts.length, role);
    assert.deepEqual(distant.lamps, before.lamps, 'same physical emitters');
    warm += distant.lamps.length;
    farCalls += distant.parts.length;
    farTriangles += distant.triangles;
    if (role === 'shore_spine') {
      assert.equal(distant.parts.length, 2);
      assert.ok(distant.triangles < 1200);
    }
    if (role === 'cradle') {
      const jaw = root.getObjectByName('Cradle_Retainer_Port');
      const angle = jaw.rotation.y;
      entity.data.lanternWardClamp01 = angle === 0 ? 0 : 1;
      data.updateRuntimeState(entity);
      assert.notEqual(jaw.rotation.y, angle);
      assert.equal(survey(jaw).parts.length, 1, 'the distant shoe still rides its physical hinge');
    }
    if (role === 'lamp') {
      const globe = root.getObjectByName('Family_Globe');
      const lit = entity.data.lanternWardLit;
      entity.data.lanternWardLit = true;
      data.updateRuntimeState(entity);
      assert.ok(globe.visible && globe.material.emissiveIntensity > 0);
      entity.data.lanternWardLit = lit;
      data.updateRuntimeState(entity);
    }
    assert.equal(data.lod.resolve(entity.radius * 2.3), 'lod1', 'a little camera bob holds distance');
    camera.position.set(entity.pos.x, 70, entity.pos.z);
    assert.equal(project(), 'lod0', 'a fast approach restores the original on the first frame');
    assert.deepEqual(survey(root), before, 'same near parts and lamps');
    assert.equal(data.lod.resolve(entity.radius * 2.3), 'lod0', 'a little camera bob holds near');
  }
  assert.ok(warm > 0);
  assert.ok(farCalls <= nearCalls * 0.45, `${farCalls}/${nearCalls} calls`);
  assert.ok(farTriangles < nearTriangles * 0.2, `${farTriangles}/${nearTriangles} triangles`);
});

test('a parked Ward body outside the pose query follows the submitted camera, once per transition', t => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 2000);
  const state = { mode: 'flight', world: { enterSerial: 1 }, render: stageLoadSession({ 'paint.firstPlayableFrameAt': 1 }) };
  const entity = { ...lanternWardHardwareSpec('service_face'), id: 9001, occupantGeneration: 3 };
  const root = createVisualFactory().build(entity), data = root.userData;
  const frame = createRenderEntityFrame(), crowd = createCrowdDraw(scene);
  t.after(() => { crowd.dispose(); data.disposeLanternWardVisual(); });
  const owner = Object.assign(Object.create(render), {
    scene, state, viewport: { width: 1536, height: 864 }, _entityFrame: frame, _crowdDraw: crowd,
    renderer: { getContext: () => ({ isContextLost: () => false }) },
    _frameMembrane: { origin: { x: 0, z: 0 } }, _renderGraph: { render: () => survey(root) },
  });
  Object.assign(data, { presentationEntityId: entity.id, presentationOccupantGeneration: 3,
    geometryPending: true });
  const change = data.updateLod;
  let transitions = 0;
  data.updateLod = level => { transitions++; change(level); };
  root.position.set(372, 0, -250);
  camera.position.set(-158, -7, 25);
  scene.add(root);
  const draw = () => owner._renderPostRoute(POST_PROCESS_ROUTE.GRAPH, scene, camera);
  const hold = getLoadSession(state).holds;
  hold.graphPublicationFrozen = true;
  const near = draw();
  assert.equal(transitions, 0, 'the opening retains its prepared subjects');
  hold.graphPublicationFrozen = false;
  beginRenderEntityFrame(frame);
  assert.equal(frame.records.length, 0);
  root.visible = false;
  draw();
  assert.equal(transitions, 0, 'a hidden body stays behind the admission gate');
  assert.equal(root.visible, false);
  root.visible = true;
  const far = draw();
  assert.equal(data.geometryPending, true, 'selecting visible leaves does not certify pending geometry');
  assert.equal(root.visible, true);
  data.geometryPending = false;
  assert.equal(far.parts.length, 3);
  assert.ok(far.triangles < near.triangles * 0.2);
  const leaf = root.getObjectByName('Repair_Shutter_Distant');
  assert.ok(leaf.matrixWorld.elements[12] > 360, 'the first draw uses the shutter hinge world pose');
  assert.deepEqual(draw(), far);
  assert.equal(transitions, 1);
  camera.position.copy(root.position).y = 60;
  assert.deepEqual(draw(), near);
  assert.equal(transitions, 2);
  camera.position.set(-158, -7, 25);
  // A pose-query member has already had a level selected this frame.
  classifyRenderEntity(frame, entity, root, false);
  draw();
  assert.equal(transitions, 2);
  beginRenderEntityFrame(frame);
  root.removeFromParent();
  draw();
  assert.equal(transitions, 2, 'detached roots no longer follow this camera');
  scene.add(root);
  assert.deepEqual(draw(), far);
  assert.equal(transitions, 3);
  data.detachAuthoredMotion();
  camera.position.copy(root.position).y = 60;
  draw();
  assert.equal(transitions, 3);
});
