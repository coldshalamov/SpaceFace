import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../src/core/physics.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
import { applyFeatureConfigToMaps, snapshotFeatureMaps, restoreFeatureMaps } from '../src/data/featureFlags.js';

function stick(t, mass = 16) {
  const previous = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  t.after(() => restoreFeatureMaps(previous));
  const sim = createSimulation({ seed: 239, systems: [impulseCharges, combat, collisionConsequences] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const kernel = registry.get('combat').ensureKernel();
  const charges = registry.get('impulseCharges');
  state.mode = 'flight';
  state.run = { ruleset: 'swarm', pilot: { nodes: ['gunner_flame'] } };
  state.player.cargo = { items: { cmdty_impulse_charge: 1 }, usedVolume: 2, usedMass: 1, capVolume: 40, capMass: 40 };
  const ship = (x, z, mass = 16, team = 1) => sim.spawn({
    type: 'ship', pos: { x, z }, team, mass, collides: true, radius: 8, hull: 2000, hullMax: 2000,
    shield: 0, armorHp: 0, data: {}, physicsBody: {
      schemaVersion: 1, dynamic: true, mass, radius: 8, inertiaY: 1000, shape: 'ball',
      material: 'ship', useMeasuredSkin: false, ccd: true,
    },
  });
  const player = ship(-120, 0, 32, 0);
  state.playerId = player.id;
  const host = ship(0, 0, mass);
  const splash = ship(0, 48);
  const downstream = ship(95, 0);
  const blasts = [], damage = [];
  bus.on('charge:detonated', event => blasts.push(event));
  bus.on('combat:damage', e => damage.push({ attacker: e.attackerId, target: e.targetId, kind: e.origin?.kind }));
  const update = actions => {
    state.input.actions = actions;
    state.tick++;
    state.simTime = state.tick * SIM_DT;
    charges.update(SIM_DT, state);
  };
  state.input.aimWorld = { x: 0, z: 0 };
  update({ chargeThrow: true });
  const plate = state.entityList.find(b => b.type === 'charge');
  assert.ok(plate, 'the throw consumed a real cargo charge');
  for (let i = 0; i < 65 && !plate.data.armed; i++) update({});
  assert.equal(plate.data.hostId, host.id);
  assert.equal(host.carry, undefined);
  const pop = () => update({ chargeDetonate: true });
  return { state, bus, registry, kernel, player, host, splash, downstream, plate, blasts, damage, pop, sim };
}

test('a stuck charge launches the host into another ship, only that second impact lights it', async t => {
  const { state, bus, registry, kernel, player, host, splash, downstream, blasts, damage, pop } = stick(t);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  const producer = Object.assign(Object.create(physics), { registry, bus, _sg02: owner,
    _pairMaterialScratch: {}, _sg02ImpactOptionsScratch: {} });
  owner.syncFromEntities(state.entityList);
  pop();
  assert.equal(blasts.length, 1);
  assert.equal(blasts[0].hostId, host.id);
  assert.equal(host.carry?.flame, 1);
  assert.equal(readRecentImpulseProvenance(host, state.tick)?.actorId, player.id);
  assert.equal(splash.carry, undefined);
  assert.ok(splash.hull < splash.hullMax);
  assert.equal(downstream.hull, downstream.hullMax);
  const shove = blasts[0].shoves.find(s => s.id === host.id);
  for (let i = 0; i < 100; i++) {
    state.tick++;
    state.simTime = state.tick * SIM_DT;
    owner.step(SIM_DT, state.tick);
    if (i === 0) assert.ok(Math.abs(host.vel.x * host.mass - shove.mag) < 0.1, 'exactly one accepted launch');
    producer._emitSg02ContactImpacts(state);
    bus.flush();
    registry.get('collisionConsequences').update(SIM_DT, state);
    const rt = state.combat.entities[downstream.id];
    if (rt) kernel.statuses.advance(downstream, rt, kernel.routeDamage);
  }
  const burn = state.combat.entities[downstream.id]?.statuses?.status_burning;
  assert.equal(burn?.stacks, 1, 'native hit carried a single Flame stack');
  assert.equal(burn?.attackerId, player.id);
  assert.equal(state.combat.entities[splash.id]?.statuses?.status_burning, undefined);
  assert.deepEqual(damage.filter(e => e.target === downstream.id && e.kind === 'collision'),
    [{ target: downstream.id, attacker: player.id, kind: 'collision' }]);
});

test('a weak blast moves a heavy host without making it an attack', t => {
  const { host, pop } = stick(t, 300);
  pop();
  assert.equal(host.carry, undefined);
  assert.equal(consumePhysicsCommand(host)?.impulses.length, 1);
});

test('a rejected impulse never earns carry and its ordinary splash still lands', t => {
  const { sim, host, pop } = stick(t);
  sim.helpers.combatPhysics = { applyImpulse: () => false };
  pop();
  assert.equal(host.carry, undefined);
  assert.equal(consumePhysicsCommand(host), null);
  assert.ok(host.hull < host.hullMax);
});

test('a replacement at the same pose and ID cannot inherit a sticky launch', t => {
  const { host, plate, blasts, pop } = stick(t);
  host.occupantGeneration++;
  pop();
  assert.equal(plate.data.hostId, null);
  assert.equal(blasts[0].hostId, null);
  assert.equal(host.carry, undefined);
  assert.ok(host.hull < host.hullMax, 'the freed charge still explodes at the old pose');
});
