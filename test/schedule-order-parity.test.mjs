import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { partitionUpdateSystems, updateQueueForThisStep } from '../src/core/catchupPolicy.js';
import { ALL_SIM_MODES, PRODUCTION_UPDATE_ORDER } from '../src/sim/schedule.js';

// The original production queues, one comma-separated list per tick. Init and update
// order differ, and moving a calendar owner in the list can also change its phase.
const flight = '60609fdfae78e9278fa8051ce35ff738bce0162496dde4a07d1cb557c6233160';
const before = {
  flight, shipbreakingYard: flight,
  swarm: 'd1bb2fae2c1568cf4838defb9a1e6f3f04ccbb32c4e2f9810c7ec55b6b773343',
};

for (const mode of ALL_SIM_MODES) {
  test(mode + ' keeps the previous production order and phases over 600 ticks', () => {
    const state = { mode, runtime: { profileId: 'production' } };
    const partitions = partitionUpdateSystems(PRODUCTION_UPDATE_ORDER.map(name => ({ name, update() {} })));
    const hash = createHash('sha256');
    for (state.tick = 1; state.tick <= 600; ++state.tick) {
      const queue = updateQueueForThisStep(partitions, state);
      hash.update(queue.map(s => s.name).join(',') + '\n');
    }
    assert.equal(hash.digest('hex'), before[mode]);
  });
}
