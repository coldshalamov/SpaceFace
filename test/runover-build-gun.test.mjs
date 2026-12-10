// Run Over's Your build line names the gun the player ended with, not the free gun the run
// started with (CX-fh2-fix-runover-gun-label). The shapes are the live producers':
// survivalResults stamps openingEquipment { hullId, gun: { offerId, defId, slotIndex } } at
// wave 1, and the fitting authority keeps the final fit as defIds by slot on the owned ship.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  runOverFinalGunId, runOverBuildLine, weaponDisplayName,
} from '../src/ui/screens/crucible.js';

const RESULT = Object.freeze({
  openingEquipment: {
    hullId: 'ship_hornet',
    gun: { offerId: 'offer-opening', defId: 'wpn_autocannon_s', slotIndex: 0 },
  },
});
const PILOT = Object.freeze({ points: {}, nodes: [] });

function buildLine(result, ship) {
  const gunId = runOverFinalGunId(result, ship);
  return runOverBuildLine(PILOT, 'Hornet', gunId ? weaponDisplayName(gunId) : null);
}

test('a gun replaced in the armory mid-run is the gun Run Over names', () => {
  const ship = { defId: 'ship_hornet', fittings: ['wpn_railgun_m', null, null] };
  assert.equal(runOverFinalGunId(RESULT, ship), 'wpn_railgun_m');
  assert.equal(buildLine(RESULT, ship), 'Hornet + Railgun M');
});

test('with no final fit to read, Run Over falls back to the starting gun', () => {
  assert.equal(runOverFinalGunId(RESULT, null), 'wpn_autocannon_s');
  assert.equal(buildLine(RESULT, null), 'Hornet + Autocannon S');
});

test('a final fit with no gun fitted names no gun, never the starting one', () => {
  const ship = { defId: 'ship_hornet', fittings: [null, null, null] };
  assert.equal(runOverFinalGunId(RESULT, ship), null);
  assert.equal(buildLine(RESULT, ship), 'Hornet');
});
