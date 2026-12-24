import assert from 'node:assert/strict';
import test from 'node:test';
import { MODULES } from '../src/data/modules.js';
import { stationShopOffer } from '../src/systems/ships.js';
import { visibleFittingsForEntity } from '../src/render/partsLibrary.js';

const shelf = [
  ['mod_winch_hd', 14000],
  ['mod_pinball_rush', 18000],
  ['mod_pds_servo_s', 23000],
];

test('Helios offers all three small utilities before the first job, Ceres has no deal', () => {
  for (const [id, price] of shelf) {
    const def = MODULES.find(m => m.id === id);
    assert.equal(def.slotType, 'utility');
    assert.equal(def.size, 'S');
    assert.equal(stationShopOffer(def, 'station_helios')?.price, price, id);
    assert.equal(stationShopOffer(def, 'station_ceres'), null, id);
  }
});

test('swapping the fitting changes the mounted part on each early hull', () => {
  for (const defId of ['ship_kestrel', 'ship_pelican', 'ship_wasp']) {
    const parts = shelf.map(([id]) => {
      const { modules } = visibleFittingsForEntity({ data: { defId, fittings: [id] } });
      assert.equal(modules[0]?.id, id, defId);
      assert.ok(modules[0].verb);
      return modules[0].file;
    });
    assert.equal(new Set(parts).size, shelf.length);
  }
});
