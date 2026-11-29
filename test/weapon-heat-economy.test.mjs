import assert from 'node:assert/strict';
import test from 'node:test';

import { WEAPONS } from '../src/data/weapons.js';

const byId = new Map(WEAPONS.map((weapon) => [weapon.id, weapon]));
const heatRate = (weapon) => weapon.continuous
  ? (Number(weapon.heatPerSec) || 0)
  : (Number(weapon.heatPerShot) || 0) * (Number(weapon.rof) || 0);
const realDps = (weapon) => Number(weapon.dps) || 0;

test('SWARM-TUNE-1 every real player gun has a finite heat budget and a nonzero burn rate', () => {
  for (const weapon of WEAPONS) {
    if (!(realDps(weapon) >= 10)) continue; // token-damage impulse/primer tools are not damage guns
    assert.ok(Number.isFinite(weapon.heatMax) && weapon.heatMax > 0,
      `${weapon.id} has broken heatMax ${weapon.heatMax}`);
    assert.ok(heatRate(weapon) > 0, `${weapon.id} has no heat burn rate`);
    const dps = realDps(weapon);
    const rate = heatRate(weapon);
    if (dps >= 150) assert.ok(rate >= 35, `${weapon.id}: ${dps} dps at only ${rate} heat/s`);
    else if (dps >= 60) assert.ok(rate >= 20 || (weapon.heatPerShot || 0) >= 40,
      `${weapon.id}: ${dps} dps at only ${rate} heat/s`);
    else if (dps >= 25) assert.ok(rate >= 12 || (weapon.heatPerShot || 0) >= 15,
      `${weapon.id}: ${dps} dps at only ${rate} heat/s`);
  }
});

test('SWARM-TUNE-1 audited heat outliers land on their budgets', () => {
  const expected = {
    wpn_incinerator_m: [105, 64, 100],
    wpn_plasma_cannon_m: [102, 60, 100],
    wpn_railgun_m: [84, 30, 100],
    wpn_siege_lance_l: [210, 40, 100],
    wpn_emp_disruptor_m: [68, 34.5, 100],
    wpn_flak_turret_s: [32, 20, 100],
    wpn_missile_rack_m: [56, 24, 100],
    unique_nestbreaker_rack: [78.4, 28, 100],
    wpn_torpedo_l: [80, 22.5, 100],
    wpn_rcs_disruptor_m: [22.4, 21, 100],
    wpn_thermal_cooker: [45, 38, 100],
    wpn_arc_caster: [19, 14.4, 100],
    wpn_pulse_laser_m: [72, 42, 100],
    wpn_saucer_death_ray: [220, 75, 240],
    wpn_saucer_annihilator: [240, 85.5, 240],
  };
  for (const [id, [dps, rate, heatMax]] of Object.entries(expected)) {
    const weapon = byId.get(id);
    assert.ok(weapon, `${id} exists`);
    assert.equal(realDps(weapon), dps, `${id} dps`);
    assert.ok(Math.abs(heatRate(weapon) - rate) < 0.051, `${id} heat rate ${heatRate(weapon)} != ${rate}`);
    assert.equal(weapon.heatMax, heatMax, `${id} heatMax`);
  }
});

test('SWARM-TUNE-1 impulse weapons keep their identity without spam or projectile absurdity', () => {
  assert.equal(byId.get('wpn_mass_driver').impulsePerHit, 900);
  assert.equal(byId.get('wpn_sticky_detonator').impulsePerHit, 1200);
  assert.equal(heatRate(byId.get('wpn_mass_driver')), 28);
  assert.equal(heatRate(byId.get('wpn_sticky_detonator')), 28);
  assert.equal(byId.get('wpn_tumbler_m').projSpeed, 520);
  assert.equal(byId.get('wpn_tumbler_m').impulsePerHit, 900);
  assert.ok(byId.get('wpn_tumbler_m').impulsePerHit > 0, 'the tumbler still shoves');
});
