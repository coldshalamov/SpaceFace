import assert from 'node:assert/strict';
import test from 'node:test';

import { SHIPS } from '../src/data/ships.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

function profileFor(id) {
  const spec = makeShipEntitySpec(id, { isPlayer: false, player: null });
  return spec.propulsion;
}

function accelOf(profile) {
  return profile.mainAccel ?? profile.maxAccel ?? profile.rcsForwardAccel ?? profile.fieldAccel ?? 0;
}

function speedOf(profile) {
  return profile.combatSpeed ?? profile.maxSpeed ?? 0;
}

test('SWARM-TUNE-1 no two different hulls clone the same turn and acceleration', () => {
  const seen = new Map();
  for (const hull of SHIPS) {
    const profile = profileFor(hull.id);
    const key = `${profile.maxYawRate.toFixed(6)}|${accelOf(profile).toFixed(6)}`;
    const prior = seen.get(key);
    assert.ok(!prior, `${hull.id} clones ${prior}'s turn+accel (${key})`);
    seen.set(key, hull.id);
  }
});

test('SWARM-TUNE-1 shared drives step down with hull mass and handling', () => {
  const pairs = [
    ['ship_pelican', 'ship_kestrel'],
    ['ship_drifter', 'ship_kestrel'],
    ['ship_atlas', 'ship_mule'],
    ['ship_warden', 'ship_bastion'],
    ['ship_leviathan', 'ship_colossus'],
  ];
  for (const [heavyId, lightId] of pairs) {
    const heavy = profileFor(heavyId);
    const light = profileFor(lightId);
    assert.ok(heavy.maxYawRate < light.maxYawRate,
      `${heavyId} turn ${heavy.maxYawRate} should be below ${lightId} ${light.maxYawRate}`);
    assert.ok(accelOf(heavy) < accelOf(light),
      `${heavyId} accel ${accelOf(heavy)} should be below ${lightId} ${accelOf(light)}`);
  }
});

test('SWARM-TUNE-1 the player-hull ladder keeps its authored outliers inside the readable bands', () => {
  const p = Object.fromEntries(SHIPS.map((hull) => [hull.id, profileFor(hull.id)]));
  assert.ok(p.ship_hornet.maxYawRate <= 2.75, `hornet snap-spin ${p.ship_hornet.maxYawRate}`);
  assert.ok(p.ship_bastion.maxYawRate < p.ship_kestrel.maxYawRate, 'bastion must not out-turn the Hitch');
  assert.ok(p.ship_warden.maxYawRate < p.ship_kestrel.maxYawRate, 'warden must not out-turn the Hitch');
  assert.ok(speedOf(p.ship_ironback) <= 185, `ironback cruise ${speedOf(p.ship_ironback)}`);
  assert.ok(speedOf(p.ship_hawser) <= 200, `hawser cruise ${speedOf(p.ship_hawser)}`);
  assert.ok(speedOf(p.ship_colossus) <= 140, `colossus cruise ${speedOf(p.ship_colossus)}`);
  assert.ok(speedOf(p.ship_leviathan) < speedOf(p.ship_colossus), 'leviathan must be slower than colossus');
  assert.ok(speedOf(p.ship_ranger) >= 160, `ranger cruise ${speedOf(p.ship_ranger)}`);
  assert.ok(speedOf(p.ship_saucer) <= 240, `saucer cruise ${speedOf(p.ship_saucer)}`);
  assert.ok(p.ship_saucer.maxYawRate <= 3.4, `saucer spin ${p.ship_saucer.maxYawRate}`);
  assert.ok((p.ship_saucer.maxAccel ?? 0) <= 280, `saucer accel ${p.ship_saucer.maxAccel}`);
});
