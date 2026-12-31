import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import { physics } from '../src/core/physics.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { battle } from '../src/systems/battle.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { PILOT_ORBITAL_SAW_PIERCE } from '../src/systems/playerModifiers.js';

await preloadBattleCore();
const saw = 'evolution_orbital_saw';
const pulse = 'wpn_pulse_laser_s';
const capped = Array(3).fill('gunner_pierce');

function rig(t, nodes) {
  const sim = createSimulation({ seed: 42, systems: [weapons, physics, combat, battle] });
  t.after(() => sim.dispose());
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 42 });
  Object.assign(state.run, { phase: 'active', wave: 6, pilot: {
    nodes, points: { rigger: 3, gunner: 3 }, banked: 0, offer: null,
  } });
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 }, radius: 8, hull: 200, mass: 20 });
  state.playerId = pilot.id;
  state.player.tether = { active: true, targetId: 100 };
  const guns = registry.get('weapons');
  const spec = (id = pulse, owner = pilot) => guns._attackSpecFor({ defId: id, slotIndex: 0 }, WEAPON_BY_ID.get(id), state, owner);
  const hits = [], passed = [];
  bus.on('projectile:hit', p => hits.push(p.targetId));
  bus.on('projectile:pierced', p => passed.push(p.targetId));
  return { sim, pilot, state, guns, spec, hits, passed };
}

test('Orbital Saw stacks above Pierce III only on compatible shots fired on the Rope', t => {
  const { state, spec } = rig(t, [...capped, saw]);
  const ordinary = compileAttackSpec({ weaponId: pulse, modifiers: [['mod_piercing_core', 8]] });
  assert.equal(ordinary.spec.propagation.pierce, 3, 'extra copies cannot fake an evolution');
  for (const id of [pulse, 'wpn_concussion_cannon_s']) {
    state.player.tether.active = false;
    const loose = spec(id);
    assert.equal(loose.propagation.pierce, 3);
    state.player.tether.active = true;
    const held = spec(id);
    assert.equal(held.propagation.pierce, PILOT_ORBITAL_SAW_PIERCE);
    assert.notEqual(held.digest, loose.digest);
    assert.equal(spec(id, { id: 202, team: 1 }).propagation.pierce, 0);
    state.player.tether.active = false;
    assert.equal(spec(id), loose);
    assert.equal(held.propagation.pierce, PILOT_ORBITAL_SAW_PIERCE);
  }
  state.player.tether.active = true;
  assert.equal(spec('wpn_beam_laser_m').propagation.pierce, 0);
});

// Fire one starter bolt through ten stationary bodies. Give the projectile store
// each normal flight step so the budget has to survive the time inside a hull.
function cut(t, { nodes = [saw], light = false, wall = false, active = true } = {}) {
  const { sim, state, pilot, guns, hits, passed } = rig(t, nodes);
  const pack = sim.helpers.pack;
  const line = [];
  for (let i = 0; i < 10; i++) {
    const x = 50 + i * 26;
    if (light) pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x, z: 0 });
    else line.push(sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 }, radius: 6, mass: 16, collides: true, hull: 200, hullMax: 200 }));
  }
  if (light) sim.registry.get('battle').update(SIM_DT, state);
  const stop = wall && sim.spawn({ type: 'station', data: { bulkhead: true }, pos: { x: 115, z: 0 },
    radius: 4, mass: 40, hull: 250, collides: true });
  state.player.tether.active = active;
  const def = WEAPON_BY_ID.get(pulse);
  const mount = { ...def, defId: pulse, slotIndex: 0 };
  guns._serviceProjectileWeapon(pilot, mount, def, true, 200, SIM_DT, state, 0, null);
  const bolt = state.entityIndex.projectiles.at(-1);
  assert.ok(bolt);
  state.player.tether.active = !active;
  const lane = sim.registry.get('physics');
  const clock = { fixedDt: SIM_DT, world: { integrationParameters: { numSolverIterations: 4 } } };
  for (let i = 0; i < 45 && bolt.alive; i++) {
    state.tick++;
    state.simTime += SIM_DT;
    bolt.prevPos.copy(bolt.pos); // the usual tick boundary before this isolated flight step
    lane._integrateProjectiles(state, clock, 1);
    lane.sweepProjectiles(SIM_DT, state);
  }
  assert.equal(bolt.alive, false);
  assert.deepEqual(passed, hits.slice(0, -1));
  assert.equal(new Set(hits).size, hits.length, JSON.stringify(hits));
  if (wall) assert.equal(hits.at(-1), stop.id);
  if (!light) assert.deepEqual(line.filter(ship => ship.hull < 200).map(ship => ship.id), wall ? hits.slice(0, -1) : hits);
  return hits.length;
}

test('the Saw spends eight crossings in a row of hulls and still stops at a closed bulkhead', t => {
  assert.equal(cut(t, { active: false }), 1);
  assert.equal(cut(t, { nodes: capped }), 4);
  assert.equal(cut(t, { wall: true }), 4);
  assert.equal(cut(t), 9);
});

test('an ordinary Wasp pack takes the same nine distinct contacts', t => {
  assert.equal(cut(t, { light: true, active: false }), 1);
  assert.equal(cut(t, { light: true, nodes: capped }), 4);
  assert.equal(cut(t, { light: true, nodes: [...capped, saw] }), 9);
});
