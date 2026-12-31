// A direct damage packet alone would miss projectile admission and the floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { physics } from '../src/core/physics.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { combat } from '../src/systems/combat.js';
import { weapons } from '../src/systems/weapons.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { PL66_DETONATED_EVENT, pl66RedBarrels } from '../src/systems/plants/pl66RedBarrels.js';
import { hazardTotemSpawnSpec } from '../src/systems/hazardTotems.js';
import { firePotDamage } from '../src/data/redBarrel.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';

test('starter pulses cross the first court and split the Crucible before it bursts', async t => {
  const sim = createSimulation({ seed: 91, systems: [weapons, physics, impulseCharges, combat] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 91 });
  Object.assign(state.run, { phase: 'active', arenaId: 'helios_core', wave: 1 });
  const ship = sim.spawn({ type: 'ship', team: 0, isPlayer: true, rot: 0, radius: 14,
    mass: 33, hull: 1000, hullMax: 1000, pos: { x: 0, z: 0 } });
  state.playerId = ship.id;
  ensureFoundryHall(state);
  const plant = Object.create(pl66RedBarrels);
  plant.init(registry.ctx);
  plant._armedWave = 1;
  const system = registry.get('physics');
  t.after(() => { plant.destroy(); system._disableSg02DynamicAuthority(); sim.dispose(); });
  const pot = sim.spawn(hazardTotemSpawnSpec('fire', 'fire_wing_west', { x: 175, z: 0 }));
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await system.prepareBackend(state, { reset: true }));
  const gun = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  const seen = [], shots = [], fired = [];
  bus.on(PL66_DETONATED_EVENT, e => fired.push(e));
  bus.on('combat:damage', p => { if (p.targetId === pot.id) shots.push(p.attackerId); });
  noteSwarmPilotAction(state);
  for (let i = 0; i < 120 && pot.alive; i++) {
    if (i % 8 === 0) {
      const mount = { ...gun, defId: gun.id };
      registry.get('weapons')._serviceProjectileWeapon(ship, mount, gun, true, 100, SIM_DT, state, 0, null);
    }
    sim.step(SIM_DT);
    plant.update(SIM_DT, state);
    seen.push(firePotDamage(pot));
  }
  t.diagnostic(JSON.stringify({ damage: [...new Set(seen)], shots, position: pot.pos, shotsLive: state.entityIndex.projectiles.length }));
  assert.ok(seen.some(d => d >= 14 && d < 60), 'there is time to tow a cracked pot');
  assert.ok(shots.length > 1 && shots.every(id => id === ship.id));
  assert.equal(fired.length, 1);
  assert.equal(fired[0].cause, 'shot');
});
