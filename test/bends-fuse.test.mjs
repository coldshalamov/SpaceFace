import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { bombs } from '../src/systems/bombs.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { combat } from '../src/systems/combat.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
import { applyFeatureConfigToMaps, snapshotFeatureMaps, restoreFeatureMaps } from '../src/data/featureFlags.js';

function boot(t) {
  const previous = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  t.after(() => restoreFeatureMaps(previous));
  const sim = createSimulation({ seed: 60221, systems: [bombs, impulseCharges, combat] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  registry.get('combat').ensureKernel();
  const bombsSys = registry.get('bombs');
  const chargesSys = registry.get('impulseCharges');
  state.mode = 'flight';
  state.run = { ruleset: 'swarm', pilot: { nodes: [] } };
  state.player.cargo = { items: { cmdty_impulse_charge: 2 }, usedVolume: 2, usedMass: 1, capVolume: 40, capMass: 40 };

  const ship = (x, z, mass, team) => sim.spawn({
    type: 'ship', pos: { x, z }, team, mass, collides: true, radius: 8, hull: 2000, hullMax: 2000,
    shield: 0, armorHp: 0, data: {}, physicsBody: {
      schemaVersion: 1, dynamic: true, mass, radius: 8, inertiaY: 1000, shape: 'ball',
      material: 'ship', useMeasuredSkin: false, ccd: true,
    },
  });
  const player = ship(-120, 0, 32, 0);
  state.playerId = player.id;
  const heavy = ship(0, 0, 120, 1);
  const enemy = ship(2000, 0, 32, 1);

  const primed = [], bombDets = [], chargeDets = [], order = [];
  bus.on('bombs:primed', p => { primed.push(p); order.push(`primed:${p.bombId}`); });
  bus.on('bombs:detonated', p => bombDets.push(p));
  bus.on('charge:detonated', p => { chargeDets.push(p); order.push(`charge:${p.id}`); });

  const tick = (actions = {}) => {
    state.input.actions = actions;
    state.tick++;
    state.simTime = state.tick * SIM_DT;
    bombsSys.update(SIM_DT, state);
    chargesSys.update(SIM_DT, state);
  };
  return { state, bus, bombsSys, player, heavy, enemy, primed, bombDets, chargeDets, order, tick };
}

test('the second Bomb press fires the owned bomb and sticky, spares the hostile mine, and ignores a child dropped during receipt', t => {
  const { state, bus, bombsSys, player, heavy, enemy, primed, bombDets, chargeDets, order, tick } = boot(t);

  // Sticky charge, thrown for real and stuck on the heavy.
  state.input.aimWorld = { x: heavy.pos.x, z: heavy.pos.z };
  tick({ chargeThrow: true });
  const plate = state.entityList.find(e => e.type === 'charge');
  assert.ok(plate, 'chargeThrow put a live plate in the field');
  for (let i = 0; i < 90 && !plate.data.armed; i++) tick();
  assert.equal(plate.data.hostId, heavy.id, 'plate stuck to the heavy');
  assert.equal(plate.data.armed, true, 'plate armed on the host');

  // Owned drift bomb through the bay verb; hostile bomb through the NPC drop path.
  tick({ dropBomb: true });
  const own = state.entityList.find(e => e.type === 'bomb' && e.data.ownerId === player.id);
  assert.ok(own, 'dropBomb put a live drift bomb in the field');
  const hostile = bombsSys.drop(enemy, 'bomb_frag', state);
  assert.ok(hostile && hostile.data.ownerId === enemy.id, 'hostile bomb live under enemy ownership');

  // Both bombs armed before the press, so sparing the hostile is ownership, not the fuze.
  for (let i = 0; i < 120 && !(own.data.armed && hostile.data.armed); i++) tick();
  assert.ok(own.data.armed && hostile.data.armed, 'both bombs armed');
  assert.equal(own.data.phase, 'drift');
  assert.equal(hostile.data.phase, 'drift');

  // Child deployed during receipt: the first primed receipt drops one more owned bomb.
  const otherPayload = own.data.bombId === 'bomb_goo' ? 'bomb_frag' : 'bomb_goo';
  let child = null;
  bus.on('bombs:primed', p => {
    if (!child && p.bombId === own.id) child = bombsSys.drop(player, otherPayload, state);
  });
  primed.length = 0; bombDets.length = 0; chargeDets.length = 0; order.length = 0;

  tick({ deployRepulsor: true });
  assert.equal(primed.length + chargeDets.length, 0, 'Shove leaves the field intact');
  tick({ chargeDetonate: true });

  assert.equal(primed.filter(p => p.bombId === own.id && p.trigger === 'command').length, 1,
    'Bomb primed the owned drift bomb once, by command');
  assert.equal(chargeDets.filter(p => p.id === plate.id).length, 1,
    'the same press detonated the owned sticky charge once');
  assert.equal(plate.alive, false, 'sticky charge consumed');
  assert.ok(order.indexOf(`primed:${own.id}`) < order.indexOf(`charge:${plate.id}`),
    'stable drain: bombs resolve before charges');
  assert.equal(hostile.alive, true, 'hostile bomb survives the press');
  assert.equal(hostile.data.phase, 'drift', 'hostile bomb never primed');
  assert.ok(child && child.alive, 'child bomb was deployed during the receipt');
  assert.equal(child.data.phase, 'drift', 'child did not fire recursively on the same press');
  assert.equal(primed.some(p => p.bombId === child.id), false, 'no primed receipt for the child');

  // The child arms under its own fuze time but is not queued by the spent press.
  for (let i = 0; i < 45; i++) tick();
  assert.equal(child.data.armed, true, 'child armed on its own clock');
  assert.equal(child.data.phase, 'drift', 'child still unfired after arming');
  assert.equal(primed.some(p => p.bombId === child.id), false);
  assert.equal(bombDets.filter(p => p.bombId === own.id).length, 1, 'owned bomb resolved exactly once');
  assert.equal(hostile.data.phase, 'drift', 'hostile mine stays hostile and unfired');
});
