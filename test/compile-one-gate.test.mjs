import assert from 'node:assert/strict';
import test from 'node:test';

import { getLoadSession, bootLedger } from '../src/core/loadSession.js';
import {
  hardAdmissionGateNames,
  pendingHardAdmissionGates,
  registerPostOpeningPipelineGate,
  waitForOpeningFirstPicture,
} from '../src/render/pipelineReadiness.js';
import {
  POST_PROCESS_ROUTE,
  releaseDeferredPipelineAdmissionsAfterVeil,
  render,
} from '../src/render/renderer.js';
import { createRevealAdmission } from '../src/ui/loadingPresenter.js';

test('the live post route issues the entire opening cohort before the veil can lift', async () => {
  const subjects = [{ name: 'hull' }, { name: 'rock' }, { name: 'exhaust' }];
  const calls = [];
  const finishes = [];
  const allIssued = Promise.withResolvers();
  const flightTarget = {};
  let target = null;
  let time = 0;
  const owner = {
    state: {
      mode: 'loading',
      world: { currentSectorId: 'helios', enterSerial: 1 },
      render: { admissionRunGeneration: 1 },
    },
    scene: {},
    cam: { obj: {} },
    _renderGraph: { sceneTarget: flightTarget },
    _compilePostRoute: render._compilePostRoute,
    renderer: {
      setRenderTarget(next) { target = next; },
      getRenderTarget() { return target; },
      compileAsync(subject, camera, scene) {
        assert.equal(target, flightTarget);
        assert.equal(camera, owner.cam.obj);
        assert.equal(scene, owner.scene);
        calls.push(subject.name);
        const deferred = Promise.withResolvers();
        finishes.push(deferred.resolve);
        if (finishes.length === subjects.length) allIssued.resolve();
        return deferred.promise;
      },
    },
  };
  const renderState = owner.state.render;
  const reveal = createRevealAdmission({
    now: () => time,
    drainCapMs: 1,
    readHardPending: () => pendingHardAdmissionGates(renderState, 1),
  });
  const gateStarted = Promise.withResolvers();
  Object.assign(renderState, {
    renderer: owner.renderer,
    prepareOpeningFirstPicture: async () => true,
    captureOpeningSubmissionPlan: () => ({ complete: true, firstPlayablePipelineSet: { complete: true } }),
    drainOpeningSubmissionPlan: async () => ({ ok: true }),
    prepareOpeningGpuResources: async () => ({ skipped: false }),
    preparePostOpeningPipelines() {
      const gate = registerPostOpeningPipelineGate(renderState, () => render._admitPostOpeningColor.call(
        owner, { programSubjects: subjects }, POST_PROCESS_ROUTE.GRAPH, {
          stampSubjectEnv: () => {},
          whileRevealed: (_subject, issue) => issue(),
        },
      ));
      gateStarted.resolve();
      return gate;
    },
  });
  const opening = waitForOpeningFirstPicture(owner.state);
  await Promise.race([gateStarted.promise, opening.then(() => assert.fail('opening skipped the compile gate'))]);

  assert.deepEqual(hardAdmissionGateNames(renderState, 1), ['post-opening-pipelines']);
  assert.ok(bootLedger.open().includes('postOpeningPipelines'));
  assert.equal(reveal.settled(), false);
  try {
    await Promise.race([allIssued.promise, opening.then(() => assert.fail('opening finished before issue'))]);
    assert.deepEqual(calls, ['hull', 'rock', 'exhaust']);
    time = 50;
    finishes[0]();
    finishes[2]();
    await Promise.resolve();
    assert.equal(reveal.settled(), false, 'the soft reveal cap cannot release an unfinished compile');
    assert.equal(getLoadSession(renderState).picture.ready, false);
  } finally {
    for (const finish of finishes) finish();
  }
  assert.equal(await opening, true);
  assert.equal(reveal.settled(), true);
  assert.equal(bootLedger.spans().find(({ name }) => name === 'postOpeningPipelines').kind, 'compile');
  assert.equal(bootLedger.open().includes('postOpeningPipelines'), false);
  assert.equal(target, null, 'warm-up restores the original render target');
});

test('the first frame after the veil resumes pipeline publication once at sim time zero', () => {
  const calls = [];
  const owner = {
    state: {
      mode: 'flight', simTime: 0,
      render: { resumeDeferredPipelineAdmissions: (options) => calls.push(options) },
    },
  };
  const session = getLoadSession(owner);
  session.veil.holdsSim = true;
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);
  session.veil.holdsSim = false;
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), true);
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);
  assert.deepEqual(calls, [{ force: true }]);
});
