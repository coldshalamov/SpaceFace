// One-world-clock inventory overlays (scripts/one-world-clock/*.mjs): mergeClockOverlays semantics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ALLOW, BASE_ALLOW, BASE_DEBT, DEBT, loadClockOverlays, mergeClockOverlays,
} from '../scripts/one-world-clock-inventory.mjs';

const base = () => ({
  ALLOW: { 'a.js': { wall: 'telemetry only' }, 'b.js': { sim: { max: 3, reason: 'gates, not motion' } } },
  DEBT: { 'c.js': { sim: 4 } },
});

test('no overlays leaves the maps equal to the base', () => {
  const b = base();
  assert.deepEqual(mergeClockOverlays(b, []), b);
  assert.deepEqual(mergeClockOverlays(b), b);
  assert.deepEqual(mergeClockOverlays(b, [{ name: 'empty.mjs' }]), b);
});

test('a value replaces the base entry and adds new files', () => {
  const merged = mergeClockOverlays(base(), [
    { name: 'passes.mjs', ALLOW: { 'b.js': { sim: { max: 1, reason: 'one gate left' } }, 'd.js': { wall: 'bake timing' } } },
    { name: 'transport.mjs', DEBT: { 'c.js': { sim: 2 } } },
  ]);
  assert.deepEqual(merged.ALLOW['b.js'], { sim: { max: 1, reason: 'one gate left' } });
  assert.deepEqual(merged.ALLOW['d.js'], { wall: 'bake timing' });
  assert.deepEqual(merged.ALLOW['a.js'], { wall: 'telemetry only' });
  assert.deepEqual(merged.DEBT, { 'c.js': { sim: 2 } });
});

test('null deletes the base entry', () => {
  const merged = mergeClockOverlays(base(), [{ name: 'effects.mjs', ALLOW: { 'a.js': null }, DEBT: { 'c.js': null } }]);
  assert.equal('a.js' in merged.ALLOW, false);
  assert.deepEqual(merged.DEBT, {});
});

test('the base is not mutated', () => {
  const b = base();
  mergeClockOverlays(b, [{ name: 'x.mjs', ALLOW: { 'a.js': null, 'z.js': { wall: 'telemetry only' } } }]);
  assert.deepEqual(b, base());
});

test('two overlays naming the same file throw', () => {
  assert.throws(() => mergeClockOverlays(base(), [
    { name: 'passes.mjs', ALLOW: { 'a.js': null } },
    { name: 'presentation.mjs', ALLOW: { 'a.js': { wall: 'telemetry only' } } },
  ]), /passes\.mjs and presentation\.mjs both name a\.js/);
  assert.throws(() => mergeClockOverlays(base(), [
    { name: 'passes.mjs', ALLOW: { 'q.js': { wall: 'telemetry only' } } },
    { name: 'transport.mjs', DEBT: { 'q.js': { sim: 1 } } },
  ]), /both name q\.js/, 'across ALLOW and DEBT too');
  assert.doesNotThrow(() => mergeClockOverlays(base(), [
    { name: 'passes.mjs', ALLOW: { 'q.js': { wall: 'telemetry only' } }, DEBT: { 'q.js': null } },
  ]), 'one overlay may name a file in both maps');
});

test('a malformed overlay map throws', () => {
  assert.throws(() => mergeClockOverlays(base(), [{ name: 'bad.mjs', ALLOW: ['a.js'] }]), /ALLOW must be an object/);
});

test('the live inventory is base plus the overlays on disk (none yet)', () => {
  assert.deepEqual({ ALLOW, DEBT }, { ALLOW: BASE_ALLOW, DEBT: BASE_DEBT });
});

test('overlays load from a folder in name order; DEBT-only files and missing folders work', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sf-clock-overlays-'));
  try {
    writeFileSync(join(dir, 'transport.mjs'), "export const DEBT = { 'c.js': { sim: 1 } };");
    writeFileSync(join(dir, 'passes.mjs'), "export const ALLOW = { 'a.js': null, 'd.js': { wall: 'bake timing' } };");
    writeFileSync(join(dir, 'notes.txt'), 'not an overlay');
    const overlays = await loadClockOverlays(dir);
    assert.deepEqual(overlays.map((o) => o.name), ['passes.mjs', 'transport.mjs']);
    assert.equal(overlays[1].ALLOW, undefined);
    const merged = mergeClockOverlays(base(), overlays);
    assert.deepEqual(merged.ALLOW, { 'b.js': { sim: { max: 3, reason: 'gates, not motion' } }, 'd.js': { wall: 'bake timing' } });
    assert.deepEqual(merged.DEBT, { 'c.js': { sim: 1 } });
    assert.deepEqual(await loadClockOverlays(join(dir, 'missing')), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
