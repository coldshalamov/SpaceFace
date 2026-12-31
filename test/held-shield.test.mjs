/**
 * SIM-HELD-BODY-BLOCKS — what you hold is a shield. A roped rock heavier than half the
 * pilot's mass publishes a disc surface in the held-shields mirror: hostile fire crossing
 * it is intercepted and the rock takes the summed damage; the pilot's own shot passes;
 * a rock under the mass floor intercepts nothing; enough hits kill the rock and the
 * surface closes.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { shieldPylons } from '../src/systems/shieldPylons.js';
import { heldShield } from '../src/systems/heldShield.js';
import { heldMirror } from '../src/combat/pylonShieldQuery.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { getDerivedStats } from '../src/systems/shipSpec.js';
import { swarmDoorFittings, swarmDoorPlayerFor } from '../src/ui/swarmDoorTraits.js';

async function boot(t) {
  const sim = createSimulation({ seed: 6161, bus: createBus(), systems: [shieldPylons, heldShield, physics, combat] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const physicsSys = sim.registry.get('physics');
  t.after(() => { if (typeof physicsSys._disableSg02DynamicAuthority === 'function') physicsSys._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await physicsSys.prepareBackend(state), true, 'rapier-dynamic backend initializes headless');
  const pilot = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, mass: 28, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 500, hullMax: 500, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = pilot.id;
  const ship = (x, z, team = 1, hull = 400) => sim.spawn({
    type: 'ship', team, pos: { x, z }, radius: 10, collides: true, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull, hullMax: hull, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0, flightModel: { inertia: 40 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 10, mass: 14, inertiaY: 40, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship', ...(team === 1 ? { encounter: true } : {}) },
  });
  const rock = (x, z, mass, hull) => sim.spawn({
    type: 'asteroid', pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 14, collides: true,
    hull, hullMax: hull, mass,
    physicsBody: { schemaVersion: 1, radius: 14, mass, inertiaY: mass * 98, dynamic: true, ccd: true, material: 'asteroid', revision: 0 },
    data: {},
  });
  const bolt = (owner, x, z, vx, vz, damage = 30) => sim.spawn({
    type: 'projectile', pos: { x, z }, vel: { x: vx, z: vz }, rot: Math.atan2(vz, vx), radius: 2, mass: 0.1,
    team: owner.team, ownerId: owner.id, ttl: 20, collides: true,
    data: { damage, weaponId: 'wpn_test', damageType: 'kinetic' },
  });
  const rope = target => {
    state.player.tether = { active: true, targetId: target.id, latchedTick: state.tick - 1000 };
  };
  const step = (n = 1) => { for (let i = 0; i < n; i++) sim.step(); };
  return { sim, state, pilot, ship, rock, bolt, rope, step };
}

test('a hostile shot crossing a roped heavy rock is intercepted and chips its hull; the pilot\'s own shot passes', async t => {
  const h = await boot(t);
  const rockBody = h.rock(0, 60, 40, 300);
  h.rope(rockBody);
  h.step(3);
  const mirror = heldMirror(h.state);
  assert.ok(mirror && mirror.bells.length === 1 && mirror.bells[0].id === `held_${rockBody.id}`,
    'the rock publishes one held surface');
  assert.equal(mirror.blocking, 1);

  const shooter = h.ship(200, 60, 1);
  const bolt = h.bolt(shooter, 150, 60, -500, 0, 30);
  h.step(20);
  assert.equal(bolt.alive, false, 'the hostile round ends at the held body');
  assert.equal(rockBody.hull, 270, 'the rock takes the intercepted damage');

  h.bolt(h.pilot, -150, 60, 500, 0, 30);
  h.step(30);
  assert.equal(rockBody.hull, 270, 'the pilot\'s own shot is not intercepted by the held shield');
});

test('a rock lighter than half the pilot\'s mass intercepts nothing', async t => {
  const h = await boot(t);
  const rockBody = h.rock(0, 60, 8, 300);
  h.rope(rockBody);
  h.step(3);
  const mirror = heldMirror(h.state);
  assert.ok(!mirror || mirror.bells.length === 0, 'no surface is listed under the mass floor');
  assert.equal(rockBody.hull, 300);
});

test('in Swarm the ballast does not cost the Hitch the shield it makes of a Wasp', async t => {
  const h = await boot(t);
  const hitch = NEW_GAME_STARTERS.find(s => s.shipId === 'ship_kestrel');
  const derived = getDerivedStats(hitch.shipId, swarmDoorFittings(hitch), swarmDoorPlayerFor(hitch));
  Object.assign(h.pilot, { mass: derived.mass, data: { ...h.pilot.data, derived } });
  for (const [mass, held] of [[16, 1], [9, 0]]) {
    h.rope(h.rock(0, 60, mass, 300));
    h.step(3);
    assert.equal(heldMirror(h.state).bells.length, held, `${mass} t under a ${derived.mass} t ship`);
  }
});

test('enough intercepted hits kill the rock and the surface closes', async t => {
  const h = await boot(t);
  const rockBody = h.rock(0, 60, 40, 60);
  h.rope(rockBody);
  h.step(3);
  const shooter = h.ship(200, 60, 1);
  for (let shot = 0; shot < 3 && rockBody.alive; shot++) {
    h.bolt(shooter, 150, 60, -500, 0, 30);
    h.step(20);
  }
  assert.equal(rockBody.alive, false, 'the spent rock dies through the ordinary path');
  h.step(3);
  const mirror = heldMirror(h.state);
  assert.ok(!mirror || mirror.blocking === 0, 'the dead body holds no surface');
});
