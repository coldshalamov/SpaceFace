import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { fields } from '../src/systems/fields.js';
import { physics } from '../src/core/physics.js';
import { fragileCargo } from '../src/systems/fragileCargo.js';
import { addCargo } from '../src/systems/cargo.js';
import { applyFeatureConfigToMaps, PRODUCTION_FEATURES, restoreFeatureMaps, snapshotFeatureMaps } from '../src/data/featureFlags.js';

const POD_MASS = 24;        // real solver mass, above FIELD_COUPLING.refMass (12) → couple 0.5
const PLAYER_MASS = 12;
const POD_SPEED = 45;       // WU/s toward the player
const POD_START_X = 110;    // player at origin; repulsor radius is 170
const FRAGILE_ID = 'cmdty_quantum_cores';
const FRAGILE_QTY = 20;

async function bootRunaway(t) {
  const previous = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  t.after(() => restoreFeatureMaps(previous));
  const sim = createSimulation({
    seed: 90210,
    bus: createBus(),
    runtimeConfig: { profileId: 'production', features: PRODUCTION_FEATURES },
    systems: [fields, physics, fragileCargo],
  });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true, isPlayer: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 200, hullMax: 200, mass: PLAYER_MASS,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: PLAYER_MASS, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  assert.equal(addCargo(state, FRAGILE_ID, FRAGILE_QTY), FRAGILE_QTY, 'fragile load aboard');

  const physicsSys = sim.registry.get('physics');
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.equal(await physicsSys.prepareBackend(state), true, 'SG-02 rapier-dynamic backend initializes headless');
  t.after(() => sim.dispose());

  const pod = sim.spawn({
    type: 'cargo_pod', team: 9, pos: { x: POD_START_X, z: 0 }, radius: 10, collides: true,
    vel: { x: -POD_SPEED, z: 0 }, rot: 0, angVel: 0, mass: POD_MASS,
    hull: 60, hullMax: 60,
    physicsBody: { schemaVersion: 1, radius: 10, mass: POD_MASS, inertiaY: 40, dynamic: true, ccd: true, material: 'debris', revision: 0 },
    data: {},
  });
  assert.equal(pod.physicsBody.mass, POD_MASS, 'pod carries its real mass into the solver');

  const impacts = [];
  sim.bus.on('physics:impact', p => { if (p.playerInvolved) impacts.push(p.appliedPlayerDeltaV); });
  return { sim, state, player, pod, impacts };
}

for (const shove of [false, true]) test(shove ? 'Shove reverses the load before contact' : 'unbraked cargo hits the pilot and cracks the hold', async t => {
  const { sim, state, player, pod, impacts } = await bootRunaway(t);
  state.input.actions.deployRepulsor = shove;
  let closest = Infinity;
  for (let i = 0; i < 180; ++i) {
    sim.step();
    closest = Math.min(closest, Math.abs(pod.pos.x - player.pos.x));
  }
  const receipts = state.fragileCargo.receipts;
  const held = state.player.cargo.items[FRAGILE_ID];
  if (shove) {
    assert.ok(pod.vel.x > 0);
    assert.ok(closest > player.radius + pod.radius);
    assert.equal(impacts.length, 0);
    assert.equal(receipts.length, 0);
    assert.equal(held, FRAGILE_QTY);
  } else {
    assert.ok(impacts.some(dv => dv >= 18), 'a real hard hit');
    assert.equal(receipts.length, 1);
    assert.ok(receipts[0].totalQty > 0);
    assert.ok(Math.abs(receipts[0].playerDeltaV - impacts[0]) < 0.001);
    assert.equal(held, FRAGILE_QTY - receipts[0].totalQty);
  }
});
