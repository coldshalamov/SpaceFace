// The journal sweeps its life records only when one can have gone stale. Each way one can is
// pinned here, on a core-written world, where the sweep is allowed to be skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { bindStuntEvidence, bodyLife, journalFor, pruneEvidence } from '../src/combat/stuntEvidence.js';

function world() {
  const sim = createSimulation({ seed: 5 });
  const { state } = sim;
  const spawn = (type = 'ship') => sim.spawn({ type, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, mass: 20, data: {} });
  state.playerId = spawn().id;
  bindStuntEvidence(state);
  const body = spawn(), other = spawn();
  bodyLife(body, state);
  bodyLife(other, state);
  state.tick = 1;
  pruneEvidence(state, state.tick);
  const ids = () => [...journalFor(state).lives.values()].map(l => l.entity.id);
  const remove = (e) => sim.helpers.removeEntity(e.id, { immediate: true });
  return { sim, state, spawn, body, other, ids, remove };
}
const prune = (w) => pruneEvidence(w.state, ++w.state.tick);

test('a removed body loses its record; bodies without one cost nothing', () => {
  const w = world();
  w.remove(w.spawn('asteroid'));
  prune(w);
  assert.deepEqual(w.ids(), [w.body.id, w.other.id]);
  w.remove(w.body);
  prune(w);
  assert.deepEqual(w.ids(), [w.other.id]);
});

test('a record made after its body left is swept', () => {
  const w = world();
  const gone = w.spawn();
  w.remove(gone);
  prune(w);
  bodyLife(gone, w.state);
  prune(w);
  assert.deepEqual(w.ids(), [w.body.id, w.other.id]);
});

test('an influence holds a removed body until its root expires', () => {
  const w = world();
  const j = journalFor(w.state), life = bodyLife(w.body, w.state);
  j.roots.set('root:x', { tick: w.state.tick, nodes: [] });
  j.bodies.set(life.id, { rootId: 'root:x', lastTick: w.state.tick });
  w.remove(w.body);
  prune(w);
  assert.deepEqual(w.ids(), [w.body.id, w.other.id]);
  w.state.tick += 481;
  pruneEvidence(w.state, w.state.tick);
  assert.deepEqual(w.ids(), [w.other.id]);
});

test('a removal between cadence ticks waits for the cadence', () => {
  const w = world();
  w.remove(w.body);
  pruneEvidence(w.state, 29, 30);
  assert.equal(w.ids().length, 2);
  pruneEvidence(w.state, 30, 30);
  assert.deepEqual(w.ids(), [w.other.id]);
});

test('a world emptied or edited behind core is swept', () => {
  const w = world();
  w.state.entities.delete(w.body.id);
  prune(w);
  assert.deepEqual(w.ids(), [w.other.id]);
  w.state.entities.clear();
  w.state.entityList.length = 0;
  w.spawn();
  prune(w);
  assert.deepEqual(w.ids(), []);
});

test('more removals than the log holds still sweep', () => {
  const w = world();
  w.remove(w.body);
  for (let i = 0; i < 300; i++) w.remove(w.spawn('asteroid'));
  prune(w);
  assert.deepEqual(w.ids(), [w.other.id]);
});
