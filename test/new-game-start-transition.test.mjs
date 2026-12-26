import assert from 'node:assert/strict';
import test from 'node:test';

import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import {
  describeGameStartFailure,
  runNewGameStartTransition,
} from '../src/core/newGameStartTransition.js';
import { openingFirstPictureIsReady, waitForOpeningFirstPictureWithSingleOwnerRetry } from '../src/render/pipelineReadiness.js';
import { deferred } from './helpers/deferred.mjs';

test('fresh New Game prepares the player and world before waiting for authored assets', async () => {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  const library = deferred();
  const timeline = [];
  let playerId = 0;
  let flights = 0;

  const transition = runNewGameStartTransition({
    guard,
    token,
    prepareRun() {
      playerId = 1;
      timeline.push('prepare:player-world');
    },
    waitForLibrary() {
      timeline.push('wait:library');
      return library.promise;
    },
    waitForVisuals() {
      timeline.push('wait:visuals');
      return true;
    },
    waitForWarmup() {
      timeline.push('wait:warmup');
      return true;
    },
    waitForGpuResources() {
      timeline.push('wait:gpu-resources');
      return true;
    },
    enterFlight() {
      flights += 1;
      timeline.push('enter:flight');
    },
  });

  await settle();
  assert.equal(playerId, 1, 'loading must already have a canonical player/world');
  assert.deepEqual(timeline, ['prepare:player-world', 'wait:library']);
  assert.equal(flights, 0, 'flight must remain gated while authored assets are pending');

  library.resolve(true);
  assert.deepEqual(await transition, { stale: false, enteredFlight: true });
  assert.equal(flights, 1);
  assert.deepEqual(timeline, [
    'prepare:player-world', 'wait:library', 'wait:visuals', 'wait:warmup',
    'wait:gpu-resources', 'enter:flight',
  ]);
});

test('New Game yields a presentation frame only at the start and before flight hand-off, and reports truthful stages', async () => {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  const timeline = [];

  const result = await runNewGameStartTransition({
    guard,
    token,
    reportProgress(stage) {
      timeline.push(`progress:${stage.id}:${stage.progress}`);
    },
    yieldForPresentation() {
      timeline.push('yield:presentation');
    },
    prepareRun() {
      timeline.push('prepare:player-world');
    },
    waitForLibrary() {
      timeline.push('wait:library');
      return true;
    },
    waitForVisuals() {
      timeline.push('wait:visuals');
      return true;
    },
    waitForWarmup() {
      timeline.push('wait:warmup');
      return true;
    },
    waitForGpuResources() {
      timeline.push('wait:gpu-resources');
      return true;
    },
    enterFlight() {
      timeline.push('enter:flight');
    },
  });

  assert.deepEqual(result, { stale: false, enteredFlight: true });
  // The cook's middle gates no longer pay a paint boundary each: progress emits ride the
  // loading presenter's own paint loop, so only the entry into preparation and the final
  // hand-off keep a yield (load-veil-cuts, 2026-12-07).
  assert.deepEqual(timeline, [
    'progress:preparing-run:0.08',
    'yield:presentation',
    'prepare:player-world',
    'progress:authored-library:0.25',
    'wait:library',
    'progress:authored-visuals:0.5',
    'wait:visuals',
    'progress:render-pipelines:0.78',
    'wait:warmup',
    'progress:gpu-resources:0.9',
    'wait:gpu-resources',
    'progress:entering-flight:0.96',
    'yield:presentation',
    'enter:flight',
  ]);
});

