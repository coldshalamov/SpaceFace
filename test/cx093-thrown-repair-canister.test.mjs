// CX-093 — Focused sim tests for physical pickups, 80 WU small-pickup magnet drift,
// and thrown repair canisters healing whatever ship/drone they hit.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { mining, MAGNET_RANGE, isSmallMagnetPickup } from '../src/systems/mining.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import {
  REPAIR_CANISTER_MASS,
  SMALL_PICKUP_MAGNET_RANGE_WU,
  repairCanisterHealAmount,
} from '../src/core/pickupKind.js';
import { scoreMasslineTarget } from '../src/combat/masslineTargetScoring.js';

const DT = 1 / 60;

test('CX-093: a thrown repair canister slung via the Line heals a damaged wingman with zero kinetic damage', async () => {
  const sim = createSimulation({
    seed: 9301,
    systems: [physics, combat, masslineImpacts, collisionConsequences],
  });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    assert.equal(await sim.registry.get('physics').prepareBackend(state), true, 'Rapier physics backend ready');

    const player = sim.spawn({
      type: 'ship', team: 0, hull: 120, hullMax: 120, radius: 8, mass: 60,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    });
    state.playerId = player.id;

    // Damaged wingman ahead along +X.
    const wingman = sim.spawn({
      type: 'ship', team: 0, hull: 40, hullMax: 100, shield: 0, shieldMax: 40,
      radius: 8, mass: 50,
      pos: { x: 85, z: 0 }, vel: { x: 0, z: 0 },
      data: { wingman: true, fleetIndex: 0 },
    });

    // Physical repair canister latched by the player and slung toward the wingman.
    const canister = sim.spawn({
      type: 'pickup', radius: 5, mass: REPAIR_CANISTER_MASS, collides: true,
      physicsBody: { dynamic: true, mass: REPAIR_CANISTER_MASS },
      pos: { x: 40, z: 0 }, vel: { x: 140, z: 0 },
      data: { kind: 'repair_canister', repairCanister: true, masslineTetherable: true, amount: 1 },
    });

    const damageEvents = [];
    const repairEvents = [];
    const canisterEvents = [];
    const whipEvents = [];
    bus.on('combat:damage', (p) => damageEvents.push(p));
    bus.on('beam:repaired', (p) => repairEvents.push(p));
    bus.on('repair:canisterApplied', (p) => canisterEvents.push(p));
    bus.on('tether:whipImpact', (p) => whipEvents.push(p));

    // Step 1: player has the canister latched on the Line.
    state.player = state.player || {};
    state.player.tether = { active: true, targetId: canister.id, phase: 'loaded' };
    sim.step(DT);

    // Step 2: player releases / throws the canister toward the wingman.
    state.player.tether = { active: false, targetId: null, phase: 'idle' };
    bus.emit('massline:throw', { payloadId: canister.id, ownerId: player.id, payloadSpeed: 140 });

    const expectedHeal = repairCanisterHealAmount(canister, wingman);
    assert.ok(expectedHeal > 0, 'repair canister computes positive heal');

    for (let i = 0; i < 40; i++) {
      sim.step(DT);
      if (!canister.alive) break;
    }

    assert.equal(canister.alive, false, 'thrown repair canister is consumed on impact');
    assert.equal(wingman.hull, 40 + expectedHeal,
      `wingman hull heals from 40 to ${40 + expectedHeal} (got ${wingman.hull})`);
    assert.equal(damageEvents.length, 0, 'thrown repair canister deals zero kinetic damage');
    assert.equal(repairEvents.length, 1, 'emits beam:repaired receipt for repair VFX');
    assert.equal(repairEvents[0].targetId, wingman.id);
    assert.equal(repairEvents[0].source, 'repair_canister');
    assert.equal(canisterEvents.length, 1, 'emits repair:canisterApplied receipt');
    assert.equal(canisterEvents[0].restored, expectedHeal);
    assert.ok(whipEvents.length <= 1, 'at most one whip impact receipt');
  } finally {
    sim.dispose();
  }
});

