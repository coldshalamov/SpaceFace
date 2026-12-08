import assert from 'node:assert/strict';
import test from 'node:test';

import { SIM_TIER } from '../src/world/activityClassification.js';
import { entityNeedsFlightStep } from '../src/world/activityRuntime.js';
import { npcFlightNeedsCommand } from '../src/systems/flightV3.js';

test('entityNeedsFlightStep keeps exact/near and unclassified craft', () => {
  assert.equal(entityNeedsFlightStep({ alive: true }), true, 'no activity stamp → keep prior behavior');
  assert.equal(entityNeedsFlightStep({
    alive: true,
    activity: { simTier: SIM_TIER.S0_EXACT },
  }), true);
  assert.equal(entityNeedsFlightStep({
    alive: true,
    activity: { simTier: SIM_TIER.S1_NEAR },
  }), true);
  assert.equal(entityNeedsFlightStep({
    alive: true,
    activity: { simTier: SIM_TIER.S3_DORMANT, pinnedExact: true },
  }), true);
});

test('entityNeedsFlightStep shelves abstract/dormant/aggregate unless intent is live', () => {
  const dormant = {
    alive: true,
    activity: { simTier: SIM_TIER.S3_DORMANT },
    vel: { x: 12, z: 0 },
    data: {},
  };
  assert.equal(entityNeedsFlightStep(dormant), false);
  // Residual velocity alone must not keep a shelved actor on the 60 Hz integrator.
  assert.equal(npcFlightNeedsCommand(dormant), true, 'V3 motion gate alone would still step');
  dormant.data.intent = { moveX: 0.5, moveZ: 0 };
  assert.equal(entityNeedsFlightStep(dormant), true, 'wake-edge intent still steps');
});

test('a new moving-frame approach wakes a sleeping NPC without waking a matched stationary hold', () => {
  const entity = { alive: true, physicsSleeping: true, rot: 0, vel: { x: 0, z: 0 },
    data: { intent: { rendezvous: { velocity: { x: 0, z: 0 }, heading: 0 } } } };
  assert.equal(npcFlightNeedsCommand(entity), false, 'settled berth does not request redundant forces');
  entity.data.intent.rendezvous.velocity.x = 20;
  assert.equal(npcFlightNeedsCommand(entity), true, 'a receding berth requires physical thrust');
  entity.data.intent.rendezvous.velocity.x = 0;
  entity.data.intent.rendezvous.heading = Math.PI / 2;
  assert.equal(npcFlightNeedsCommand(entity), true, 'new approach heading requires a physical turn');
  entity.data.intent.rendezvous = { velocity: { x: NaN, z: 0 }, heading: 0 };
  assert.equal(npcFlightNeedsCommand(entity), false, 'invalid packets are not live movement commands');
});
