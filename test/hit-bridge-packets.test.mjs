import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { projectileHitPayload } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { sectorSim } from '../src/systems/sectorSim.js';
import { weapons } from '../src/systems/weapons.js';

test('a rough transit delivers the forecast incident once as an ownerless damage packet', t => {
  const sim = createSimulation({ seed: 4242, systems: [sectorSim, combat] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, maxSpeed: 40,
    hull: 600, hullMax: 600, pos: { x: 7, z: 9 } });
  state.playerId = pilot.id;
  const hits = [], damage = [];
  bus.on('projectile:hit', p => hits.push(p));
  bus.on('combat:damage', p => damage.push([p.attackerId, p.targetId, p.origin.kind]));
  const to = 'sector_ashfall_reach';
  for (let i = 0; !hits.length && i < 6; ++i) {
    bus.emit('jump:start', { from: 'sector_helios_prime', to, via: 'drive' });
    bus.emit('jump:arrive', { sectorId: to, toPos: { x: 8, z: 13 } });
  }
  assert.equal(hits.length, 1);
  assert.equal(hits[0].damagePacket.channels.thermal, hits[0].damage);
  assert.deepEqual(hits[0].damagePacket.hit.pos, { x: 8, z: 13 });
  assert.deepEqual(damage, [[null, pilot.id, 'transit_hazard']]);
  assert.ok(pilot.hull < 600);
});

test('a scalar bolt gains a contact packet, respects a protected dock and credits one lethal hit', t => {
  const sim = createSimulation({ seed: 4242, systems: [combat] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const owner = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 9, z: 0 }, hull: 80, hullMax: 80 });
  state.playerId = owner.id;
  const enemy = sim.spawn({ type: 'ship', team: 1, pos: { x: 10, z: 0 }, hull: 10, hullMax: 10 });
  const bolt = { id: 700, ownerId: enemy.id, vel: { x: -100, z: 0 }, data: { damage: 1000, kind: 'bullet' } };
  assert.throws(() => sim.registry.get('combat').onHit({
    targetId: enemy.id, ownerId: owner.id, damage: 1000,
  }), /requires a damage packet/);
  assert.equal(enemy.hull, 10);
  const kills = [];
  bus.on('entity:killed', p => kills.push([p.killerId, p.id]));
  state.ui.docked = true;
  bus.emit('projectile:hit', projectileHitPayload(bolt, owner, { x: 9, z: 0 }));
  assert.equal(owner.hull, 80);
  state.ui.docked = false;
  const lethal = projectileHitPayload({ ...bolt, ownerId: owner.id }, enemy, { x: 10, z: 0 });
  assert.equal(lethal.damagePacket.channels.kinetic, 1000);
  bus.emit('projectile:hit', lethal);
  assert.deepEqual(kills, [[owner.id, enemy.id]]);
});

test('an optic intercept cannot leak the intercepted payload into damage or status', t => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, combat] });
  t.after(() => sim.dispose());
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 10, z: 0 }, hull: 80, hullMax: 80, radius: 4,
    data: { opticMaterial: 'stone' } });
  const shot = sim.spawn({ type: 'projectile', team: 0, ownerId: 37, ttl: 2, radius: 1,
    pos: { x: 6, z: 0 }, vel: { x: 250, z: 0 }, data: { kind: 'bullet', damage: 100,
      damageType: 'energy', damagePacket: { channels: { thermal: 100 }, statuses: [{ id: 'status_burning' }] } } });
  const hit = projectileHitPayload(shot, rock, shot.pos);
  sim.bus.emit('projectile:hit', hit);
  assert.equal(hit.damage, 0);
  assert.equal(hit.damagePacket.channels.thermal, 0);
  assert.deepEqual(hit.damagePacket.statuses, []);
  assert.equal(rock.hull, 80);
});
