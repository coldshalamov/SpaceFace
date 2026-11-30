// FIRST-UX-1 (doc 25 F5 / build_map Chunk I item 1): one world-unit → metre scale for every
// displayed distance and speed, so speed × time = distance on screen.
//
// The live route was measured first (the fresh-eyes Adventure capture): 529 m → 4.9 km while the
// speed read 177 → 125 m/s, and the closure matched the displayed number every second. The old
// "tenfold" note on the build map no longer reproduced; the remaining risk is structural — a
// surface that re-derives a distance or a speed in its own unit drifts silently. This test pins
// the one helper and every surface that shares it.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  WU_PER_METRE,
  formatDistance,
  formatEta,
  formatSpeed,
  formatTravelReadout,
  metresToWorldUnits,
  worldUnitsToMetres,
} from '../src/ui/units.js';
import { formatDistanceWU } from '../src/ui/map/mapNavContext.js';
import { formatMinimapDistance, formatRadarDistance } from '../src/ui/map/tacticalMapGrammar.js';

/** Read a formatted distance back as metres. Fails loudly on a bare number or an internal unit. */
function parseDistance(text) {
  const match = String(text).match(/^(\d+(?:\.\d+)?)\s*(m|km)$/);
  assert.ok(match, `not a player distance: ${JSON.stringify(text)}`);
  return Number(match[1]) * (match[2] === 'km' ? 1000 : 1);
}

function parseSpeed(text) {
  const match = String(text).match(/^(\d+)\s*m\/s$/);
  assert.ok(match, `not a player speed: ${JSON.stringify(text)}`);
  return Number(match[1]);
}

test('FIRST-UX-1 the unit scale is stated once and converts both directions', () => {
  assert.equal(WU_PER_METRE, 1, 'world units print as metres, one for one (ARCHITECTURE §units)');
  assert.equal(worldUnitsToMetres(457), 457);
  assert.equal(metresToWorldUnits(457), 457);
  assert.ok(Number.isNaN(worldUnitsToMetres('not a number')));
});

test('FIRST-UX-1 every distance surface quotes the same reading for the same world gap', () => {
  const gaps = [0, 1, 9.6, 135, 375, 457.4, 999.6, 1000, 1234, 3750, 4620, 9999, 12400, 250000];
  for (const wu of gaps) {
    const canonical = formatDistance(wu);
    assert.equal(formatMinimapDistance(wu), canonical, `minimap ${wu}`);
    assert.equal(formatRadarDistance(wu), canonical, `radar ${wu}`);
    assert.equal(formatDistanceWU(wu), canonical, `chart ${wu}`);
    assert.doesNotMatch(canonical, /\b(?:wu|WU|u)\b/i, 'no internal unit reaches a player');
    parseDistance(canonical);
  }
  assert.equal(formatDistance(457.4), '457 m');
  assert.equal(formatDistance(3750), '3.8 km');
  assert.equal(formatDistance(12400), '12 km');
  assert.equal(formatDistance(-375), '375 m', 'a bearing sign never makes a negative gap');
  assert.equal(formatDistance(NaN), '—');
});

test('FIRST-UX-1 a printed speed times a printed time round-trips to the printed distance', () => {
  // The owner's example: a target reads 375 m. At 170 m/s the honest ETA is ~2 s, not 20 s —
  // the two numbers must agree with each other at every speed the game can show.
  for (const speed of [1, 17, 49, 128, 170, 195, 438.75, 1120]) {
    for (const seconds of [0.5, 1, 2, 6, 20, 60, 300]) {
      const distanceWu = speed * seconds;
      const printedSpeed = parseSpeed(formatSpeed(speed));
      const printedDistance = parseDistance(formatDistance(distanceWu));
      // The formatter rounds to whole metres below a kilometre and to 0.1 km above it.
      const tolerance = distanceWu < 1000 ? 1.6 : distanceWu < 10000 ? 80 : 800;
      assert.ok(Math.abs(printedDistance - distanceWu) <= tolerance,
        `${speed} m/s × ${seconds} s = ${distanceWu} wu printed as ${formatDistance(distanceWu)}`);
      if (seconds >= 1 && distanceWu >= 1000) {
        assert.ok(Math.abs(printedSpeed * seconds - printedDistance) / printedDistance < 0.05,
          `${formatSpeed(speed)} × ${seconds}s must equal ${formatDistance(distanceWu)}`);
      }
    }
  }
});

test('FIRST-UX-1 the travel readout derives distance and ETA from one pair of numbers', () => {
  const close = formatTravelReadout({ distance: 375, closingSpeed: 170 });
  assert.equal(close.distanceText, '375 m');
  assert.equal(close.etaS, 375 / 170);
  assert.equal(close.etaText, 'ETA 2s');
  assert.equal(parseSpeed(formatSpeed(close.closingSpeed)) * close.etaS, 375,
    'printed closing speed × ETA is the printed gap');

  const far = formatTravelReadout({ distance: 4000, closingSpeed: 128 });
  assert.equal(far.distanceText, '4.0 km');
  assert.equal(far.etaText, 'ETA 31s');

  const drifting = formatTravelReadout({ distance: 900, closingSpeed: 2 });
  assert.equal(drifting.etaS, null, 'a drift is not an arrival time');
  assert.equal(drifting.etaText, 'ETA —');

  assert.equal(formatEta(0), '—');
  assert.equal(formatEta(-4), '—');
  assert.equal(formatEta(6.4), '6s');
  assert.equal(formatEta(180), '3m');
});
