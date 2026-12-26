import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import * as THREE from 'three';
import { render, releaseOpeningGraphPublication } from '../src/render/renderer.js';
import { createOpeningLoadingAdmission } from '../src/render/pipelineReadiness.js';
import { waitForOpeningCompositionSettled, buildAuthoredStationArchetype, enqueueBoundaryUpgrade,
  pumpAuthoredUpgradeQueue, cancelAuthoredUpgradeQueue, describeAuthoredUpgradeQueue,
  isInitialAuthoredCompositionEntity } from '../src/render/partsLibrary.js';
import { openingLoadPolicy } from '../src/render/openingLoadPolicy.js';
import { prepareStartupGpuResidency as prepareRealStartupGpuResidency } from '../src/render/residencyManager.js';
import { getLoadSession } from '../src/core/loadSession.js';
import { stageLoadSession } from '../src/core/loadSession.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

// Execute the actual final composition handoff without constructing a GPU. The broad cook
// has spent its work allowance; a completed boundary still needs two fresh observations.
const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
const start = source.indexOf('let finalOpening = opening;');
// a8036cfb26 ("Share flight programs...") dropped `pending` from this return.
const result = 'return { skipped: false, resumed, opening: finalOpening, upgrades, cook, leftover };';
const end = source.indexOf(result, start);
assert.ok(start > 0 && end > start);
const body = source.slice(start, end + result.length);

function fixture({ status = 'authored', supersede = false, overrides = {} } = {}) {
  const player = { id: 1, isPlayer: true, alive: true, type: 'ship',
    pos: { x: 0, z: 0 }, mesh: { userData: { authoredAssetState: status } } };
  const state = { mode: 'loading', playerId: 1, entities: new Map([[1, player]]),
    entityList: [player], render: {}, world: { currentSectorId: 'test' } };
  const owner = {}, observations = [];
  let stale = false, yields = 0;
  const values = {
    state, opening: { settled: false, reason: 'timeout', pending: 1 }, recook: false,
    cookStale: () => stale, cookSuperseded: { skipped: true, reason: 'sector-superseded' },
    prepareNow: () => 30000, remainingMs: () => 400,
    loadPolicy: openingLoadPolicy({ shouldAwaitGpuCook: true, mode: 'loading' }),
    waitForOpeningCompositionSettled: (live, options) => waitForOpeningCompositionSettled(live, {
      ...options, request: () => { observations.push(status); return { requested: 0, ids: [] }; },
      pump() {},
    }),
    yieldAndFlushLiveSectorGpu: async () => {
      yields++;
      await delay(500); // A slow presented loading frame, not unfinished authored work.
      if (supersede) stale = true;
    },
    yieldLiveSectorGpu: async () => {
      yields++;
      await delay(500);
      if (supersede) stale = true;
    },
    *buildOpeningSubmissionPlanSteps() { return { complete: true }; },
    openingPlanIsCurrent: () => true,
    stampProducerReceipt() {},
    captureResidentReceipt: async () => ({}),
    createSectorStepRunner: () => async (_name, steps) => {
      let step; do { step = steps.next(); } while (!step.done); return step.value;
    },
    startLeanManifestProof: async () => {},
    renderer: {}, scene: {}, meshes: new Map(), sectorId: 'test',
    recordOpeningCookStep() {}, console: { info() {}, warn() {} },
    resumed: true, upgrades: {}, pending: {}, cook: {}, leftover: {},
    leanManifestProof: Promise.resolve(),
  };
  // Renderer methods access their captured state through this.
  Object.assign(values, {
    survivalRunHoldsArena: () => false,
    prepareStartupGpuResidency: async () => ({ skipped: false }),
    residencyPolicy: () => ({}), createSlicedYield: fn => fn,
    yieldToBrowser: values.yieldAndFlushLiveSectorGpu,
    pacedFrameSpend: () => 0, PACED_FRAME_BUDGET_MS: 8,
    notePacedFrameSpend() {}, recordAuthoredAdmissionBlockingSlice() {},
  });
  Object.assign(values, overrides);
  owner.prepareOpeningFirstPicture = async () => true;
  owner._parkBoundedWarmRoots = () => ({ roots: 0, nodes: 0 });
  owner._meshes = values.meshes;
  const run = new Function(...Object.keys(values), `return async function() { ${body} };`)(...Object.values(values)).bind(owner);
  return { run, owner, state, observations, get yields() { return yields; } };
}

test('a completed opening gets both final observations after the broad cook allowance is spent', async () => {
  const f = fixture();
  const result = await f.run();
  assert.equal(result.opening.settled, true, JSON.stringify(result.opening));
  assert.equal(f.observations.length, 2, 'a slow frame cannot replace the second fresh observation');
  assert.equal(f.yields, 1);
  assert.equal(f.state.render.sessionLiveSectorCookedId, 'test');
});

test('pending opening composition observes each upgrade once and yields once per poll', async () => {
  const { state } = fixture({ status: 'loading' });
  const boundary = state.entities.get(state.playerId).mesh;
  const upgrade = deferred();
  let polls = 0;
  let subscriptions = 0;
  const yieldedAfter = [];
  boundary.userData.authoredUpgradePromise = {
    then(resolve, reject) {
      subscriptions++;
      return upgrade.promise.then(resolve, reject);
    },
  };

  const result = await waitForOpeningCompositionSettled(state, {
    pump() {},
    request() { polls++; return { requested: 0, ids: [] }; },
    async yieldToMain() {
      yieldedAfter.push(polls);
      if (polls === 2) {
        boundary.userData.authoredAssetState = 'authored';
        upgrade.resolve();
      }
    },
  });

  assert.equal(result.settled, true);
  assert.equal(polls, 4, 'two pending polls are followed by two fresh complete observations');
  assert.deepEqual(yieldedAfter, [1, 2, 3]);
  assert.equal(subscriptions, 1);
});

test('a missing boundary remains refused instead of turning a larger final window into admission', async () => {
  const f = fixture({ status: 'missing' });
  const result = await f.run();
  assert.equal(result.opening.settled, false);
  assert.equal(result.opening.pending, 1);
  assert.equal(f.state.render.sessionLiveSectorCookedId, undefined);
});

test('replacement during the final observation cannot stamp the new run', async () => {
  const f = fixture({ supersede: true });
  const result = await f.run();
  assert.equal(result.reason, 'sector-superseded');
  assert.equal(f.owner._sessionLiveSectorCookedId, undefined);
  assert.equal(f.state.render.openingCompositionSettle, undefined);
});


function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
async function flush() { for (let i = 0; i < 40; i++) await Promise.resolve(); }

// Deleted (a): the queued-publication ordering test and the final-residency
// tests exercised the pre-a8036cfb26 cook slice (provisional census leaving
// publication open, then residency -> plan -> receipt in this window).
// a8036cfb26 extracted flightCook and e4d04cba4e ("a single loading path
// and retire its cook") removed the live.finalPictureSeal residency branch
// from src entirely; the composition-window behaviour above is retained.
