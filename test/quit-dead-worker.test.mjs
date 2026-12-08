import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simLaneQuitShortcut } from '../src/core/simLaneLaunchWait.js';

test('Quit answers at once when the worker is closed or never became ready', () => {
  const closed = simLaneQuitShortcut({ hasLane: true, isClosed: () => true, readyOk: true });
  assert.deepEqual(closed, { ok: true, reason: 'sim-lane-unavailable' });
  const silent = simLaneQuitShortcut({ hasLane: true, isClosed: () => false, readyOk: false });
  assert.equal(silent.ok, true);
});

test('healthy worker keeps the normal save-on-quit path', () => {
  assert.equal(simLaneQuitShortcut({ hasLane: true, isClosed: () => false, readyOk: true }), null);
  assert.equal(simLaneQuitShortcut({ hasLane: false, readyOk: false }), null);
});

test('main.js asks the shortcut before the save owner and records readiness', () => {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const h = src.indexOf('onPrepareQuit?.(async');
  assert.ok(h > 0);
  const body = src.slice(h, h + 900);
  assert.ok(body.indexOf('simLaneQuitShortcut') > -1 && body.indexOf('simLaneQuitShortcut') < body.indexOf("get?.('save')"));
  assert.match(src, /simLaneReadyOk = true/);
});
