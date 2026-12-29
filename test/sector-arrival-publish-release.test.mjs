// A gate jump stays in flight and re-arms publication after its short arrival settle.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  SECTOR_ARRIVAL_PUBLISH_HOLD_SECONDS,
  armSectorArrivalPublishRelease,
  render,
  releaseDeferredPipelineAdmissionsAfterVeil,
} from '../src/render/renderer.js';
import { isLoadingHullUpgradeJob } from '../src/render/partsLibrary.js';
import { FORCED_FRAME_BUDGET_MS, noteForcedFrameSpend } from '../src/render/decodeTasks.js';
import { ensureLoadSession, getLoadSession } from '../src/core/loadSession.js';
import { openingResourceRosterFor } from '../src/render/openingAdmission.js';
import { buildScenePlan } from '../src/render/openingScenePlan.js';
import { createOpeningSubmissionReceipt, stampOpeningSubmissionPackage } from '../src/render/openingSubmissionPlan.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

const flightOwner = (simTime, overrides = {}) => ({
  state: {
    mode: 'flight',
    simTime,
    render: {
      resumeDeferredPipelineAdmissions: () => ({ skipped: true }),
      ...overrides,
    },
  },
});

test('a sector arrival re-arms publication after its short relative settle', () => {
  const owner = flightOwner(6);
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), true);
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);

  armSectorArrivalPublishRelease(owner);
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);
  owner.state.simTime += SECTOR_ARRIVAL_PUBLISH_HOLD_SECONDS;
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), true,
    'the destination publishes even when the jump came early in flight');
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);
});

test('the hulls-only cohort admits the destination station, not only ships', () => {
  const station = { type: 'station', data: { stationTypeId: 'trade_hub' } };
  assert.equal(isLoadingHullUpgradeJob({ entity: station }), true,
    'the station is the body the arriving player steers toward');
  assert.equal(isLoadingHullUpgradeJob({ entity: { type: 'ship' } }), true);
  assert.equal(isLoadingHullUpgradeJob({ entity: { isPlayer: true, type: 'wreck' } }), true);
  // Authored `fx` places are exactly the leftover compiles the cohort exists to defer.
  assert.equal(isLoadingHullUpgradeJob({ entity: { type: 'fx', data: { placeId: 'place_lane_pin' } } }), false);
  assert.equal(isLoadingHullUpgradeJob({ entity: { type: 'asteroid' } }), false);
  assert.equal(isLoadingHullUpgradeJob(null), false);
});

test('Helios → Ceres → Pallas draws the destination after the old sector releases its program', async () => {
  const scene = new THREE.Scene();
  const programs = new Map();
  const draws = [];
  const state = { mode: 'flight', world: { currentSectorId: 'helios', enterSerial: 1 }, render: {},
    playerId: 1, entities: new Map([[1, { id: 1, alive: true, type: 'ship', isPlayer: true }],
      [2, { id: 2, alive: true, type: 'station' }]]) };
  const renderer = {
    info: { get programs() { return [...programs.values()]; }, memory: {}, render: { calls: 0 } },
    properties: { get: material => ({ currentProgram: programs.get(material) }) },
  };
  const owner = Object.assign(Object.create(render), {
    state, renderer, scene, cam: { obj: new THREE.PerspectiveCamera() }, _dynamicBuffers: { arm: () => null },
    _renderGraph: { sceneTarget: {}, openingProgramMaterials: () => [] },
    _meshes: new Map(), _shadowDepthEnabled: () => false, _collectOpeningDerivedPoolRoots: () => [],
    _renderPostRoute() { draws.push(state.world.currentSectorId); return true; },
  });
  const session = ensureLoadSession(owner, state);
  function attach(id) {
    const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    stampOpeningSubmissionPackage(root, { producer: 'hull', id });
    scene.add(root);
    programs.set(root.material, { cacheKey: id });
    return root;
  }
  owner._meshes.set(1, attach('pilot'));
  let station = attach('helios');
  owner._meshes.set(2, station);
  const capture = () => buildScenePlan(owner, {
    state, scene, cam: owner.cam, openingRoster: () => openingResourceRosterFor(owner, state, scene),
    openingSubmissionCamera: () => null, route: 'renderGraph',
  });
  const it = capture();
  let step;
  do { step = it.next(); } while (!step.done);
  session.picture.plan = step.value;
  session.picture.receipt = createOpeningSubmissionReceipt(renderer, step.value);
  session.picture.firstDrawSubmittedAt = session.paint.firstPlayableFrameAt = 123;
  let resumed = 0;
  state.render.resumeDeferredPipelineAdmissions = () => { resumed++; };
  await armSectorArrivalPublishRelease(owner);
  const first = session.currentRequirement();
  const originalAttempt = first.deferredAttempt();
  // A second jump to the same sector lands before the first can submit.
  state.world.enterSerial++;
  await armSectorArrivalPublishRelease(owner, capture);
  assert.equal(resumed, 0, 'preparation alone cannot lift the hold');
  assert.equal(owner.drawPreparedFrame(), true);
  assert.equal(resumed, 1, 'the current serial owns the actual draw');
  assert.equal(session.holds.firstFlightDeferred, false);
  assert.equal(first.deferredActive(originalAttempt), false);
  for (const id of ['ceres', 'pallas']) {
    state.world.currentSectorId = id;
    state.world.enterSerial++;
    scene.remove(station);
    programs.delete(station.material);
    station = attach(id);
    owner._meshes.set(2, station);
    if (id === 'pallas') programs.delete(station.material);
    await armSectorArrivalPublishRelease(owner, capture);
    if (id === 'pallas') {
      assert.equal(owner.drawPreparedFrame(), false, 'a missing destination binding still blocks');
      assert.equal(session.currentRequirement().submittedKey(), null);
      assert.equal(session.picture.preSubmitValidation.missingProgramBindings.length, 1);
      programs.set(station.material, { cacheKey: id });
    }
    assert.equal(owner.drawPreparedFrame(), true, 'only the destination and pilot are owed');
    assert.equal(session.currentRequirement().submittedKey()?.arrival, id);
  }
  assert.deepEqual(draws, ['helios', 'ceres', 'pallas']);
  const receipt = session.picture.receipt;
  const serial = state.world.enterSerial;
  const stale = armSectorArrivalPublishRelease(owner, capture, () => serial === state.world.enterSerial);
  state.world.enterSerial++;
  await stale;
  assert.equal(session.picture.receipt === receipt, true, 'a superseded capture cannot replace a successor');
  assert.equal(session.currentRequirement().submittedKey()?.arrival, 'pallas');
});
