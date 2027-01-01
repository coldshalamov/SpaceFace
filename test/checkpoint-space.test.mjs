import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { wireSaveFeedback } from '../src/ui/uiRoot.js';
import { saveErrorText } from '../src/ui/saveFeedback.js';
import { fakeDom } from './helpers/fake-dom.mjs';

function receiptLane(bus) {
  const doc = fakeDom(), lane = doc.createElement('div');
  lane.ownerDocument = doc;
  lane.prepend = node => {
    node.remove = () => lane.children.splice(lane.children.indexOf(node), 1);
    lane.insertBefore(node, lane.firstChild);
  };
  wireSaveFeedback(bus, { receiptLane: lane });
  return lane;
}

test('read-only browser storage replaces retry with export guidance and never reports quota', async t => {
  const { request } = await campaignStore(t);
  let failure;
  const { host } = saveWriterHarness(t, { transport: call => {
    if (failure && call.op === 'write') throw new Error(failure);
    return request(call);
  } });
  const sim = await createSimTestHost({ initExtra: { savePort: host.connect({ kind: 'campaigns' }).port } });
  t.after(sim.dispose);
  const save = sim.registry.get('save');
  const lane = receiptLane(sim.bus), errors = [];
  sim.bus.on('save:error', p => errors.push(p.reason));
  assert.ok(await save.saveAsync('a'));
  const original = await save.exportSlotAsync('a');
  assert.ok(original);
  failure = 'unavailable';
  assert.equal(await save.saveAsync('a'), false);
  assert.equal(lane.firstChild.tagName, 'button');
  assert.doesNotMatch(saveErrorText({ reason: errors.at(-1) }), /full|quota/i);
  failure = 'save_locks_unavailable';
  for (const slot of ['auto', 'a']) assert.equal(await save.saveAsync(slot), false);
  assert.deepEqual(errors, ['write_failed', 'save_locks_unavailable', 'save_locks_unavailable']);
  assert.equal(lane.children.length, 1);
  assert.notEqual(lane.firstChild.tagName, 'button');
  assert.match(lane.textContent, /unsaved.*browser.*export.*existing/i);
  assert.doesNotMatch(lane.textContent, /full|quota|try again/i);
  assert.equal(await save.exportSlotAsync('a'), original);
  assert.ok(await save.load('a'));
  assert.equal(lane.children.length, 0);
});

test('rejected final commit keeps one actionable warning until a real manual retry lands', async t => {
  const { store, request } = await campaignStore(t);
  let full = false;
  const { host } = saveWriterHarness(t, { transport: call => {
    if (full && call.op === 'write' && call.slot === 'a') throw new Error('QuotaExceededError');
    return request(call);
  } });
  const sim = await createSimTestHost({ initExtra: { savePort: host.connect({ kind: 'campaigns' }).port } });
  t.after(sim.dispose);
  const { state } = sim;
  const save = sim.registry.get('save');
  const lane = receiptLane(sim.bus);
  const successes = [];
  sim.bus.on('save:completed', p => successes.push(p.slot));
  assert.ok(await save.saveAsync('a'));
  full = true;
  const folder = store.campaign((await store.campaignIds())[0]);
  const prior = await folder.raw('a');
  state.player.credits = state.economy.credits = 3011;
  for (let i = 0; i < 2; i++) assert.equal(await save.saveAsync('a'), false);
  assert.deepEqual(await folder.raw('a'), prior);
  assert.deepEqual(successes, ['a']);
  assert.equal(lane.children.length, 1);
  assert.match(lane.textContent, /Unsaved.*Free storage.*Try again · Slot a/i);
  assert.ok(await save.saveAsync('b'));
  assert.equal(lane.children.length, 1, 'a different save cannot dismiss the failed slot');
  full = false;
  const committed = new Promise(resolve => sim.bus.on('save:completed', resolve));
  lane.firstChild.click();
  await committed;
  assert.equal(lane.children.length, 0);
  assert.deepEqual(successes, ['a', 'b', 'a']);
  assert.equal(state.save.lastWriteFailure, null);
  assert.ok(await save.load('a'));
  assert.equal(state.player.credits, 3011);
});
