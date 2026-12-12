// The telekinesis aim state (state.player.telekinesis) crosses the worker boundary: the main-thread
// mirror carries the cast phase, the boxes and the last cast on the next pass, even at near-freeze
// when the sim ticks about twice a wall second. (The overlay lives in src/render/telekinesisVfx.js.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDomainDiffer, applyDomainPathUpdate } from '../src/sim/runtime/simReadModel.js';

test('the worker mirror carries the cast phase, boxes, drag and last cast to the main thread', () => {
  const state = { player: { credits: 5, telekinesis: { phase: 'idle', boxes: [], level: 1, readyAt: 0, aimUntil: 0, vectorFrom: null, lastCast: null } } };
  const differ = createDomainDiffer();
  const domains = new Map();
  const pass = (tick) => { for (const u of differ.diff(state, tick).updates) applyDomainPathUpdate(domains, u); };
  const view = () => domains.get('player').telekinesis;
  pass(1);
  assert.equal(view().phase, 'idle');
  state.player.telekinesis.phase = 'aim';
  pass(2);
  assert.equal(view().phase, 'aim', 'entering aim reaches the mirror on the next pass');
  state.player.telekinesis.boxes.push({ x0: 1, z0: 1, x1: 5, z1: 5 });
  state.player.telekinesis.vectorFrom = { x: 2, z: 3 };
  pass(3);
  assert.deepEqual(view().boxes, [{ x0: 1, z0: 1, x1: 5, z1: 5 }]);
  assert.deepEqual(view().vectorFrom, { x: 2, z: 3 });
  state.player.telekinesis.lastCast = { tick: 9, boxes: [{ x0: 1, z0: 1, x1: 5, z1: 5 }], dir: { x: 1, z: 0 }, ids: Array.from({ length: 60 }, (_, i) => 1000 + i) };
  pass(4);
  assert.equal(view().lastCast.tick, 9, 'even a large last-cast record ships on the next pass, not a cold-tier window');
});
