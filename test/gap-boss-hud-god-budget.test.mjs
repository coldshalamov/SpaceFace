import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { survivalHud } from '../src/ui/survivalHud.js';
import { weapons } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';

test('hostile fire stays at 400 without sacrificing friendly shots', (t) => {
  const sim = createSimulation({ seed: 4242, systems: [weapons] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const enemy = sim.spawn({ type: 'ship', team: 1, pos: { x: 40, z: 0 } });
  const gun = registry.get('weapons');
  const def = WEAPONS.find((row) => row.id === 'wpn_pulse_laser_s');
  const fire = (shooter) => gun._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, null, false, state, {});
  fire(player);
  const friendly = state.entityIndex.projectiles.at(-1);
  const missile = WEAPONS.find((row) => row.id === 'wpn_missile_rack_m');
  gun._spawnProjectile(enemy, { ...missile, defId: missile.id }, missile, 0, player, true, state, {});
  const aimed = state.entityIndex.projectiles.at(-1);
  for (let i = 0; i < 800; i++) fire(enemy);
  const live = state.entityIndex.projectiles.filter((p) => p.alive !== false);
  assert.equal(live.filter((p) => p.team === enemy.team).length, 400);
  assert.ok(live.includes(friendly));
  assert.ok(live.includes(aimed), 'unguided bolts retire before the aimed missile');
  assert.equal(state.entityIndex.projectiles.filter((p) => p.team === enemy.team)[1].alive, false);
});


test('a combat boss kill starts the build plate for 2.5 seconds', (t) => {
  const sim = createSimulation({ seed: 7, systems: [combat] });
  t.after(() => { survivalHud.destroy(); sim.dispose(); });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.simTime = 12;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', pilot: { nodes: [], points: {} } };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const boss = sim.spawn({ type: 'ship', team: 1, pos: { x: 4, z: 0 }, data: { boss: { name: 'Boss' } } });
  survivalHud.init({ state, bus });
  registry.get('combat').kill(boss, player.id);
  assert.equal(survivalHud._bossBuildName, 'Bare Hull');
  assert.equal(survivalHud._bossBuildUntil, 14.5);
});
