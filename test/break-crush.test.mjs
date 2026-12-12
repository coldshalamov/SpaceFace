import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { survivalArena } from '../src/systems/survivalArena.js';

test('the closing press ejects a single plate toward free space, leaving the load on the heavy', t => {
  const sim = createSimulation({ seed: 123 });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
  const toy = { kind: 'crusher', id: 'stamp', ram: true, dir: { x: 1, z: 0 }, pos: { x: 0, z: 0 },
    anvil: { x: 10, z: 0 }, anvilRadius: 22, radius: 80, ramSpeedWuS: 100, strength: 0,
    cycle: { warningS: 1, surgeS: 0.3, calmS: 2 } };
  const room = Object.assign(Object.create(survivalArena), { ctx: sim, bus, _toys: [toy], _installedAt: 0 });
  const wreck = sim.spawn({ type: 'wreck', pos: { x: 10, z: -3 }, mass: 80, radius: 8,
    vel: { x: 2, z: 0 }, angVel: 0.4, physicsBody: { shape: 'capsule', mass: 80, dynamic: true },
    data: { parentType: 'ship', salvagePool: { cmdty_scrap_metal: 3 } } });
  const payouts = [];
  for (const event of ['entity:killed', 'mining:yield', 'loot:drop']) bus.on(event, () => payouts.push(event));
  const step = time => {
    state.simTime = time;
    state.tick = Math.round(time * 60);
    room._tickToys(1 / 60, state);
    bus.flush();
  };
  step(0.8);
  assert.equal(wreck.mass, 80);
  step(1.1);
  const plate = state.entityList.find(e => e.data?.collisionTearOff);
  assert.ok(plate && plate.pos.z < wreck.pos.z && plate.vel.z < 0);
  assert.deepEqual(plate.data.salvagePool, {});
  assert.ok(consumePhysicsCommand(wreck).impulses.reduce((sum, p) => sum + p.z, 0) < 0);
  for (const time of [1.15, 2, 4.4]) step(time);
  assert.equal(state.entityList.filter(e => e.data?.collisionTearOff).length, 1);
  assert.equal(plate.mass + wreck.mass, 80);
  assert.deepEqual(wreck.data.salvagePool, { cmdty_scrap_metal: 3 });
  assert.deepEqual(payouts, []);
});
