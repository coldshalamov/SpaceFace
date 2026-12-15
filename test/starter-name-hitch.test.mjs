// The starter hull's player-facing name is always "Hitch" (ship_kestrel is only a legacy id).
// Pin the default flight cluster legend and the instructor tutorial bark to the real module exports.
import test from 'node:test';
import assert from 'node:assert/strict';

import { INSTRUCTOR_LINES } from '../src/audio/barkVoice.js';
import { createFlightCluster } from '../src/ui/orrery/flightCluster.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

test('the default flight cluster class line and instructor tutorial bark say Hitch, never Kestrel', () => {
  const dom = installDom();
  let cluster = null;
  try {
    cluster = createFlightCluster({});
    const legend = cluster.setRingLegend();
    assert.match(legend, /\bHITCH\b/, `default flight cluster legend names the Hitch: ${legend}`);
    assert.doesNotMatch(legend, /KESTREL/, `default flight cluster legend must not call the starter Kestrel: ${legend}`);
  } finally {
    cluster?.dispose();
    dom.restore();
  }

  const armed = INSTRUCTOR_LINES.find((line) => /\bis armed\b/.test(line));
  assert.ok(armed, 'the instructor has an armed tutorial line');
  assert.match(armed, /\bHitch\b/, `tutorial line names the Hitch: ${armed}`);
  assert.ok(!INSTRUCTOR_LINES.some((line) => /Kestrel/i.test(line)), 'no instructor line calls the starter Kestrel');
});
