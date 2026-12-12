// Overheated guns say so in plain words with the seconds left — aggregate, never one weapon.
import assert from 'node:assert/strict';
import test from 'node:test';

import { weaponHeatSummary } from '../src/ui/weaponHeat.js';

test('mixed battery supplies the longest lock and releases it on the simulation clock', () => {
  const guns = [
    { defId: 'wpn_pulse_laser_s', _heat: 20, heatMax: 100, _lockUntil: 11 },
    { defId: 'wpn_autocannon_m', _heat: 90, heatMax: 100, _lockUntil: 12.4 },
  ];
  const summary = weaponHeatSummary(guns, null, 10);
  assert.ok(summary.locked);
  assert.equal(summary.lockRemainingS.toFixed(1), '2.4');
  weaponHeatSummary(guns, summary, 12.4);
  assert.equal(summary.locked, false);
  assert.equal(summary.lockRemainingS, 0);
});
