import assert from 'node:assert/strict';
import test from 'node:test';

import {
  shipPitchCandidates,
  updateShipPitchPresentation,
} from '../src/render/shipPitchPresentation.js';
import { projectHullSocket } from '../src/render/instanceLayer/poseOffsets.js';

function craft(type = 'ship', overrides = {}) {
  return {
    alive: true,
    type,
    flags: { boosting: false, docked: false },
    vel: { x: 0, z: 0 },
    rot: 0,
    maxSpeed: 100,
    pitch: 0,
    ...overrides,
  };
}

function closeTo(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 1e-12, `${message}: expected ${expected}, got ${actual}`);
}

test('ship pitch uses the maintained ship-like domain and preserves exact craft cues', () => {
  const boostingShip = craft('ship', {
    flags: { boosting: true, docked: false },
    vel: { x: 100, z: 0 },
  });
  const cruiseDrone = craft('drone', { vel: { x: 50, z: 0 } });
  const unrelatedIndexedOut = craft('ship', {
    flags: { boosting: true, docked: false },
    vel: { x: 100, z: 0 },
  });
  const state = {
    entityList: [boostingShip, { alive: true, type: 'asteroid', pitch: 0 }, unrelatedIndexedOut, cruiseDrone],
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      shipLike: [boostingShip, cruiseDrone],
    },
  };

  assert.equal(shipPitchCandidates(state), state.entityIndex.shipLike);
  assert.equal(updateShipPitchPresentation(state, 1), 2, 'frame dt is clamped while both indexed craft update');

  // One world step is at most WORLD_DT_MAX_S (0.25 s); a longer delta is clamped to it.
  const easing = 1 - Math.exp(-6 * 0.25);
  closeTo(boostingShip.pitch, -0.13 * easing, 'afterburner pitch cue');
  closeTo(cruiseDrone.pitch, -0.025 * easing, 'cruise pitch cue');
  assert.equal(unrelatedIndexedOut.pitch, 0,
    'unrelated authoritative entities are not visited once the ship-like index is available');
});

test('thrust lean loads faster than it returns, and a heavy hull takes longer', () => {
  const lean = (mass, boosting, pitch) => {
    const ship = craft('ship', { mass, pitch, bank: 0, flags: { boosting, docked: false } });
    updateShipPitchPresentation({ entityList: [ship] }, 0.1);
    return ship.pitch;
  };
  const loaded = -lean(24, true, 0);
  const released = 0.13 + lean(24, false, -0.13);
  assert.ok(loaded > released * 1.5, `load ${loaded} vs return ${released}`);
  assert.ok(-lean(600, true, 0) < loaded * 0.7, 'heavy hulls lag');
});

test('overhead a shove rolls beside the lean flight gave the ship, and ends on a teleport or a new occupant', () => {
  for (const change of [
    (ship) => { ship.pos.x += 900; },
    (ship) => { ship.occupantGeneration = 2; },
  ]) {
    const ship = craft('ship', { id: 1, bank: 0.3, pos: { x: 0, z: 0 }, occupantGeneration: 1,
      externalShoveReceipt: '60|0|8|8' });
    const state = { playerId: 1, tick: 60, entityList: [ship] };
    updateShipPitchPresentation(state, 1 / 60, 1);
    state.tick = 64;
    updateShipPitchPresentation(state, 1 / 60, 1.05);
    assert.ok(ship.presentation.externalShove.bank > 0.02, 'the shove is live');
    change(ship);
    updateShipPitchPresentation(state, 1 / 60, 1.07);
    assert.equal(ship.presentation.externalShove, undefined);
    assert.equal(ship.bank, 0.3, 'flight alone writes the bank');
  }
});

// A live shove on the player in third person, where it takes the wings, driven by the mirrored receipt the page really receives.
function shovedPlayer(receipt) {
  const ship = craft('ship', { id: 1, bank: 0, pos: { x: 0, z: 0 }, occupantGeneration: 1,
    externalShoveReceipt: receipt });
  const state = { playerId: 1, tick: 60, entityList: [ship], camera: { zoomView: 'racing' } };
  let now = 1;
  const step = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      now += 1 / 60;
      state.tick++;
      updateShipPitchPresentation(state, 1 / 60, now);
    }
  };
  updateShipPitchPresentation(state, 1 / 60, now);
  step(4);
  assert.ok(Math.abs(ship.bank) > 0.02 && ship.presentation.externalShove, 'the shove is live');
  return { ship, step };
}

