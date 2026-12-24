import test from 'node:test';
import assert from 'node:assert/strict';
import { tellMarkLit, mineLampLit } from '../src/render/vfx/doctrineTellVfx.js';

test('the Dart cap blinks once dark, then burns solid', () => {
  assert.equal(tellMarkLit('detonator_fuse', 0.1, false), true);
  assert.equal(tellMarkLit('detonator_fuse', 0.5, false), false);
  assert.equal(tellMarkLit('detonator_fuse', 0.8, false), true);
  // Held (reduced flash / reduced motion) never goes dark.
  assert.equal(tellMarkLit('detonator_fuse', 0.5, true), true);
  assert.equal(tellMarkLit('detonator_fuse', 2 / 3, true), true);
});

test('the Reaver mast strobes three times', () => {
  for (const load of [0.05, 0.4, 0.7]) assert.equal(tellMarkLit('pack_call', load, false), true, `lit at ${load}`);
  for (const load of [0.2, 0.55, 0.9]) assert.equal(tellMarkLit('pack_call', load, false), false, `dark at ${load}`);
  assert.equal(tellMarkLit('pack_call', 0.2, true), true);
});

test('the Jackal mine lamps arm in thirds and blink', () => {
  assert.equal(mineLampLit(2, 0.5, false), false);
  assert.equal(mineLampLit(0, 0.1, false), true);
  assert.equal(mineLampLit(1, 0.4, true), true);
  assert.equal(mineLampLit(1, 0.4, false), false); // blink phase dark at 0.96
  assert.equal(mineLampLit(2, 0.9, true), true);
  assert.equal(mineLampLit(2, 0.5, true), false);
});

test('every other kind holds lit, held or not', () => {
  for (const kind of ['engine_flare', 'wake_mines', 'something_else', undefined]) {
    assert.equal(tellMarkLit(kind, 0, false), true);
    assert.equal(tellMarkLit(kind, 0.5, false), true);
    assert.equal(tellMarkLit(kind, 1, true), true);
  }
});
