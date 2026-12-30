// STRUCT-ONE-COLLISION-LAW — the twelve-case table. One law decides what a collision
// does: closing speed, the two masses and the surface kind in; damage and the bank
// bounce out. Today's numbers (the four laws this ports: terrain crumple, the pilot
// wall law, the craft ram share, and the consequence energy proxy) are the expected
// values; where the old laws disagreed, the player law won and the table says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCollisionLaw } from '../src/combat/impulseKernel.js';

const CASES = [
  // [label, input, expected damage, expected branch]
  ['hostile terrain crumple hits the reference-mass cap', { closingSpeed: 100, mass: 16 }, 400, 'crumple'],
  ['heavier hull takes the inverse-mass fraction, uncapped', { closingSpeed: 300, mass: 60 }, 108, 'crumple'],
  ['at the crumple threshold a scrape is free', { closingSpeed: 30, mass: 16 }, 0, 'crumple'],
  ['pilot in Swarm reads the stake hull-share above 150', { victimClass: 'pilot', closingSpeed: 200, hullMax: 120, stake: 'contender' }, 20, 'pilot'],
  ['pilot at full speed caps at the default share', { victimClass: 'pilot', closingSpeed: 300, hullMax: 120 }, 36, 'pilot'],
  ['pilot in Adventure bites only a committed slam', { victimClass: 'pilot-adventure', closingSpeed: 300, hullMax: 120 }, 24, 'pilot'],
  ['pilot in Adventure under 240 banks free', { victimClass: 'pilot-adventure', closingSpeed: 200, hullMax: 120 }, 0, 'pilot'],
  ['peer craft ram reads the energy proxy, cap-bound', { closingSpeed: 100, solverDeltaV: 40, mass: 60, otherMass: 60, surface: 'craft' }, 190, 'energy'],
  ['a mass-150 craft is terrain for whatever hits it', { closingSpeed: 100, solverDeltaV: 40, mass: 16, otherMass: 150, surface: 'craft' }, 400, 'crumple'],
  ['a light striker reads the energy proxy on the heavy victim', { closingSpeed: 100, solverDeltaV: 40, mass: 150, otherMass: 16, surface: 'craft' }, 95, 'energy'],
  ['thrown debris reads the solver energy when its share is soft', { closingSpeed: 70, solverDeltaV: 30, mass: 60, otherMass: 10, surface: 'debris' }, 127.776, 'energy'],
  ['a line-struck hull reads the terrain crumple through a craft surface', { closingSpeed: 100, mass: 16, otherMass: 60, surface: 'craft', lineStruck: true, surfaceMultiplier: 1 }, 400, 'crumple'],
];

test('the one collision law reproduces today\'s twelve cases', () => {
  assert.equal(CASES.length, 12);
  for (const [label, input, damage, branch] of CASES) {
    const reading = resolveCollisionLaw(input);
    assert.equal(reading.branch, branch, `${label}: branch`);
    assert.ok(Math.abs(reading.damage - damage) < 1e-6, `${label}: damage ${reading.damage} ≈ ${damage}`);
  }
});

test('the bank rule is a parameter of the law, for every class', () => {
  assert.equal(resolveCollisionLaw({ closingSpeed: 150, mass: 16 }).bounceSpeed, 0, 'no bank at the floor');
  assert.ok(Math.abs(resolveCollisionLaw({ victimClass: 'pilot-adventure', closingSpeed: 300, hullMax: 120 }).bounceSpeed - 180) < 1e-9,
    'Adventure banks at 60% even where damage is free below 240');
  assert.equal(resolveCollisionLaw({ closingSpeed: 200, mass: 16, capSpeed: 90 }).bounceSpeed, 90,
    'the caller\'s governed combat speed caps the bank');
});

test('a cap-saturated ram share does not claim a raise it never felt', () => {
  // Both reads clamp to the 95 cap: the share is real but raised nothing.
  const reading = resolveCollisionLaw({ closingSpeed: 300, solverDeltaV: 5600 / 150, mass: 150, otherMass: 140, surface: 'craft' });
  assert.equal(reading.damage, 95, 'cap-bound either way');
  assert.equal(reading.shareDeltaV, 0, 'no ram raise to name');
  const raised = resolveCollisionLaw({ closingSpeed: 130, solverDeltaV: 40, mass: 16, otherMass: 90, surface: 'craft' });
  assert.ok(raised.shareDeltaV > 100, 'a share that does raise the damage is named');
});

test('unreadable inputs read zero damage on their branch, never throw', () => {
  assert.equal(resolveCollisionLaw({ closingSpeed: NaN, mass: 16 }).damage, 0);
  assert.equal(resolveCollisionLaw({ closingSpeed: 100, mass: 0 }).damage, 0);
  assert.equal(resolveCollisionLaw({ victimClass: 'pilot', closingSpeed: 300 }).damage, 0, 'no hullMax, no pilot reading');
  assert.equal(resolveCollisionLaw().damage, 0);
});
