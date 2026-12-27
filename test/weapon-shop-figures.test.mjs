// The shop and draft describe the same trigger the player holds in flight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatWeaponShopFigures, weaponShopFigures } from '../src/data/gunFamilies.js';
import { WEAPONS } from '../src/data/weapons.js';

test('shop figures distinguish continuous fire, locks and automatic recharge without NPC heat limits', () => {
  for (const def of WEAPONS.filter((w) => w.slotType === 'weapon')) {
    const f = weaponShopFigures(def);
    assert.ok(f, def.id);
    for (const k of ['punch', 'reach', 'kick']) assert.ok(Number.isFinite(f[k]), `${def.id} ${k}`);
    assert.equal(f.sustainS, null, def.id);
    assert.ok(f.sustainReason, def.id);
    const card = formatWeaponShopFigures(def);
    if (card) assert.doesNotMatch(card.summary, /\boverheat|[\d.]s burst/i, def.id);
  }
  const pulse = weaponShopFigures(WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s'));
  assert.equal(pulse.family, 'pew');
  assert.equal(pulse.rate, 7.5);
  const line = id => formatWeaponShopFigures(WEAPONS.find(w => w.id === id)).sustainText;
  assert.equal(line('wpn_pulse_laser_s'), 'Hold to fire');
  assert.equal(line('wpn_beam_laser_m'), 'Hold for beam');
  assert.equal(line('wpn_missile_rack_m'), 'Lock to launch');
  assert.equal(line('wpn_singularity_mortar_m'), 'Recharges automatically');
});
