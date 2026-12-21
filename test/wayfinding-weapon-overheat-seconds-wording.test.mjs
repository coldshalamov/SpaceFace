// SUPERSEDED: overheated-gun seconds wording ("2.4s" lock countdowns on the heat row)
// retired with player gun heat (Wave B, fh2-refvid-01) and the heat-display follow-up
// that deleted src/ui/weaponHeat.js. The new rule: no heat wording reaches the pilot.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { readClusterModel } from '../src/ui/orrery/hudAdapter.js';

test('a stamped hot/locked player bank produces no heat or lock wording in the cluster model', () => {
  const guns = [
    { defId: 'wpn_pulse_laser_s', _heat: 20, heatMax: 100, _lockUntil: 11 },
    { defId: 'wpn_autocannon_m', _heat: 90, heatMax: 100, _lockUntil: 12.4 },
  ];
  const pilot = { hull: 100, hullMax: 100, cap: 50, capMax: 100, vel: { x: 0, z: 0 }, rot: 0, data: { weapons: guns } };
  const model = readClusterModel({ simTime: 10 }, pilot, { ordnance: {} });
  assert.equal(model.heat, undefined, 'no heat fraction to word');
  assert.equal(model.heatLocked, undefined, 'no lock state to countdown');
  assert.equal(model.heatLockRemainingS, undefined, 'no seconds-left wording');
  assert.equal(model.heatWeaponName, undefined, 'no gun is named as overheated');
});

test('no source in the flight cluster still words an overheat countdown', () => {
  const clusterSrc = readFileSync(new URL('../src/ui/orrery/flightCluster.js', import.meta.url), 'utf8');
  const adapterSrc = readFileSync(new URL('../src/ui/orrery/hudAdapter.js', import.meta.url), 'utf8');
  assert.doesNotMatch(clusterSrc, /heatLockRemainingS|heatWeaponName|Overheated|Gun venting/);
  assert.doesNotMatch(adapterSrc, /weaponHeatSummary|heatLockRemainingS/);
});