function supersededOpening({ admitShadow = true } = {}) {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  const ownerFailure = Object.assign(new Error('owner superseded before upload'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  });
  const calls = { sector: 0, prepareRun: 0, submission: 0, flight: 0 };
  const state = {
    mode: 'loading',
    contextRestoreSeq: 0,
    world: { currentSectorId: 'helios', enterSerial: 1 },
    render: {
      admissionRunGeneration: token.generation,
      beginOpeningLoadingAdmission: async () => {},
      prepareLiveSectorBeforeFlight: () => {
        calls.sector += 1;
        return calls.sector === 1
          ? Promise.reject(ownerFailure)
          : { skipped: false, opening: { settled: true } };
      },
      prepareOpeningFirstPicture: async () => true,
      captureOpeningSubmissionPlan: () => ({
        complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [{ id: 'pilot' }],
      }),
      drainOpeningSubmissionPlan: async (plan, { originatingRequirement, strict }) => {
        calls.submission++;
        assert.equal(strict, true);
        const epoch = { contextEpoch: state.contextRestoreSeq };
        for (const leaf of plan.drawLeaves) {
          assert.ok(originatingRequirement.completeUnit('leaf:' + leaf.id, epoch));
        }
        if (admitShadow) assert.ok(originatingRequirement.completeUnit('shadow', epoch));
        return { ok: true };
      },
      prepareOpeningGpuResources: async () => ({ skipped: false }),
    },
  };

  const transition = runNewGameStartTransition({
    guard,
    token,
    prepareRun: () => { calls.prepareRun += 1; },
    waitForLibrary: () => true,
    waitForVisuals: () => true,
    waitForWarmup: () => true,
    waitForGpuResources: () => waitForOpeningFirstPictureWithSingleOwnerRetry(state, {
      isActive: () => guard.isCurrent(token),
      isTransitionCurrent: () => guard.isCurrent(token),
    }),
    enterFlight: () => {
      assert.ok(openingFirstPictureIsReady(state));
      calls.flight += 1;
      state.mode = 'flight';
    },
  });

  return { calls, state, transition };
}

test('one superseded opening owner gets a fresh gate, then exactly one flight handoff', async () => {
  const { calls, transition } = supersededOpening();
  assert.deepEqual(await transition, { stale: false, enteredFlight: true });
  assert.deepEqual(calls, { sector: 2, prepareRun: 1, submission: 1, flight: 1 });
});

test('an incomplete retry reports only the missing shadow and cannot enter flight', async () => {
  const { calls, state, transition } = supersededOpening({ admitShadow: false });
  await assert.rejects(transition, error => {
    assert.equal(error.code, 'OPENING_PLAN_INCOMPLETE');
    assert.match(error.message, /\(shadow:pending\)/);
    return true;
  });
  assert.equal(openingFirstPictureIsReady(state), false);
  assert.deepEqual(calls, { sector: 2, prepareRun: 1, submission: 1, flight: 0 });
});

test('repeated New Game starts admit only the latest transition to flight', async () => {
  const guard = createRunTransitionGuard();
  const firstLibrary = deferred();
  const secondLibrary = deferred();
  const entered = [];

  const firstToken = guard.begin('new-game:first');
  const first = runFixture(firstToken, 'first', firstLibrary.promise);
  await settle();

  const secondToken = guard.begin('new-game:second');
  const second = runFixture(secondToken, 'second', secondLibrary.promise);
  await settle();

  secondLibrary.resolve(true);
  assert.deepEqual(await second, { stale: false, enteredFlight: true });
  firstLibrary.resolve(true);
  assert.deepEqual(await first, { stale: true, enteredFlight: false });
  assert.deepEqual(entered, ['second'], 'the stale first click must never publish flight');

  function runFixture(token, id, libraryPromise) {
    return runNewGameStartTransition({
      guard,
      token,
      prepareRun() {},
      waitForLibrary: () => libraryPromise,
      waitForVisuals: () => true,
      waitForWarmup: () => true,
      enterFlight: () => entered.push(id),
    });
  }
});

