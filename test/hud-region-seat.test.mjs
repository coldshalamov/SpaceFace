// The Blackbox instrument prints one label, and markers off the glass yield below its box.
import assert from 'node:assert/strict';
import test from 'node:test';

import { expeditionObjectiveLine, placeExpeditionHudMarker } from '../src/features/derelictExpedition/hud.js';

test('the expedition instrument prints one label, not the eyebrow twice', () => {
  assert.equal(expeditionObjectiveLine('BLACKBOX RUNS'), '');
  assert.equal(expeditionObjectiveLine('Blackbox Runs'), '');
  assert.equal(expeditionObjectiveLine('  blackbox  runs '), '');
  assert.equal(expeditionObjectiveLine('RECOVER THE FLIGHT RECORDER'), 'RECOVER THE FLIGHT RECORDER');
  assert.equal(expeditionObjectiveLine('RECORDER LOST / CORE OPTIONAL'), 'RECORDER LOST / CORE OPTIONAL');
  assert.equal(expeditionObjectiveLine(''), '');
  assert.equal(expeditionObjectiveLine(undefined), '');
});

test('offscreen markers yield below the measured instrument, not a hard-coded patch', () => {
  const rect = { left: 0, top: 0, width: 1920, height: 1080 };
  const projection = { x: 160, y: 60, onScreen: false };
  const authored = placeExpeditionHudMarker(projection, rect, 0);
  assert.equal(authored.y, 210);
  // The left column grew: the instrument now ends at 360, so the marker yields below it.
  const measured = placeExpeditionHudMarker(projection, rect, 0, { right: 360, bottom: 360 });
  assert.equal(measured.y, 360);
  assert.equal(measured.onScreen, false);
  // The patch's right edge still stops short of the host's own edge.
  const wide = placeExpeditionHudMarker({ x: 940, y: 60, onScreen: false }, rect, 0, { right: 5000, bottom: 300 });
  assert.ok(wide.x > 0 && wide.x <= rect.width - 24);
});
