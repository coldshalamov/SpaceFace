import assert from 'node:assert/strict';
import test from 'node:test';

import { getLoadSession, bootLedger } from '../src/core/loadSession.js';
import {
  hardAdmissionGateNames,
  pendingHardAdmissionGates,
  waitForOpeningFirstPicture,
} from '../src/render/pipelineReadiness.js';
import { releaseDeferredPipelineAdmissionsAfterVeil } from '../src/render/renderer.js';
import { createFlightCook } from '../src/render/flightCook.js';
import { createRevealAdmission } from '../src/ui/loadingPresenter.js';

test('explicit opening publishers keep the veil up until all are ready without a second compile', async () => {
  const publishers = ['hull', 'rock', 'exhaust'].map(() => Promise.withResolvers());
  let time = 0;
  const owner = {
    state: {
      mode: 'loading',
      world: { currentSectorId: 'helios', enterSerial: 1 },
      render: { admissionRunGeneration: 1 },
    },
    renderer: { compile() { assert.fail('no second compile at reveal'); } },
  };
  const renderState = owner.state.render;
  const cook = createFlightCook(owner, {
    state: owner.state, renderer: owner.renderer, captureLiveSectorCookStale: () => () => false,
  });
  const reveal = createRevealAdmission({
    now: () => time,
    drainCapMs: 1,
    readHardPending: () => pendingHardAdmissionGates(renderState, 1),
  });
  const gateStarted = Promise.withResolvers();
  Object.assign(renderState, {
    renderer: owner.renderer,
    prepareOpeningFirstPicture: async () => true,
    // 7db21137d5: publication refuses incomplete pictures — the plan must carry its (here
    // empty) draw-leaf census so membership freezes and the sector unit can complete.
    captureOpeningSubmissionPlan: () => ({ complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [] }),
    drainOpeningSubmissionPlan: async (plan, options) => {
      // The real drain completes the shadow unit on the originating requirement (its stamped
      // receipt); publication now refuses pictures with any unit still pending (7db21137d5).
      options?.originatingRequirement?.completeUnit('shadow', { contextEpoch: null });
      return { ok: true };
    },
    prepareOpeningGpuResources: async () => ({ skipped: false }),
    preparePostOpeningPipelines() {
      const gate = cook.finish(publishers.map(row => row.promise));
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
    time = 50;
    publishers[0].resolve();
    publishers[2].resolve();
    await Promise.resolve();
    assert.equal(reveal.settled(), false, 'the soft reveal cap cannot release an unfinished publisher');
    assert.equal(getLoadSession(renderState).picture.ready, false);
  } finally {
    publishers[1].resolve();
  }
  assert.equal(await opening, true);
  assert.equal(reveal.settled(), true);
  assert.equal(bootLedger.spans().find(({ name }) => name === 'postOpeningPipelines').kind, 'compile');
  assert.equal(bootLedger.open().includes('postOpeningPipelines'), false);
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
