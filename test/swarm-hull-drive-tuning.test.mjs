import assert from 'node:assert/strict';
import test from 'node:test';

import { SHIPS } from '../src/data/ships.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { towClassMassFor } from '../src/systems/shipCapabilities.js';
import { fittingsFromDefaultModules, getDerivedStats } from '../src/systems/shipSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';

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

// TUNE-2 — the hulls that are ALLOWED to out-push the 18 t starter, each with the reason it is
// not a mistake. Everything heavier than the Kestrel and not named here must accelerate no harder
// than the Kestrel does, or the mass ladder has silently inverted again.
//
// These are exceptions to the mass read, not to the owner's law: each one is a lighter-but-hotter
// machine or a deliberately non-inertial one, and each is pinned by a band elsewhere in this file
// so the exemption cannot be used to sneak a hull past it.
const STARTER_ACCEL_EXCEPTIONS = Object.freeze({
  ship_hornet: 'interceptor dueling envelope: 24 t on the small GRAVIMETRIC field drive, which answers in a quarter second; its authored band caps the snap-spin at 2.75 rad/s and its low 168 cruise is the trade',
  ship_saucer: 'inertialess exotic: the 520 t hull carries the cheat-tier field drive whose whole premise is that mass does not answer to inertia; it is earned, banded at <= 280 accel and <= 240 cruise above',
});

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

test('TUNE-2 no hull heavier than the starter out-accelerates it without a named reason', () => {
  const starter = SHIPS.find((hull) => hull.id === 'ship_kestrel');
  assert.ok(starter, 'the fleet still has the Hitch to measure against');
  const starterAccel = accelOf(profileFor(starter.id));

  const offenders = [];
  for (const hull of SHIPS) {
    if (hull.id === starter.id) continue;
    if (!(Number(hull.mass) > Number(starter.mass))) continue;
    const accel = accelOf(profileFor(hull.id));
    if (accel <= starterAccel) continue;
    if (STARTER_ACCEL_EXCEPTIONS[hull.id]) continue;
    offenders.push(`${hull.id} (${hull.mass} t) pulls ${accel.toFixed(1)} against the Hitch's ${starterAccel.toFixed(1)}`);
  }
  assert.deepEqual(offenders, [],
    'mass decides who moves: a hull heavier than the starter must not out-accelerate it. '
    + `Exceptions must be listed in STARTER_ACCEL_EXCEPTIONS with a reason. Offenders: ${offenders.join('; ')}`);

  // Every listed exception must still be real work, not a leftover exemption for a hull that was
  // later fixed or deleted — a stale allowance is how an inverted ladder gets back in unnoticed.
  for (const [id, reason] of Object.entries(STARTER_ACCEL_EXCEPTIONS)) {
    const hull = SHIPS.find((row) => row.id === id);
    assert.ok(hull, `${id} is listed as a starter-accel exception but is not in the fleet`);
    assert.ok(Number(hull.mass) > Number(starter.mass), `${id} is lighter than the Hitch; drop its exception`);
    assert.ok(accelOf(profileFor(id)) > starterAccel,
      `${id} no longer out-accelerates the Hitch; drop its exception`);
    assert.ok(reason && reason.length > 30, `${id} must carry the reason its exemption exists`);
  }
});

test('TUNE-2 the gravimetric pair hauls in mass order and keeps its brake bite', () => {
  const bastion = profileFor('ship_bastion');
  const warden = profileFor('ship_warden');
  const kestrel = profileFor('ship_kestrel');

  // The 80 t corvette and the 150 t gunship share drive_gravimetric_m, so the hull-shape law is
  // the only thing that can separate them. The heavier gunship must land under the corvette.
  assert.ok(accelOf(warden) < accelOf(bastion),
    `the 150 t Warden (${accelOf(warden).toFixed(1)}) must pull less than the 80 t Bastion (${accelOf(bastion).toFixed(1)})`);
  // ...and both must haul behind the ship the player learns in.
  assert.ok(accelOf(bastion) < accelOf(kestrel),
    `the Bastion (${accelOf(bastion).toFixed(1)}) must not out-accelerate the Hitch (${accelOf(kestrel).toFixed(1)})`);

  // The field drive is a velocity servo: it plants harder than it pulls. That authored 1.18 ratio
  // is what keeps "a heavy ship hauls" from reading as "a heavy ship cannot stop".
  for (const [id, profile] of [['ship_bastion', bastion], ['ship_warden', warden]]) {
    assert.ok(profile.maxBrakeAccel > profile.maxAccel,
      `${id} must brake harder than it accelerates (${profile.maxBrakeAccel} vs ${profile.maxAccel})`);
  }
});


test('a Swarm starter weighs what it weighs in Adventure, and flies exactly as it did without the weight', () => {
  const flight = ({ propulsion, thrust, turnRate, maxSpeed, drag, bankFactor, massLoadFactor, pilotSpeed, boost, flightModel }) => {
    const { mass, inertia, ...helm } = flightModel;
    return { propulsion, thrust, turnRate, maxSpeed, drag, bankFactor, massLoadFactor, pilotSpeed, boost, helm };
  };
  for (const starter of NEW_GAME_STARTERS) {
    const adventure = fittingsFromDefaultModules(starter.shipId, starter.fittedModules);
    const { ballastT } = starter.swarmProfile;
    // As it launches; fitted out; and with a hold past what the drive is rated for.
    for (const [fittings, usedMass] of [[swarmDoorFittings(starter), 0], [adventure, 0], [adventure, 60]]) {
      const [swarm, bare] = ['crucible', undefined].map((combatProfile) => getDerivedStats(starter.shipId, fittings,
        { isPlayer: true, combatProfile, cargo: { usedMass } }));
      assert.deepEqual(flight(swarm), flight(bare), starter.name);
      for (const key of ['mass', 'dryMass', 'operationalMass']) assert.equal(swarm[key], bare[key] + ballastT, `${starter.name} ${key}`);
      assert.equal(swarm.flightModel.mass, swarm.mass);
      assert.ok(Math.abs(swarm.flightModel.inertia / bare.flightModel.inertia - swarm.mass / bare.mass) < 1e-9, 'and it is as hard to spin by a knock');
      if (usedMass === 0) assert.ok(towClassMassFor(swarm) > towClassMassFor(bare), 'the same engine push behind more weight tows more');
    }
    const launched = getDerivedStats(starter.shipId, swarmDoorFittings(starter), { isPlayer: true, combatProfile: 'crucible' }).mass;
    assert.ok(Math.abs(launched - getDerivedStats(starter.shipId, adventure).mass) <= 1, `${starter.name} launches at ${launched} t`);
  }
});
