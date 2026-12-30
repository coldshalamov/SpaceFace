// The rehearsal draw and the receipt recapture before a launch's first picture belong to that
// launch: a second launch on the same renderer gets its own attempt.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { render } from '../src/render/renderer.js';
import { ensureLoadSession, replaceLoadSession } from '../src/core/loadSession.js';
import { createOpeningSubmissionReceipt, stampOpeningSubmissionPackage } from '../src/render/openingSubmissionPlan.js';
import { openingResourceRosterFor } from '../src/render/openingAdmission.js';
import { buildScenePlan } from '../src/render/openingScenePlan.js';

test('each launch rehearses its first draw once and recaptures late extras once', () => {
  const scene = new THREE.Scene();
  const programs = new Map();
  let rehearsals = 0;
  let target = null;
  const renderer = {
    info: { get programs() { return [...programs.values()]; }, memory: {}, render: { calls: 0 } },
    properties: { get: (material) => ({ currentProgram: programs.get(material) }) },
    getRenderTarget: () => target,
    setRenderTarget(next) { target = next; },
    render() { rehearsals++; },
  };
  const state = {
    mode: 'flight', world: { currentSectorId: 'helios', enterSerial: 1 }, render: {}, playerId: 1,
    entities: new Map([[1, { id: 1, alive: true, type: 'ship', isPlayer: true }]]),
  };
  const owner = Object.assign(Object.create(render), {
    state, renderer, scene, cam: { obj: new THREE.PerspectiveCamera() }, _dynamicBuffers: { arm: () => null },
    _renderGraph: { sceneTarget: new THREE.WebGLRenderTarget(4, 4), openingProgramMaterials: () => [] },
    _meshes: new Map(), _shadowDepthEnabled: () => false, _collectOpeningDerivedPoolRoots: () => [],
    _renderPostRoute: () => false,
  });
  const pilot = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  stampOpeningSubmissionPackage(pilot, { producer: 'hull', id: 'pilot' });
  scene.add(pilot);
  owner._meshes.set(1, pilot);
  programs.set(pilot.material, { cacheKey: 'pilot' });
  let session = ensureLoadSession(owner, state);

  function preparePicture() {
    const steps = buildScenePlan(owner, {
      state, scene, cam: owner.cam, openingRoster: () => openingResourceRosterFor(owner, state, scene),
      openingSubmissionCamera: () => null, route: 'renderGraph',
    });
    let step;
    do { step = steps.next(); } while (!step.done);
    session.picture.plan = step.value;
    session.picture.receipt = createOpeningSubmissionReceipt(renderer, step.value);
  }
  let extras = 0;
  // A program that links after the receipt was captured is an extra the gate must absorb once.
  function drawWithLateProgram() {
    const captured = session.picture.receipt;
    programs.set({}, { cacheKey: `late-${++extras}` });
    owner.drawPreparedFrame();
    return session.picture.receipt !== captured;
  }

  for (const launch of [1, 2]) {
    if (launch > 1) session = replaceLoadSession(owner, state, { reason: 'next-launch' });
    preparePicture();
    owner.drawPreparedFrame();
    assert.equal(rehearsals, launch, `launch ${launch} rehearses its first draw`);
    assert.equal(drawWithLateProgram(), true, `launch ${launch} absorbs late extras`);
    assert.equal(drawWithLateProgram(), false, 'only once per launch');
    assert.equal(rehearsals, launch, 'a held first frame does not rehearse again');
  }
});
