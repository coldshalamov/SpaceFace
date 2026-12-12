import test from 'node:test';
import assert from 'node:assert/strict';
import { adventureRigShelf, buildSlotList, fits } from '../src/data/rigShelves.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { swarmOpeningGuns, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';

const hullId = 'ship_hornet';
const slots = buildSlotList(SHIPS.find(s => s.id === hullId));
const catalog = new Map(WEAPONS.map(d => [d.id, d]));

test('Rig offers the free armory grant on its actual slot, without the paid tier-one flamethrower', () => {
  const guns = swarmOpeningGuns(hullId);
  assert.deepEqual(guns.map(g => g.defId), ['wpn_autocannon_s', 'wpn_pulse_laser_s', 'wpn_concussion_cannon_s']);
  for (const gun of guns) {
    assert.ok(fits(slots[gun.slotIndex], catalog.get(gun.defId)));
    assert.ok(!('price' in gun));
    const fitted = swarmPlaySetup({ hullId, gunDefId: gun.defId }).retryOpeningEquipment.gun;
    assert.equal(fitted.defId, gun.defId);
    assert.equal(fitted.slotIndex, gun.slotIndex);
  }
});

test('Adventure lists buyable parts, explains wrong mounts and preserves the exact salvaged instance', () => {
  const slot = SHIPS.flatMap(buildSlotList).find(s => s.facing === 'turret' && s.size === 'L');
  const retired = { defId: 'wpn_gravity_marker_s', instanceId: 'from-the-wreck' };
  const { available, held, refused } = adventureRigShelf(slot, catalog,
    [retired, { defId: 'wpn_autocannon_s' }], d => d.id !== 'wpn_concussion_cannon_s');
  assert.ok(available.includes(catalog.get('wpn_flamethrower_s')));
  assert.ok(!available.some(d => d.id === retired.defId || d.id === 'wpn_concussion_cannon_s'));
  assert.ok(refused.includes(catalog.get('wpn_missile_rack_m')));
  assert.equal(held.length, 1);
  assert.equal(held[0].item, retired);
  assert.ok(held[0].accepted);
});
