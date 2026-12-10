// Frame bench selection (fh2-perf-frame-bench): the `time` command's fixed stills and the
// brief's swarm-r1-t900 name for the round-1 still. The bench itself is proven by running the
// live command; this pins only the id plumbing that needs no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIME_IDS, TIME_ID_ALIASES, stillForTimeId, timeStillsFor } from '../scripts/engine/world-stills.mjs';

test('the fixed bench ids are the brief four, in run order', () => {
  assert.deepEqual([...TIME_IDS], ['foundry-r12-t300', 'foundry-r12-t700', 'foundry-r1-t900', 'adv-helios-traffic-t800']);
  assert.deepEqual(timeStillsFor(null).map((s) => s.id), [...TIME_IDS]);
});

test('the brief swarm-r1-t900 name resolves to the round-1 still', () => {
  assert.equal(TIME_ID_ALIASES['swarm-r1-t900'], 'foundry-r1-t900');
  assert.equal(stillForTimeId('swarm-r1-t900').id, 'foundry-r1-t900');
  assert.equal(stillForTimeId('foundry-r12-t700').id, 'foundry-r12-t700');
  assert.equal(stillForTimeId('no-such-still'), null);
});

test('an unknown bench id fails loudly instead of benching nothing', () => {
  assert.throws(() => timeStillsFor('no-such-still'), /unknown still id/);
  assert.deepEqual(timeStillsFor('foundry-r12-t700').map((s) => s.id), ['foundry-r12-t700']);
});
