import assert from 'node:assert/strict';
import test from 'node:test';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { wireSaveFeedback } from '../src/ui/uiRoot.js';
import { fakeDom } from './helpers/fake-dom.mjs';
import { installLaneStorage, settleLaneStorageCheck, stageLaneStorage } from '../src/sim/runtime/simRealm.js';

test('rejected final commit keeps one actionable warning until a real manual retry lands', async t => {
  const { state, sim, save } = checkpointFlight(t);
  const host = new Map();
  let full = false;
  delete globalThis.localStorage;
  installLaneStorage(globalThis, { onWrite(op, key, value) {
    if (op === 'check') {
      const snapshot = Object.fromEntries(Object.keys(value).map(k => [k, host.get(k) ?? null]));
      const quotaKeys = Object.keys(value).filter(k => snapshot[k] !== value[k]);
      queueMicrotask(() => settleLaneStorageCheck(key, { ok: !quotaKeys.length, quota: !!quotaKeys.length, quotaKeys, snapshot }));
    } else if (op === 'remove') host.delete(key);
    else if (op === 'set' && (!full || key !== 'sf.save.a')) host.set(key, value);
  } });
  stageLaneStorage({});
  const doc = fakeDom(), lane = doc.createElement('div');
  lane.ownerDocument = doc;
  lane.prepend = node => {
    node.remove = () => lane.children.splice(lane.children.indexOf(node), 1);
    lane.insertBefore(node, lane.firstChild);
  };
  wireSaveFeedback(sim.bus, { receiptLane: lane });
  const successes = [];
  sim.bus.on('save:completed', p => successes.push(p.slot));
  assert.ok(await save.saveAsync('a'));
  full = true;
  const prior = host.get('sf.save.a');
  state.player.credits = state.economy.credits = 3011;
  for (let i = 0; i < 2; i++) assert.equal(await save.saveAsync('a'), false);
  assert.equal(host.get('sf.save.a'), prior);
  assert.deepEqual(successes, ['a']);
  assert.equal(lane.children.length, 1);
  assert.match(lane.textContent, /Unsaved.*Free storage.*Retry Slot a/i);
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
