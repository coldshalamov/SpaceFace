// DSK-B8 — the flight HUD's region seats. Three panels shared a band on the owner's save:
// the BLACKBOX RUNS instrument printed over the mission card, the WANTED lamp over the Field
// Build chip, and a kill row under the custody deck. The math that seats them is pure; these
// cases pin the geometry, and the ui-bench shot `flight-hud-overlaps` photographs the whole frame.
import assert from 'node:assert/strict';
import test from 'node:test';

import { boxOf, laneDrop, overlaps, rightOf } from '../src/ui/hudSeat.js';
import { expeditionObjectiveLine, placeExpeditionHudMarker } from '../src/features/derelictExpedition/hud.js';

const box = (left, top, width, height) => ({ left, top, width, height });

test('boxOf keeps real rectangles and drops empty ones', () => {
  assert.deepEqual(boxOf({ left: 10, top: 20, width: 100, height: 40 }),
    { left: 10, top: 20, right: 110, bottom: 60, width: 100, height: 40 });
  assert.equal(boxOf({ left: 0, top: 0, width: 0, height: 40 }), null);
  assert.equal(boxOf(null), null);
  assert.equal(boxOf({ left: NaN, top: 0, width: 10, height: 10 }), null);
});

test('overlaps reads shared glass, including the pad between two panels', () => {
  const lane = boxOf(box(850, 22, 220, 28));
  const chips = boxOf(box(960, 24, 420, 30));
  assert.equal(overlaps(lane, chips), true);
  assert.equal(overlaps(boxOf(box(700, 22, 220, 28)), boxOf(box(960, 62, 420, 30))), false);
  // 8px apart is still "touching" once the clear-glass pad is asked for.
  assert.equal(overlaps(boxOf(box(0, 0, 100, 20)), boxOf(box(0, 26, 100, 20)), 8), true);
});

test('laneDrop seats the alert lane under the utility row and is stable once applied', () => {
  const blocker = boxOf(box(960, 24, 420, 30)); // the chip row, 24..54
  const lane = boxOf(box(850, 22, 220, 28)); // the WANTED lamp's natural box, 22..50
  const drop = laneDrop(lane, blocker, 0);
  assert.equal(drop, 40); // 54 + 8 - 22: eight clear px under the chips
  // The lane now measures 40px lower; its natural top (measured minus the applied drop) still
  // crosses the chips, so the seat does not oscillate.
  const seated = boxOf(box(850, 62, 220, 28));
  assert.equal(laneDrop(seated, blocker, drop), 40);
  // Clear of the row already: no drop and any transform is cleared.
  assert.equal(laneDrop(boxOf(box(850, 90, 220, 28)), blocker, 0), 0);
  assert.equal(laneDrop(null, blocker, 40), 0);
});

test('rightOf moves the kill feed left of an open deck and clears when the deck is gone', () => {
  const deck = boxOf(box(1495, 26, 405, 430));
  const viewport = 1920;
  // The feed's reserved top band reaches the deck: seat its right edge 10px left of the deck.
  assert.equal(rightOf(boxOf(box(1602, 76, 300, 104)), deck, viewport), 1920 - 1495 + 10);
  // A deck that ends above the feed's band leaves the feed at its authored right edge.
  assert.equal(rightOf(boxOf(box(1602, 76, 300, 104)), boxOf(box(1495, 26, 405, 20)), viewport), null);
  // No deck, no offset.
  assert.equal(rightOf(boxOf(box(1602, 76, 300, 104)), null, viewport), null);
});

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