// The analytic fallback for a starboard mount, with the arguments the VFX callers pass. A mount
// on the centre line would not move under roll.
function starboardSocket(ship) {
  return projectHullSocket({}, 0, 6, ship.rot, ship.presentation?.tumble || ship);
}

test('the roll of an ended shove levels, and hull sockets level with it', () => {
  const ends = {
    teleport: (ship) => { ship.pos.x += 900; },
    occupant: (ship) => { ship.occupantGeneration = 2; },
  };
  for (const [name, end] of Object.entries(ends)) {
    for (const receipt of ['60|0|8|8', '60|0|-8|8']) {
      const { ship, step } = shovedPlayer(receipt);
      const staleBank = ship.bank;
      assert.ok(Math.abs(starboardSocket(ship).y) > 0.1, 'the live roll moves the mount');
      end(ship);
      step();
      assert.equal(ship.presentation.externalShove, undefined);
      const eased = ship.bank / staleBank;
      assert.ok(eased > 0.8 && eased < 1, `${name}: the roll eases out instead of snapping, got ${eased}`);
      // Even the largest shove roll (0.42) falls under 0.0005 in 1.13 s at the 6/s level rate.
      step(69);
      for (let i = 0; i < 30; i++) {
        assert.equal(ship.bank, 0, `${name}: level inside the settle window, and it stays level`);
        const socket = starboardSocket(ship);
        assert.ok(Math.abs(socket.y) < 1e-12 && Math.abs(socket.z - 6) < 1e-12,
          `${name}: the mount sits on the levelled hull`);
        step();
      }
      assert.equal(ship.presentation.shoveBankLeft, undefined);
    }
  }
});

test('a shove that settles on its own leaves no roll behind', () => {
  const { ship, step } = shovedPlayer('60|0|8|8');
  step(150);
  assert.equal(ship.presentation.externalShove, undefined);
  assert.equal(ship.bank, 0);
});

test('levelling an ended shove gives way to the first bank flight writes', () => {
  const { ship, step } = shovedPlayer('60|0|8|8');
  ship.pos.x += 900;
  step(3);
  assert.ok(ship.bank > 0.02, 'still levelling');
  ship.bank = 0.2; // the steering bank flight writes on its next step
  step(60);
  assert.equal(ship.bank, 0.2, 'a steady turn keeps its bank');

  const steering = shovedPlayer('60|0|8|8');
  steering.ship.bank = 0.2; // flight wrote after the last shove frame, before the teleport
  steering.ship.pos.x += 900;
  steering.step(60);
  assert.equal(steering.ship.bank, 0.2, 'a bank the shove did not write is never claimed');
});

test('ship pitch keeps legacy fallback, lifecycle skips, and zero settling', () => {
  const active = craft('ship', { pitch: 0.0004 });
  const docked = craft('ship', {
    flags: { boosting: true, docked: true },
    pitch: 0.2,
  });
  const dead = craft('drone', { alive: false, pitch: -0.2 });
  const asteroid = { alive: true, type: 'asteroid', pitch: 0.3 };
  const state = { entityList: [active, docked, dead, asteroid] };

  assert.equal(shipPitchCandidates(state), state.entityList);
  assert.equal(updateShipPitchPresentation(state, 1 / 60), 1);
  assert.equal(active.pitch, 0, 'idle near-zero pitch still settles exactly to level');
  assert.equal(docked.pitch, 0.2, 'docked craft retain their previous render-only pitch state');
  assert.equal(dead.pitch, -0.2);
  assert.equal(asteroid.pitch, 0.3);
});