test('CX-093: a thrown repair canister heals any damaged target (including a drone) and respects hullMax', () => {
  const sim = createSimulation({
    seed: 9302,
    systems: [combat],
  });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';

    const player = sim.spawn({
      type: 'ship', team: 0, hull: 100, hullMax: 100, radius: 8,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    });
    state.playerId = player.id;

    const drone = sim.spawn({
      type: 'drone', team: 0, hull: 92, hullMax: 100, radius: 5,
      pos: { x: 50, z: 0 }, vel: { x: 0, z: 0 },
    });

    const canister = sim.spawn({
      type: 'pickup', radius: 5, mass: REPAIR_CANISTER_MASS, collides: true,
      pos: { x: 48, z: 0 }, vel: { x: 80, z: 0 },
      data: { kind: 'swarm_repair', swarmRepair: true, repairAmount: 30, amount: 1 },
    });

    bus.emit('massline:throw', { payloadId: canister.id, ownerId: player.id });
    sim.step(DT);

    assert.equal(canister.alive, false, 'canister consumed on hitting damaged drone');
    assert.equal(drone.hull, 100, 'healing clamps cleanly at hullMax');
  } finally {
    sim.dispose();
  }
});

test('CX-093: small pickups within 80 WU magnet-drift; bigger canisters require the Line', () => {
  assert.equal(MAGNET_RANGE, 80);
  assert.equal(SMALL_PICKUP_MAGNET_RANGE_WU, 80);

  const sim = createSimulation({
    seed: 9303,
    systems: [mining],
  });
  try {
    const { state } = sim;
    state.mode = 'flight';
    state.player = {
      magnetRange: 0,
      miningBeam: { tierId: 'beam_mk1' },
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40 },
      credits: 0,
    };

    const player = sim.spawn({
      type: 'ship', team: 0, hull: 100, hullMax: 100, radius: 8,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    });
    state.playerId = player.id;

    const smallNear = sim.spawn({
      type: 'pickup', radius: 2.2, mass: 0.1, collides: true,
      pos: { x: 65, z: 0 }, vel: { x: 0, z: 0 },
      data: { kind: 'scrap', commodityId: 'cmdty_scrap_metal', amount: 1 },
    });
    const smallFar = sim.spawn({
      type: 'pickup', radius: 2.2, mass: 0.1, collides: true,
      pos: { x: 110, z: 0 }, vel: { x: 0, z: 0 },
      data: { kind: 'scrap', commodityId: 'cmdty_scrap_metal', amount: 1 },
    });
    const bigRepairCanister = sim.spawn({
      type: 'pickup', radius: 5, mass: REPAIR_CANISTER_MASS, collides: true,
      pos: { x: 55, z: 0 }, vel: { x: 0, z: 0 },
      data: { kind: 'repair_canister', repairCanister: true, amount: 1 },
    });
    const bigCargoPod = sim.spawn({
      type: 'pickup', radius: 3, mass: 12, collides: true,
      pos: { x: 55, z: 20 }, vel: { x: 0, z: 0 },
      data: { freightCustodyPod: true, kind: 'cargo', commodityId: 'cmdty_ore_iron', amount: 4 },
    });

    assert.equal(isSmallMagnetPickup(smallNear), true);
    assert.equal(isSmallMagnetPickup(bigRepairCanister), false);
    assert.equal(isSmallMagnetPickup(bigCargoPod), false);

    for (let i = 0; i < 10; i++) sim.step(DT);

    assert.ok(smallNear.vel.x < -20, `small pickup inside 80 WU drifts toward ship (vx=${smallNear.vel.x})`);
    assert.equal(smallFar.vel.x, 0, 'small pickup beyond 80 WU does not auto-magnet');
    assert.equal(bigRepairCanister.vel.x, 0, 'repair canister inside 80 WU does not auto-magnet (requires Line)');
    assert.equal(bigCargoPod.vel.x, 0, 'cargo canister inside 80 WU does not auto-magnet (requires Line)');

    // Confirm bigger canisters are latch-eligible physical targets for the Line.
    const score = scoreMasslineTarget(player, bigRepairCanister, { maxRange: 300 });
    assert.ok(score && score.score > 0 && score.rating !== 'ineligible',
      `repair canister scores positively as a Line latch target (got ${JSON.stringify(score)})`);
  } finally {
    sim.dispose();
  }
});
