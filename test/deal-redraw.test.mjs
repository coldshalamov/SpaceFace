import assert from 'node:assert/strict';
import test from 'node:test';
import { withPilotLiveNodesForTest } from '../src/data/pilotLive.js';
import { PILOT_REROLL_SCRAP } from '../src/data/pilotTree.js';
import { readPilotHand } from '../src/ui/pilotCards.js';
import { firstBreak } from './helpers/swarm-hand.mjs';

test('one Scrap redraw buys three different cards on a full pool', t => {
  const { state, bus } = firstBreak(t, { credits: PILOT_REROLL_SCRAP });
  const old = readPilotHand(state);
  assert.ok(old.canReroll);
  bus.emit('run:pilotRerollRequested');
  const next = readPilotHand(state);
  assert.equal(next.credits, 0);
  assert.equal(next.rerolls, 1);
  assert.equal(next.banked, old.banked);
  assert.equal(new Set([...old.ids, ...next.ids]).size, 6);
  assert.equal(next.canReroll, false);
});

for (const size of [3, 4, 5]) {
  test(`a pool of ${size} cards only repeats unavoidable choices and never charges for a shuffle`, t => {
    const pool = ['gunner_plus_shot', 'bruiser_knockback', 'rigger_long_reel_rank', 'gunner_bounce', 'juggernaut_plating'];
    withPilotLiveNodesForTest(pool.slice(0, size), () => {
      const { state, bus } = firstBreak(t, { credits: PILOT_REROLL_SCRAP });
      const old = readPilotHand(state);
      assert.equal(old.ids.length, 3);
      assert.equal(old.canReroll, size > 3);
      bus.emit('run:pilotRerollRequested');
      const next = readPilotHand(state);
      assert.equal(next.ids.length, 3);
      assert.equal(new Set([...old.ids, ...next.ids]).size, size);
      assert.equal(next.credits, size === 3 ? old.credits : 0);
      if (size === 3) assert.deepEqual(next, old);
    });
  });
}
