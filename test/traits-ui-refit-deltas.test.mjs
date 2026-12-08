// TRAITS-UI-1 — a gear preview is the ship sheet with and without the part, in the same model.
// These tests pin that the bars and the plain-word tags both come from `shipStats.js`:
//   * the BEFORE/AFTER sheets equal independent `shipStatSheet()` reads of the two fits;
//   * the delta rows equal `shipStatDelta()` between them;
//   * the tags are exactly the strongest one or two non-zero delta moves, with their sign.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHIPS } from '../src/data/ships.js';
import { buildSlotList, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { shipStatDelta, shipStatSheet } from '../src/ui/ship/shipStats.js';
import { fittingsWithSlot, traitPreview, traitTagsForDelta, traitTagsText } from '../src/ui/ship/traitTags.js';

const HULL = 'ship_kestrel';
const BASE = fittingsFromDefaultModules(HULL, ['wpn_autocannon_s', 'mod_engine_ion_m', 'mod_shield_liner_s']);
const SLOTS = buildSlotList(SHIPS.find((ship) => ship.id === HULL));
const WEAPON_SLOT = SLOTS.find((slot) => slot.type === 'weapon' && BASE[slot.index]).index;

const pick = (stat) => [stat.id, stat.value, stat.tenths];

test('fitting a part equals shipStatSheet on the fit with it', () => {
  const before = shipStatSheet({ shipId: HULL, fittings: BASE });
  const change = traitPreview({ shipId: HULL, fittings: BASE, slotIndex: WEAPON_SLOT, defId: 'wpn_pulse_laser_s' });
  assert.ok(change);
  const withPart = BASE.slice();
  withPart[WEAPON_SLOT] = 'wpn_pulse_laser_s';
  const after = shipStatSheet({ shipId: HULL, fittings: withPart });
  assert.deepEqual(change.before.stats.map(pick), before.stats.map(pick));
  assert.deepEqual(change.after.stats.map(pick), after.stats.map(pick));
  assert.deepEqual(change.afterFittings, withPart);
  assert.deepEqual(
    change.delta.map((row) => [row.id, row.beforeTenths, row.afterTenths, row.delta, row.tone]),
    shipStatDelta(before, after).map((row) => [row.id, row.beforeTenths, row.afterTenths, row.delta, row.tone]),
  );
});

test('stripping a part equals shipStatSheet on the fit without it', () => {
  const change = traitPreview({ shipId: HULL, fittings: BASE, slotIndex: WEAPON_SLOT, defId: null });
  assert.ok(change);
  const without = BASE.slice();
  without[WEAPON_SLOT] = null;
  const expected = shipStatSheet({ shipId: HULL, fittings: without });
  assert.deepEqual(change.afterFittings, without);
  assert.deepEqual(change.after.stats.map(pick), expected.stats.map(pick));
  const loss = change.delta.find((row) => row.id === 'firepower');
  assert.ok(loss && loss.delta < 0, 'removing the only gun lowers Firepower');
  assert.ok(change.tags.some((tag) => tag.id === 'firepower' && tag.text === '\u2212Firepower'));
});

test('the tags are the strongest one or two non-zero moves, signed and labelled', () => {
  const rows = [
    { id: 'firepower', label: 'Firepower', delta: 1, tone: 'gain' },
    { id: 'speed', label: 'Speed', delta: 6, tone: 'gain' },
    { id: 'handling', label: 'Handling', delta: -4, tone: 'loss' },
    { id: 'power', label: 'Endurance', delta: 10, tone: 'gain' },
    { id: 'muscle', label: 'Ram power', delta: 0, tone: 'same' },
  ];
  const tags = traitTagsForDelta(rows, { limit: 2 });
  assert.deepEqual(tags.map((tag) => tag.text), ['+Endurance', '+Speed']);
  assert.deepEqual(tags.map((tag) => tag.delta), [10, 6]);
  assert.deepEqual(tags.map((tag) => tag.tone), ['gain', 'gain']);
  assert.equal(traitTagsText(tags), '+Endurance \u00b7 +Speed');
  const one = traitTagsForDelta(rows, { limit: 1 });
  assert.deepEqual(one.map((tag) => tag.text), ['+Endurance']);
});

test('a part that moves no bar says so by returning no tags', () => {
  const wash = traitTagsForDelta([
    { id: 'firepower', label: 'Firepower', delta: 0, tone: 'same' },
    { id: 'speed', label: 'Speed', delta: 0, tone: 'same' },
  ]);
  assert.deepEqual(wash, []);
  assert.equal(traitTagsText(wash), '');
});

test('the fittings copy never mutates the live fit and fills a hole to the slot', () => {
  const live = ['a', null];
  const fitted = fittingsWithSlot(live, 3, 'd');
  assert.deepEqual(live, ['a', null], 'the live fit is untouched');
  assert.deepEqual(fitted, ['a', null, null, 'd']);
  assert.deepEqual(fittingsWithSlot(live, 0, null), [null, null]);
});

test('the refit preview works on the Swarm starter hulls that launch bare plus one gun', () => {
  for (const hullId of ['ship_hornet', 'ship_kestrel', 'ship_wasp']) {
    const ship = SHIPS.find((entry) => entry.id === hullId);
    const slots = buildSlotList(ship);
    const weapon = slots.find((slot) => slot.type === 'weapon');
    const change = traitPreview({ shipId: hullId, fittings: [], slotIndex: weapon.index, defId: 'wpn_autocannon_s' });
    assert.ok(change, `${hullId}: an empty fit still previews`);
    assert.ok(change.after.stats.every((stat) => stat.value >= 1 && stat.value <= 10));
    assert.ok(change.tags.some((tag) => tag.id === 'firepower' && tag.delta > 0), `${hullId}: a gun raises Firepower`);
  }
});
