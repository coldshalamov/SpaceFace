// Double Scrap doubles what a thrown haul pays, and a plain kill only once (its price already holds the bonus).
import assert from 'node:assert/strict';
import test from 'node:test';
import { swarmDrops } from '../src/systems/swarmDrops.js';

test('Double Scrap pays a thrown haul again, and not a kill', () => {
  const asked = [];
  const drops = Object.assign(Object.create(swarmDrops), { isDoubleScrapActive: () => true, _emit: (event, p) => asked.push(p) });
  const from = { pos: { x: 0, y: 0, z: 0 } };
  drops._onAwardRequested({ credits: 108, reason: 'swarm:haul', wave: 4, killReward: from });
  drops._onAwardRequested({ credits: 9, reason: 'kill', wave: 4, killReward: from });
  assert.deepEqual(asked, [{ credits: 108, reason: 'swarm:doubleScrapBonus', wave: 4 }]);
});
