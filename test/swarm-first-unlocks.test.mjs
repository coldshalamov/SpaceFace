import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SURVIVAL_UNLOCK_BY_ID, SURVIVAL_UNLOCK_CATALOG, ZERO_POWER } from '../src/data/survivalUnlocks.js';
import { evaluateUnlocks, availableOptions, validateUnlockCatalog, sumProfilePower } from '../src/systems/survivalUnlocks.js';

const clear = (n) => ({ wavesCleared: n, deepestWave: n, seed: 1, outcome: 'dead' });

test('first unlock rows exist, cosmetic, zero power, with their grants listed', () => {
  const maw = SURVIVAL_UNLOCK_BY_ID.unlock_mark_maw;
  const foreman = SURVIVAL_UNLOCK_BY_ID.unlock_mark_foreman;
  assert.deepEqual(maw.earn, { kind: 'waves_cleared', min: 5 });
  assert.deepEqual(foreman.earn, { kind: 'waves_cleared', min: 15 });
  assert.deepEqual(maw.grants.cosmetics, ['mark_maw_stencil']);
  assert.deepEqual(foreman.grants.cosmetics, ['mark_foreman']);
  assert.deepEqual(maw.power, ZERO_POWER);
  assert.deepEqual(foreman.power, ZERO_POWER);
  assert.equal(validateUnlockCatalog().ok, true);
});

test('round 5 earns the Maw stencil once; round 15 earns the foreman mark', () => {
  const a = evaluateUnlocks({}, clear(4));
  assert.deepEqual(a.newly, []);
  const b = evaluateUnlocks({ unlocks: a.unlocks }, clear(5));
  assert.deepEqual(b.newly, ['unlock_mark_maw']);
  const again = evaluateUnlocks({ unlocks: b.unlocks }, clear(9));
  assert.deepEqual(again.newly, []);
  const c = evaluateUnlocks({ unlocks: b.unlocks }, clear(10));
  assert.ok(c.newly.includes('unlock_boss_circuit'));
  assert.ok(!c.newly.includes('unlock_mark_foreman'));
  const d = evaluateUnlocks({ unlocks: c.unlocks }, clear(15));
  assert.ok(d.newly.includes('unlock_mark_foreman'));
  const e = evaluateUnlocks({ unlocks: d.unlocks }, clear(15));
  assert.deepEqual(e.newly, []);
  assert.deepEqual(availableOptions({ unlocks: d.unlocks }).cosmetics.filter((x) => x.startsWith('mark_')).sort(), ['mark_foreman', 'mark_maw_stencil']);
});

test('an older profile without the rows loads and adds no power', () => {
  assert.deepEqual(sumProfilePower({ unlocks: {} }), { ...ZERO_POWER });
  assert.deepEqual(evaluateUnlocks(undefined, clear(0)).newly, []);
  assert.ok(SURVIVAL_UNLOCK_CATALOG.length > 2);
});
