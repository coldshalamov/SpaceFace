import test from 'node:test';
import assert from 'node:assert/strict';
import { selectionReach, REACH_IN, REACH_OUT, SelectionSigil, SIGIL_CLASS } from '../src/render/selectionSigil.js';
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

test('a hostile lock reads reach too, so the rope prompt rides every lock', () => {
  const reach = lineReachForEntity({}, { data: {} });
  assert.equal(selectionReach(world('hostile', reach * 0.5), 7), REACH_IN);
  assert.equal(selectionReach(world('hostile', 5000), 7), REACH_OUT);
});

test('a mark that is not the pick, or no pick, has no reach state', () => {
  assert.equal(selectionReach(world('object', 5000), 99), null);
  assert.equal(selectionReach(world('focus', 5000), 7), null);
  assert.equal(selectionReach(null, 7), null);
});

test('the F glyph shows in reach and the rim dashes past it; only in-reach lights the F', () => {
  const sigil = new SelectionSigil(null);
  const u = sigil._u;
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.HOSTILE, reach: REACH_IN }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 1);
  assert.equal(u.uOut.value, 0);
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.HOSTILE, reach: REACH_OUT }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 2);
  assert.equal(u.uOut.value, 0, 'a hostile stays red past reach; only the rim dashes');
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.CARGO, reach: REACH_OUT }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 2);
  assert.equal(u.uOut.value, 1);
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.FRIENDLY }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 0);
  sigil.dispose();
});