test('ship pitch writes and clears a separate resident thrown-trail plan from live velocity', () => {
  const thrown = craft('ship', {
    id: 2,
    radius: 6,
    vel: { x: 120, z: 0 },
    angVel: 3,
    bank: 0,
  });
  const status = {
    id: 'status_tumbling',
    attackerId: 1,
    data: { cause: 'thrown', startedAt: 1, until: 5, spin: 3 },
  };
  const state = {
    playerId: 1,
    player: { targetId: 2 },
    simTime: 2,
    entityList: [thrown],
    combat: { entities: { 2: { statuses: { status_tumbling: status } } } },
    settings: {
      video: { motionReduce: false, flashReduce: false },
      accessibility: { flashReduce: false },
    },
  };

  assert.equal(updateShipPitchPresentation(state, 1 / 60), 1);
  const tumbleRecord = thrown.presentation.tumble;
  const trailRecord = thrown.presentation.thrownTrail;
  assert.notEqual(trailRecord, tumbleRecord, 'translational trail stays separate from angular cues');
  assert.equal(tumbleRecord.cause, 'thrown');
  assert.equal(tumbleRecord.attackerId, 1);
  assert.equal(tumbleRecord.playerCaused, true,
    'angular presentation retains exact active-status causality without owning the trail');
  assert.equal(trailRecord.active, true);
  assert.equal(trailRecord.axisX, 1);
  assert.equal(trailRecord.axisZ, 0);
  assert.equal(trailRecord.admissionPriority, 0.98);

  thrown.vel.x = 0;
  thrown.vel.z = 120;
  updateShipPitchPresentation(state, 1 / 60);
  assert.equal(thrown.presentation.thrownTrail, trailRecord, 'trail plan remains resident');
  assert.equal(trailRecord.axisX, 0);
  assert.equal(trailRecord.axisZ, 1, 'resident plan follows the current velocity, not prior history');

  delete state.combat.entities[2].statuses.status_tumbling;
  updateShipPitchPresentation(state, 1 / 60);
  assert.equal(trailRecord.active, false, 'status exit clears the record in place');

  state.combat.entities[2].statuses.status_tumbling = status;
  thrown.alive = true;
  thrown.vel.x = 120;
  thrown.vel.z = 0;
  updateShipPitchPresentation(state, 1 / 60);
  assert.equal(trailRecord.active, true);
  thrown.alive = false;
  assert.equal(updateShipPitchPresentation(state, 1 / 60), 0);
  assert.equal(trailRecord.active, false, 'death clears stale trail intent without replacing it');
});

test('fallback recovery does not inherit another craft\'s sim recovery signs', () => {
  const hotRecovering = craft('ship', { id: 11, bank: 0, pitch: 0, data: {} });
  const fallback = craft('ship', { id: 12, bank: 1.2, pitch: -2.4, data: {} });
  fallback.presentation = {
    wasTumbling: true,
    _lastTumbleBank: 1.2,
    _lastTumblePitch: -2.4,
    _lastTumbleFlipAxis: 'pitch',
    _lastTumbleSpinRate: 0.8,
  };
  const state = {
    playerId: 99,
    tick: 600,
    entityList: [hotRecovering, fallback],
    entities: new Map([[11, hotRecovering], [12, fallback]]),
    settings: {},
    render: { tumbleEvents: new Map() },
    combat: {
      entities: {},
      tumble: {
        11: {
          mode: 'recover', startedAt: 9.5, until: 10.5,
          pitchAngle: 4.5, rollAngle: -2.5, pitchVel: 3, rollVel: -1,
          arrestLocked: true, arrestPitch: 4, arrestRoll: -2,
          targetPitch: 0.2, targetRoll: -0.1,
          pulseCount: 3, pulseIndex: 2, pulseIntensity: 0.9,
          settlePhase: 0.4, noseOvershoot: 0.07,
          flipSign: -1, yawSign: -1, updatedAt: 10,
        },
      },
    },
  };

  updateShipPitchPresentation(state, 1 / 60, 10);

  assert.equal(hotRecovering.presentation.tumble.flipSign, -1, 'the live sim mirror keeps its own signs');
  assert.equal(hotRecovering.presentation.tumble.yawSign, -1);
  assert.equal(fallback.presentation.tumble.flipSign, 1,
    'the fallback recovery derives its flip direction from its own stored pose');
  assert.equal(fallback.presentation.tumble.yawSign, 1,
    'the fallback recovery does not inherit the previous craft\'s yaw trim sign');
});
