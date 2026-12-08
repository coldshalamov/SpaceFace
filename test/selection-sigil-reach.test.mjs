import test from 'node:test';
import assert from 'node:assert/strict';
import { selectionReach, REACH_IN, REACH_OUT } from '../src/render/selectionSigil.js';
import { lineReachForEntity } from '../src/ui/radar.js';

function world(kind, dist) {
  const player = { id: 1, pos: { x: 0, z: 0 }, data: {}, targetId: 7, targetKind: kind };
  const rock = { id: 7, pos: { x: dist, z: 0 }, radius: 10 };
  return { player, entities: new Map([[1, player], [7, rock]]) };
}

test('an object pick past the Line reach reads out-of-reach, inside it in-reach', () => {
  const reach = lineReachForEntity({}, { data: {} });
  assert.equal(selectionReach(world('object', reach * 4), 7), REACH_OUT);
  assert.equal(selectionReach(world('object', 5200), 7), REACH_OUT);
  assert.equal(selectionReach(world('object', reach * 0.5), 7), REACH_IN);
});

test('a hostile pick, or a mark that is not the pick, has no reach state', () => {
  assert.equal(selectionReach(world('hostile', 5000), 7), null);
  assert.equal(selectionReach(world('object', 5000), 99), null);
  assert.equal(selectionReach(null, 7), null);
});
