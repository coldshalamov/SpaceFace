import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { GUN_FAMILY_BY_WEAPON_ID, gunFamilyOf } from '../src/data/gunFamilies.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';

// fh2-converge-gun-recoil-by-family: a gun's barrel stroke and fin heat follow its §3.1 family,
// never substrings of its id. The deck emits the real 'combat:fire' shape (src/systems/weapons.js)
// through the real bus, and the assertions read the same record the stroke and heat passes use.

const RECOIL_BY_CLASS = Object.freeze({
  light: Object.freeze({ kickX: 0.12, heatCost: 0.08 }),
  medium: Object.freeze({ kickX: 0.24, heatCost: 0.15 }),
  heavy: Object.freeze({ kickX: 0.48, heatCost: 0.28 }),
  explosive: Object.freeze({ kickX: 0.40, heatCost: 0.22 }),
  beam: Object.freeze({ kickX: 0.06, heatCost: 0.18 }),
});

const CLASS_BY_FAMILY = Object.freeze({
  hose: 'light',
  pew: 'light',
  burn: 'beam',
  flame: 'beam',
  needle: 'medium',
  thump: 'heavy',
  boom: 'explosive',
  trick: 'light',
});

function fire(ownerId, weaponId) {
  return {
    ownerId, ownerGeneration: 1, tick: 1, weaponId, hardpointIdx: 0,
    origin: { x: 0, z: 0 }, dir: { x: 1, z: 0 },
  };
}

test('every mapped gun fires the barrel stroke and fin heat of its own family', () => {
  const tracker = createShipMicroMotionTracker();
  const bus = createBus();
  tracker.bindEvents(bus);
  try {
    let ownerId = 1;
    for (const id of Object.keys(GUN_FAMILY_BY_WEAPON_ID)) {
      const family = gunFamilyOf(id);
      const cls = CLASS_BY_FAMILY[family];
      const expected = RECOIL_BY_CLASS[cls];
      assert.ok(expected, `${id} has family "${family}" with no recoil class`);
      bus.emit('combat:fire', fire(ownerId, id));
      const rec = tracker.peekRecord(ownerId);
      assert.ok(rec, `${id} did not reach the hull record`);
      assert.equal(rec.barrelKicks[1], expected.kickX, `${id} (${family}) must stroke ${cls}`);
      assert.ok(
        Math.abs(rec.weaponHeat - expected.heatCost) < 1e-9,
        `${id} (${family}) must spend ${cls} heat, got ${rec.weaponHeat}`,
      );
      ownerId += 1;
    }
  } finally {
    tracker.unbindEvents();
  }
});

test('the Hose fires light and an id word cannot outrank the gun family', () => {
  const tracker = createShipMicroMotionTracker();
  const bus = createBus();
  tracker.bindEvents(bus);
  try {
    // Bank Stream M is the Hose: a stream strokes light and spends light heat.
    bus.emit('combat:fire', fire(1, 'wpn_bank_stream_m'));
    const hose = tracker.peekRecord(1);
    assert.equal(hose.barrelKicks[1], RECOIL_BY_CLASS.light.kickX, 'the Hose strokes light');
    assert.ok(Math.abs(hose.weaponHeat - RECOIL_BY_CLASS.light.heatCost) < 1e-9, 'the Hose spends light heat');
    bus.emit('combat:fire', { ...fire(1, 'wpn_concussion_cannon_m'), hardpointIdx: 0 });
    for (let i = 0; i < 14; i++) bus.emit('combat:fire', { ...fire(1, 'wpn_bank_stream_m'), hardpointIdx: 1 });
    assert.equal(hose.barrelKicks[1], RECOIL_BY_CLASS.heavy.kickX, 'the other muzzle still gets its own stroke');
    assert.equal(hose.barrelKicks[2], RECOIL_BY_CLASS.light.kickX, 'a burst never stacks muzzle displacement');
    assert.equal(hose.weaponHeat, 1, 'thermal load is capped');

    // Both ids spell "cannon", so the deleted substring ladder made both heavy. They are Pew
    // (light) and burn (beam) guns.
    bus.emit('combat:fire', fire(2, 'wpn_autocannon_m'));
    assert.equal(tracker.peekRecord(2).barrelKicks[1], RECOIL_BY_CLASS.light.kickX, 'Pew autocannon strokes light');
    bus.emit('combat:fire', fire(3, 'wpn_plasma_cannon_m'));
    assert.equal(tracker.peekRecord(3).barrelKicks[1], RECOIL_BY_CLASS.beam.kickX, 'burn plasma cannon strokes like a beam');

    // The heavy families still slam.
    bus.emit('combat:fire', fire(4, 'wpn_concussion_cannon_m'));
    assert.equal(tracker.peekRecord(4).barrelKicks[1], RECOIL_BY_CLASS.heavy.kickX, 'Thump strokes heavy');
    bus.emit('combat:fire', fire(5, 'wpn_missile_rack_m'));
    assert.equal(tracker.peekRecord(5).barrelKicks[1], RECOIL_BY_CLASS.explosive.kickX, 'Boom strokes explosive');
  } finally {
    tracker.unbindEvents();
  }
});

test('an unknown or unmapped weapon id falls back to the light stroke', () => {
  const tracker = createShipMicroMotionTracker();
  const bus = createBus();
  tracker.bindEvents(bus);
  try {
    bus.emit('combat:fire', fire(1, 'not_a_gun'));
    assert.equal(tracker.peekRecord(1).barrelKicks[1], RECOIL_BY_CLASS.light.kickX, 'unmapped id is light');
    bus.emit('combat:fire', fire(2, null));
    assert.equal(tracker.peekRecord(2).barrelKicks[1], RECOIL_BY_CLASS.light.kickX, 'null id is light');
    // Id spelling alone must not choose a class any more.
    bus.emit('combat:fire', fire(3, 'torpedo_bomb_rocket'));
    assert.equal(tracker.peekRecord(3).barrelKicks[1], RECOIL_BY_CLASS.light.kickX, 'id words do not pick a class');
  } finally {
    tracker.unbindEvents();
  }
});
