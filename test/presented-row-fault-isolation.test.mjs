import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { render, disposeRendererOwnedResources } from '../src/render/renderer.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { globalLawArenaDressing } from '../src/render/lawArenaDressing.js';

function place(t) {
  t.mock.method(console, 'warn', () => {});
  let clock = 1000;
  t.mock.method(performance, 'now', () => clock);
  const sim = createSimulation({ seed: 621, systems: [] });
  const { state } = sim;
  const entity = sim.spawn({ type: 'place', alive: true, pos: { x: 0, z: 0 }, radius: 10, data: {} });
  const scene = new THREE.Scene(), mesh = new THREE.Group();
  state.render = { scene, renderer: {}, admissionRunGeneration: 1 };
  Object.assign(mesh.userData, { lod: { level: 'lod0', resolve: () => 'lod0' }, updateLod() {},
    _appliedLodLevel: 'lod0' });
  const query = { visibleCount: 1, visibleSlots: [0], visibleGenerations: [1], hiddenCount: 0,
    hiddenSlots: [0], hiddenGenerations: [1], candidateCount: 1, culledCount: 0, newlyVisibleCount: 0 };
  const view = Object.assign(Object.create(render), {
    state, scene, renderer: {}, _meshes: new Map([[entity.id, mesh]]), _meshesVersion: 0,
    _frameMembrane: { toLocal: p => p, origin: { x: 0, z: 0 } }, _shadowPolicyOptions: () => ({}),
    _presentationWorld: { alive: [1], slotGenerations: [1], meshRefs: [mesh], entityIds: [entity.id], flags: [0],
      entityRefs: [entity], dirtyMasks: [0], radii: [entity.radius], boundCount: 1,
      refreshVisibleEntity() {}, clearDirty() {}, poseHasDelta: () => true },
    _presentationQueryOptions: {}, _presentationQueries: { query: () => query },
    _entityViewCullBounds: () => ({ x: 0, z: 0, halfX: 1e4, halfZ: 1e4, glassHalfX: 1e4, glassHalfZ: 1e4 }),
    _applyPresentationPose: (_slot, root) => { root.position.x = entity.pos.x; return true; },
    _hasCompletedPresentationPose: () => true, _entityFrame: createRenderEntityFrame(),
    _entityViewDiagnostics: {}, _hlodDiagnostics: {}, viewport: { width: 1280, height: 720 },
    _presentationFrameDt: 1 / 60,
  });
  t.after(() => { disposeRendererOwnedResources(view); sim.dispose(); });
  return { view, entity, mesh, query, advance: ms => { clock += ms; } };
}

test('a mesh follows its body while its authored motion throws, and the motion heals', t => {
  const { view, entity, mesh, advance } = place(t);
  let calls = 0, broken = true;
  mesh.userData.updateAuthoredMotion = () => { calls++; if (broken) throw new Error('bad animation'); };
  for (let i = 1; i <= 10; i++) {
    entity.pos.x = i * 7;
    view.syncEntityViews(1);
    assert.equal(mesh.position.x, entity.pos.x);
    assert.equal(mesh.visible, true);
    advance(16);
  }
  assert.equal(calls, 1, 'the faulted stage rests instead of throwing every frame');
  for (let i = 0; i < 4; i++) { advance(40000); view.syncEntityViews(1); }
  assert.equal(calls, 5, 'repeated faults never park the stage for the sector');
  broken = false;
  advance(40000);
  view.syncEntityViews(1);
  view.syncEntityViews(1);
  assert.equal(calls, 7, 'one good run clears the rest period');
});

test('a throwing detail switch or shadow policy leaves pose and motion running', t => {
  const { view, entity, mesh } = place(t);
  let motion = 0;
  mesh.userData.updateAuthoredMotion = () => motion++;
  mesh.userData._appliedLodLevel = 'none';
  mesh.userData.updateLod = () => { throw new Error('bad detail level'); };
  view._shadowSettingOn = true;
  view._syncShadowCasterPolicyChecked = () => { throw new Error('bad shadow policy'); };
  for (let i = 1; i <= 5; i++) {
    entity.pos.x = i * 7;
    view.syncEntityViews(1);
    assert.equal(mesh.position.x, entity.pos.x);
  }
  assert.equal(motion, 5);
});

test('a body whose motion faulted still hides when it leaves the picture', t => {
  const { view, mesh, query } = place(t);
  mesh.userData.updateAuthoredMotion = () => { throw new Error('bad animation'); };
  view.syncEntityViews(1);
  Object.assign(query, { visibleCount: 0, hiddenCount: 1 });
  let posed = 0;
  view._applyPresentationPose = () => { posed++; return true; };
  view.syncEntityViews(1);
  assert.equal(posed, 1);
});

test('a throwing room effect cannot stop the ship pass', t => {
  const { view, entity, mesh } = place(t);
  t.mock.method(globalLawArenaDressing, 'updateRoom', () => { throw new Error('bad room'); });
  for (let i = 1; i <= 3; i++) {
    entity.pos.x = i * 7;
    view.syncEntityViews(1);
    assert.equal(mesh.position.x, entity.pos.x);
  }
  assert.equal(view.state.render.laneFaults['presentedTail.law-arena-room'].faults, 1);
});

test('throwing place views and floor batches cost one effect, not the frame', t => {
  t.mock.method(console, 'warn', () => {});
  const boom = () => { throw new Error('bad presenter'); };
  const view = Object.assign(Object.create(render), {
    state: { mode: 'flight', simTime: 1, render: {}, entities: { get: boom },
      world: { currentSectorId: 'sector_sedna_dark' } },
    _contextLost: false, _racingCourseView: { frame: boom }, _passageView: { frame: boom },
    _presentationPublisher: { consume: () => ({}) }, _notePicturePresent() {},
    _prepareFrameExtent: () => true, _bindPresentedRows() {}, _maintainPresentedWorld() {},
    _posePresentedCamera: (_alpha, clock) => clock, _prepareWorldLighting() {}, _preparePresentedShadows() {},
    _advanceFoundrySet: boom, scene: { get userData() { return boom(); } }, _frameShadowCastRadius: 100,
  });
  for (let i = 0; i < 3; i++) assert.equal(view.prepareFrame(1, 1 / 60, null), true);
  const faults = Object.keys(view.state.render.laneFaults);
  for (const label of ['racing-course', 'passage', 'sedna-street', 'frontier-landmark', 'foundry-set']) {
    assert.ok(faults.includes('presentedTail.' + label), label + ' is recorded under its own label');
  }
});