test('authored-library failure remains fail-closed and yields retryable player copy', async () => {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  let prepared = 0;
  let discarded = 0;
  let flights = 0;

  await assert.rejects(
    runNewGameStartTransition({
      guard,
      token,
      prepareRun: () => { prepared += 1; },
      discardRun: () => { discarded += 1; },
      waitForLibrary: () => false,
      waitForVisuals: () => true,
      waitForWarmup: () => true,
      enterFlight: () => { flights += 1; },
    }),
    (error) => {
      assert.equal(error.code, 'AUTHORED_LIBRARY_UNAVAILABLE');
      assert.equal(error.stage, 'authored-library');
      assert.equal(error.retryable, true);
      const failure = describeGameStartFailure(error);
      assert.deepEqual(failure, {
        code: 'AUTHORED_LIBRARY_UNAVAILABLE',
        stage: 'authored-library',
        retryable: true,
        text: 'The authored starter ship could not be loaded. Try again. Your saves are unchanged.',
        error: error.message,
        causes: [error.message],
        bytes: null,
      });
      return true;
    },
  );
  assert.equal(prepared, 1, 'the run must have a deterministic player/world before the gate settles');
  assert.equal(discarded, 1, 'a current failed start must discard its staged player/world before returning to menu');
  assert.equal(flights, 0, 'asset failure must never enter flight or permit procedural fallback');
});

test('a rejected graphics operation retains its stage and original driver error', async () => {
  const guard = createRunTransitionGuard();
  const cause = new Error('FRAMEBUFFER_UNSUPPORTED: opening HDR attachment');
  const operation = runNewGameStartTransition({
    guard, token: guard.begin('new-game'),
    prepareRun() {}, waitForLibrary: () => true, waitForVisuals: () => true,
    waitForGpuResources: () => Promise.reject(cause), enterFlight() { assert.fail('must not enter flight'); },
  });
  await assert.rejects(operation, (error) => {
    assert.equal(error.stage, 'gpu-resources');
    assert.equal(error.cause, cause);
    const failure = describeGameStartFailure(error);
    assert.equal(failure.error, cause.message);
    assert.deepEqual(failure.causes, [cause.message]);
    return true;
  });
});

test('a texture-budget failure keeps its bytes through describeGameStartFailure', () => {
  const bytes = { used: 402653184, requested: 67108864, limit: 402653184 };
  const direct = new Error('GPU texture allocation exceeds the selected graphics preset');
  direct.code = 'SF_TEXTURE_BUDGET';
  direct.bytes = bytes;
  assert.deepEqual(describeGameStartFailure(direct).bytes, bytes);

  const wrapped = new Error('opening picture not prepared', { cause: direct });
  assert.deepEqual(describeGameStartFailure(wrapped).bytes, bytes,
    'bytes on a cause in the chain still reach the failure pane description');

  assert.equal(describeGameStartFailure(new Error('plain')).bytes, null);
});

test('authored-visual failure is distinct from library failure and remains fail-closed', async () => {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  let flights = 0;
  await assert.rejects(
    runNewGameStartTransition({
      guard,
      token,
      prepareRun() {},
      waitForLibrary: () => true,
      waitForVisuals: () => false,
      waitForWarmup: () => true,
      enterFlight: () => { flights += 1; },
    }),
    (error) => error.code === 'AUTHORED_VISUALS_UNAVAILABLE'
      && error.stage === 'authored-visuals'
      && error.retryable === true,
  );
  assert.equal(flights, 0);
});

test('render-pipeline failure cannot publish flight after authored visuals load', async () => {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  let flights = 0;

  await assert.rejects(
    runNewGameStartTransition({
      guard,
      token,
      prepareRun() {},
      waitForLibrary: () => true,
      waitForVisuals: () => true,
      waitForWarmup: () => false,
      enterFlight: () => { flights += 1; },
    }),
    (error) => error.code === 'RENDER_PIPELINE_UNAVAILABLE'
      && error.stage === 'render-pipeline'
      && error.retryable === true,
  );
  assert.equal(flights, 0);
});

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
}
