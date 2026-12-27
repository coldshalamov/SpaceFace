import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bootLedger, getLoadSession } from '../src/core/loadSession.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { isInitialAuthoredCompositionEntity } from '../src/render/partsLibrary.js';
import { createOpeningLoadingAdmission, admitRequiredOpeningShipMeshes, waitForOpeningFirstPicture } from '../src/render/pipelineReadiness.js';

function fixture() {
  const ships = Array.from({ length: 4 }, (_, i) => ({ id: i + 1, type: 'ship', alive: true,
    isPlayer: i === 0, pos: { x: i * 4, z: 0 }, radius: 12, data: { defId: 'ship_kestrel' } }));
  const state = { mode: 'loading', playerId: 1, entityList: ships,
    entities: new Map(ships.map((ship) => [ship.id, ship])),
    world: { currentSectorId: 'opening', enterSerial: 1 },
    render: { admissionRunGeneration: 1, renderer: {} } };
  const cohort = createOpeningLoadingAdmission({ entities: state.entityList,
    isRequired: (entity) => isInitialAuthoredCompositionEntity(entity, state) });
  const factory = createVisualFactory();
  const scene = new THREE.Scene();
  const roots = new Map();
  const pending = ships.map(() => Promise.withResolvers());
  for (const [i, ship] of ships.entries()) {
    const root = factory.build(ship);
    assert.ok(root);
    root.userData.authoredAssetState = 'awaiting-authored-admission';
    root.userData.requestAuthoredUpgrade = async () => {
      await pending[i].promise;
      root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
      root.userData.authoredAssetState = 'authored';
    };
    ship.mesh = root; ship.view = { root }; roots.set(ship.id, root); scene.add(root);
  }
  Object.assign(state.render, {
    beginOpeningLoadingAdmission: async () => true,
    prepareRequiredOpeningShipMeshes: ({ isActive }) => admitRequiredOpeningShipMeshes(cohort, {
      isActive, render: state.render, rootFor: (entity) => roots.get(entity.id),
      isBound: (entity, root) => roots.get(entity.id) === root && entity.mesh === root
        && entity.view?.root === root && root.parent === scene,
      admit: (_entity, root) => root.userData.requestAuthoredUpgrade(),
    }),
    prepareOpeningFirstPicture: async () => true,
    // A captured plan always lists its draw leaves; this stub draws none of its own. The real
    // drain reports the shadow pass, and publication refuses a picture missing it (7db21137d5).
    captureOpeningSubmissionPlan: () => ({ complete: true, drawLeaves: [], firstPlayablePipelineSet: { complete: true } }),
    drainOpeningSubmissionPlan: async (_plan, { originatingRequirement }) => {
      originatingRequirement.completeUnit('shadow', { contextEpoch: state.contextRestoreSeq });
      return { ok: true };
    },
    prepareOpeningGpuResources: async () => ({ skipped: false }),
  });
  return { state, ships, pending };
}

test('opening roster ship bodies hold first picture until the fourth bound body is admitted', async () => {
  const { state, pending } = fixture();
  const opening = waitForOpeningFirstPicture(state);
  for (let i = 0; i < 3; i++) pending[i].resolve();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(getLoadSession(state).picture.ready, false);
  assert.ok(bootLedger.open().includes('required-meshes'));
  assert.equal(bootLedger.spans().find((span) => span.name === 'required-meshes').kind, 'decode');
  pending[3].resolve();
  assert.equal(await opening, true);
  assert.equal(getLoadSession(state).picture.ready, true);
});

test('an asset error keeps the bound ship fallback and releases the opening', async () => {
  const { state, pending } = fixture();
  const opening = waitForOpeningFirstPicture(state);
  pending[0].reject(new Error('ship asset failed'));
  for (let i = 1; i < 4; i++) pending[i].resolve();
  assert.equal(await opening, true);
  assert.equal(getLoadSession(state).picture.ready, true);
  assert.ok(getLoadSession(state).census.cookLedger.some(row => /ship asset failed/.test(row.reason)));
});

test('the cook can recover a timed-out Wasp with no resident hull before publication', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, ships, pending } = fixture();
  const wasp = ships[1];
  wasp.data.defId = 'ship_wasp';
  const root = wasp.mesh;
  root.clear();
  const session = getLoadSession(state.render);
  const cohort = session.opening.loadingAdmission = createOpeningLoadingAdmission({
    entities: [wasp], isRequired: () => true,
  });
  const attempt = () => admitRequiredOpeningShipMeshes(cohort, {
    render: state.render, rootFor: () => root, isBound: () => wasp.mesh === root,
    admit: () => root.userData.requestAuthoredUpgrade(),
  });
  const first = attempt();
  t.mock.timers.tick(4000);
  await first;
  assert.equal(cohort.usesResidentShip(root), false, 'an empty root must stay on the upgrade queue');
  assert.equal(session.picture.shipAdmissions?.size ?? 0, 0);
  pending[1].resolve();
  await Promise.resolve();
  await attempt();
  assert.equal(root.userData.authoredAssetState, 'authored');
  assert.equal(session.picture.shipAdmissions.get('ship:2').root, root);
});

test('a hung player upgrade cannot hold the roster beyond the shared four second wait', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, pending } = fixture();
  const opening = waitForOpeningFirstPicture(state);
  for (let i = 1; i < 4; i++) pending[i].resolve();
  for (let i = 0; i < 16; i++) await Promise.resolve();
  t.mock.timers.tick(3999);
  assert.equal(getLoadSession(state).picture.ready, false);
  t.mock.timers.tick(1);
  assert.equal(await opening, true);
  assert.ok(getLoadSession(state).census.cookLedger.some(row => /ship 1 .*timed out/.test(row.reason)));
  pending[0].resolve();
});
