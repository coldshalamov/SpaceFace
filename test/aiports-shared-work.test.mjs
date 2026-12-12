import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { combat } from '../src/systems/combat.js';

test('a wing shares stable capability lists across ticks but a damaged sensor only changes its own pilot', (t) => {
  const sim = createSimulation({ seed: 421, systems: [combat, aiPorts] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  const pilots = [0, 40].map(x => sim.spawn({
    type: 'ship', pos: { x, z: 0 }, radius: 4, collides: true, team: 2, hull: 50, hullMax: 50,
    data: { ai: { capabilities: ['ranged', 'disable'] } },
  }));
  sim.registry.get('combat').kernel.prePhysics(1 / 60);
  const read = () => pilots.map(pilot => helpers.aiSensors.liveFrameFor(pilot.id, state.tick).self.capabilities);
  const original = read();
  assert.ok(original[0].includes('ranged') && original[0].includes('disable'));
  state.tick++;
  const steady = read();
  assert.equal(steady[0], original[0]);
  assert.equal(steady[1], original[1]);

  const runtime = state.combat.entities[pilots[0].id];
  runtime.capabilities.sensor = false;
  state.tick++;
  const damaged = read();
  assert.ok(!damaged[0].includes('ranged') && !damaged[0].includes('disable'));
  assert.equal(damaged[1], original[1]);
  assert.ok(original[0].includes('ranged'), 'a retained frame still describes the old flight');
  runtime.capabilities.sensor = true;
  state.tick++;
  assert.ok(read()[0].includes('ranged'));
});
