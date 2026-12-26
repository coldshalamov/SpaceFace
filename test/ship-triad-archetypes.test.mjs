import assert from 'node:assert/strict';
import test from 'node:test';

import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SHIPS } from '../src/data/ships.js';
import { fittingsFromDefaultModules, getDerivedStats, makeShipEntitySpec } from '../src/systems/ships.js';
import { toughnessRawFor } from '../src/ui/ship/shipStats.js';

const IDS = Object.freeze({
  balanced: 'ship_kestrel',
  light: 'ship_wasp',
  juggernaut: 'ship_mule',
});

function hull(id) {
  const row = SHIPS.find((ship) => ship.id === id);
  assert.ok(row, `missing hull ${id}`);
  return row;
}

function profile(id) {
  return makeShipEntitySpec(id, { isPlayer: false, player: null }).propulsion;
}

function closeRatio(actual, expected, label, tolerance = 0.04) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected}, got ${actual}`);
}

function starterFit(id) {
  const starter = NEW_GAME_STARTERS.find((row) => row.shipId === id);
  assert.ok(starter, `missing starter for ${id}`);
  return fittingsFromDefaultModules(id, starter.fittedModules);
}

function adventureToughness(id) {
  return toughnessRawFor(getDerivedStats(id, starterFit(id), { isPlayer: true }));
}

function swarmToughness(id) {
  const fittings = fittingsFromDefaultModules(id, ['wpn_pulse_laser_s']);
  return toughnessRawFor(getDerivedStats(id, fittings, { isPlayer: true, combatProfile: 'crucible' }));
}

test('SHIP-TRIAD-1 the starter trio owns light/balanced/juggernaut mass and speed shape', () => {
  const balanced = hull(IDS.balanced);
  const light = hull(IDS.light);
  const juggernaut = hull(IDS.juggernaut);

  closeRatio(light.mass / balanced.mass, 0.6, 'light hull mass against balanced');
  closeRatio(juggernaut.mass / light.mass, 3.0, 'juggernaut hull mass against light');
  assert.ok(light.collisionRadius < balanced.collisionRadius);
  assert.ok(juggernaut.collisionRadius >= 1.8 * light.collisionRadius,
    'the ram truck occupies almost twice the lane width of a light fighter');

  const balancedProfile = profile(IDS.balanced);
  const lightProfile = profile(IDS.light);
  const juggernautProfile = profile(IDS.juggernaut);
  closeRatio(lightProfile.combatSpeed / balancedProfile.combatSpeed, 1.25, 'light top speed against balanced', 0.05);
  assert.ok(juggernautProfile.combatSpeed > balancedProfile.combatSpeed
    && juggernautProfile.combatSpeed < lightProfile.combatSpeed,
    'on a long straight the Mule catches a scout but the Shiv can still outrun it');
  assert.ok(juggernautProfile.combatSpeed > juggernaut.signature.blade.runUpSpeed);
  assert.ok(juggernautProfile.mainAccel < 0.5 * lightProfile.mainAccel);
  assert.ok(lightProfile.mainAccel > balancedProfile.mainAccel,
    `light accel ${lightProfile.mainAccel} must beat balanced ${balancedProfile.mainAccel}`);
  assert.ok(juggernautProfile.mainAccel < balancedProfile.mainAccel,
    `juggernaut accel ${juggernautProfile.mainAccel} must sit below balanced ${balancedProfile.mainAccel}`);
  assert.ok(lightProfile.yawAccel > balancedProfile.yawAccel,
    `light yaw response ${lightProfile.yawAccel} must beat balanced ${balancedProfile.yawAccel}`);
  assert.ok(juggernautProfile.yawAccel < balancedProfile.yawAccel,
    `juggernaut yaw response ${juggernautProfile.yawAccel} must sit below balanced ${balancedProfile.yawAccel}`);
});

test('SHIP-TRIAD-1 Adventure and Swarm effective HP keep the same shape', () => {
  for (const [label, toughnessFor] of [['adventure', adventureToughness], ['swarm', swarmToughness]]) {
    const balanced = toughnessFor(IDS.balanced);
    const light = toughnessFor(IDS.light);
    const juggernaut = toughnessFor(IDS.juggernaut);
    closeRatio(light / balanced, 0.65, `${label} light effective HP against balanced`, 0.08);
    closeRatio(juggernaut / balanced, 1.8, `${label} juggernaut effective HP against balanced`, 0.08);
  }
});
