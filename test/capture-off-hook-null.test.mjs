// Capture is opt-in: with the shipped default the live clip director never installs, so the
// renderer's flightFootagePresentHook stays null in flight — no captureStream, no recorder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGameState } from '../src/core/gameState.js';
import { migrateCaptureDefaultProfile } from '../src/core/graphicsProfileBootstrap.js';

test('capture default is off in a fresh game state', () => {
  const state = createGameState(0);
  assert.equal(state.settings.capture.recordFlightClips, false);
});

test('the migration writes false where the section is missing and keeps a true choice', () => {
  assert.equal(migrateCaptureDefaultProfile({}).capture.recordFlightClips, false);
  assert.equal(migrateCaptureDefaultProfile({ capture: {} }).capture.recordFlightClips, false);
  assert.equal(migrateCaptureDefaultProfile({ capture: { recordFlightClips: true } }).capture.recordFlightClips, true);
});

test('main.js installs the clip director only behind the capture setting', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const installAt = main.indexOf('install(bus, {');
  assert.match(main, /install = installLiveClipDirector/);
  assert.ok(installAt > 0, 'install call exists');
  const before = main.slice(Math.max(0, installAt - 2000), installAt);
  assert.ok(before.includes('installClipCapture'),
    'the install runs through the capture-gated controller, never unconditionally');
  assert.ok(main.includes("payload?.section === 'capture' && payload?.key === 'recordFlightClips'"),
    'the settings toggle drives install/uninstall');
  assert.ok(main.includes('uninstall = uninstallLiveClipDirector') && main.includes('uninstall()'),
    'turning capture off tears the recorder down');
});
