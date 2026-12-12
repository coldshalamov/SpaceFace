import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareOpeningActors } from '../src/render/openingAdmission.js';

function flight() {
  const scene = {};
  const actors = [1, 2, 3].map(id => ({ id, type: 'ship', occupantGeneration: 7 }));
  const live = new Map(actors.map(a => [a.id, a]));
  const meshes = new Map(actors.map(a => [a.id, {
    id: a.id, parent: scene, userData: {
      presentationEntityId: a.id, presentationOccupantGeneration: 7,
      authoredAssetState: 'authored-prepared',
    },
  }]));
  const events = [];
  const options = {
    width: 2, scene, meshes, active: () => true, requiresExactLife: () => true,
    resolve: id => live.get(id), retryable: state => state === 'retry',
    yieldToBrowser: async () => {},
    admit(root, opts) {
      assert.ok(opts.strict && opts.urgent && opts.openingRequired && opts.isActive());
      events.push('touch' + root.id);
    },
    publish(root) { events.push('show' + root.id); return true; },
  };
  return { actors, live, options, events };
}

test('opening overlaps independent requests but touches and publishes in roster order', async () => {
  const { actors, options, events } = flight();
  let release;
  const first = new Promise(resolve => { release = resolve; });
  options.request = async root => {
    events.push('start' + root.id);
    if (root.id === 1) await first;
  };
  const ready = prepareOpeningActors(actors, options);
  await Promise.resolve();
  assert.deepEqual(events, ['start1', 'start2']);
  release();
  await ready;
  assert.deepEqual(events, ['start1', 'start2', 'touch1', 'show1', 'start3', 'touch2', 'show2', 'touch3', 'show3']);
});

test('a replacement cannot inherit the old actor ticket while another model loads', async () => {
  const { actors, live, options, events } = flight();
  let owns;
  options.request = (root, opts) => { if (root.id === 2) owns = opts.isResidencyOwnerActive; };
  const ready = prepareOpeningActors(actors, options);
  live.set(2, { ...actors[1], occupantGeneration: 8 });
  assert.equal(owns(), false);
  await ready;
  assert.deepEqual(events, ['touch1', 'show1', 'touch3', 'show3']);
});

test('an unavailable actor cancels lookahead even when the next request also rejects', async () => {
  const { actors, options, events } = flight();
  let owns;
  options.request = async (root, opts) => {
    if (root.id === 1) { root.userData.authoredAssetState = 'missing'; return { status: 'bad hull' }; }
    owns = opts.isResidencyOwnerActive;
    throw new Error('later request');
  };
  await assert.rejects(prepareOpeningActors(actors, options), /actor 1 .*missing, bad hull/);
  assert.equal(owns(), false);
  assert.deepEqual(events, []);
});

test('mobile requests one at a time and the original owner can retry once', async () => {
  const { actors, options, events } = flight();
  options.width = 1;
  let first = true;
  options.request = root => {
    events.push('start' + root.id);
    root.userData.authoredAssetState = first ? 'retry' : 'authored-prepared';
    first = false;
  };
  await prepareOpeningActors(actors, options);
  assert.deepEqual(events.slice(0, 5), ['start1', 'start1', 'touch1', 'show1', 'start2']);
});
