// Sweep volley gather: bullets far apart in one step share one neighbour
// gather over the union of their segments, and every bullet still hits its
// own target at the ends of that union.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { WEAPONS } from '../src/data/weapons.js';

test('one sweep gathers neighbours over the union of all bullet segments', (t) => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: -300, z: 0 } });
  state.playerId = player.id;
  const targetA = sim.spawn({ type: 'ship', team: 1, pos: { x: -95, z: 0 }, radius: 3, hull: 800, hullMax: 800, collides: true });
  const targetB = sim.spawn({ type: 'ship', team: 1, pos: { x: 105, z: -50 }, radius: 3, hull: 800, hullMax: 800, collides: true });
  const owner = registry.get('weapons');
  const def = WEAPONS.find((row) => row.id === 'wpn_pulse_laser_s');
  const fire = (fromX, toX, z) => {
    owner._spawnProjectile(player, { ...def, defId: def.id }, def, 0, targetA, false, state, {});
    const bolt = state.entityIndex.projectiles.at(-1);
    bolt.prevPos.set(fromX, 0, z);
    bolt.pos.set(toX, 0, z);
    return bolt;
  };
  fire(-100, -90, 0);
  fire(0, 10, 50);
  fire(100, 110, -50);
  const hits = [];
  bus.on('projectile:hit', (payload) => hits.push(payload.targetId));
  registry.get('physics').sweepProjectiles(1 / 60, state);

  assert.deepEqual([...hits].sort((a, b) => a - b), [targetA.id, targetB.id].sort((a, b) => a - b));
  const volley = registry.get('physics')._volley;
  assert.ok(volley, 'volley group exists for a multi-bullet sweep');
  assert.ok(volley.lo.x <= -100, `union box starts at the first segment, got lo.x=${volley.lo.x}`);
  assert.ok(volley.hi.x >= 110, `union box ends at the last segment, got hi.x=${volley.hi.x}`);
  assert.ok(volley.lo.z <= -50, `union box starts at the lowest segment, got lo.z=${volley.lo.z}`);
  assert.ok(volley.hi.z >= 50, `union box ends at the highest segment, got hi.z=${volley.hi.z}`);
});
