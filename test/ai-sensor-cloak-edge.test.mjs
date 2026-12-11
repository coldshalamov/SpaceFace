import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { engageEntityCloak } from '../src/systems/cloak.js';

test('a tracked ship cloaking just outside sensor range leaves a fading contact', (t) => {
  const sim = createSimulation({ seed: 4242, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const state = sim.state;
  state.mode = 'flight';
  state.runtime = { ...state.runtime, features: { ...state.runtime?.features, massline2: { enabled: true, cloak: true } } };
  const observer = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, radius: 12, collides: true, data: { ai: { sensorRange: 100 } } });
  const target = sim.spawn({ type: 'ship', team: 3, pos: { x: 95, z: 0 }, radius: 12, collides: true });
  state.spatialHash = new SpatialHash(64);
  state.spatialHash.rebuild(state.entityList);
  const sensors = sim.helpers.aiSensors;
  const seen = sensors.frameFor(observer.id, state.tick).contacts.find(contact => contact.id === target.id);
  assert.ok(seen?.visible);
  target.pos.x = 105;
  engageEntityCloak(target, 40, 0.1);
  state.tick++;
  state.simTime = 0.2;
  const ghost = sensors.frameFor(observer.id, state.tick).contacts.find(contact => contact.id === target.id);
  assert.ok(ghost, 'the last known contact remains after going dark');
  assert.equal(ghost.visible, false);
  assert.ok(ghost.confidence > 0 && ghost.confidence < seen.confidence);
  assert.equal(ghost.pos.x, seen.pos.x);
});


test('dense live batches retain a fading cloak contact beyond sensor range', (t) => {
  const sim = createSimulation({ seed: 4242, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const state = sim.state;
  state.mode = 'flight';
  state.runtime = { ...state.runtime, features: { ...state.runtime?.features, massline2: { enabled: true, cloak: true } } };
  const observer = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, radius: 12, collides: true, data: { ai: { sensorRange: 100 } } });
  const wing = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 10 }, radius: 12, collides: true, data: { ai: { sensorRange: 100 } } });
  const target = sim.spawn({ type: 'ship', team: 3, pos: { x: 95, z: 0 }, radius: 12, collides: true });
  for (let i = 0; i < 100; i++) sim.spawn({ type: 'asteroid', pos: { x: 3000 + i * 20, z: 3000 }, radius: 8, collides: true });
  sim.step();
  const sensors = sim.helpers.aiSensors;
  const ids = [observer.id, wing.id];
  const read = () => sensors.liveFramesFor(ids, state.tick, { ephemeral: true }).get(observer.id).contacts.find(contact => contact.id === target.id);
  const seen = { ...read() };
  assert.equal(seen.visible, true);
  target.pos.x = 105;
  engageEntityCloak(target, 40, 0.1);
  state.tick++;
  state.simTime = 0.2;
  const ghost = read();
  assert.ok(ghost, 'the last known contact remains after going dark');
  assert.equal(ghost.visible, false);
  assert.ok(ghost.confidence > 0 && ghost.confidence < seen.confidence);
  assert.equal(ghost.pos.x, seen.pos.x);
  assert.ok(sim.helpers.inspectAIPorts().sensorBatches >= 2, 'the dense live batch was used');
});
