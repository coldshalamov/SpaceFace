// Wave G1 — the Massline bracket says CAN, OUT OF RANGE, or DENIED.
// A denied latch adds one short line: what is wrong · what to do. The words never cover the player hull.

import test from 'node:test';
import assert from 'node:assert/strict';

import { placeBracketWords, subjectHullScreenRect, LIVE_HUD_PANEL_SELECTORS } from '../src/ui/masslineHud.js';
import { resolveMasslineBracketRead, bracketReadText, bracketPaintText, bracketShapeId } from '../src/ui/line/model.js';

test('G1 cycles range, a valid target, and a denied target as three distinct strings', () => {
  const ready = resolveMasslineBracketRead('ready', null);
  const range = resolveMasslineBracketRead('out-of-range', 'out-of-range');
  const denied = resolveMasslineBracketRead('invalid', 'blocked');
  assert.equal(ready.state, 'CAN');
  assert.equal(range.state, 'OUT OF RANGE');
  assert.equal(denied.state, 'DENIED');
  assert.equal(bracketReadText(ready), 'CAN');
  assert.equal(bracketReadText(range), 'OUT OF RANGE');
  assert.equal(bracketReadText(denied), 'DENIED · BLOCKED · CHANGE ANGLE');
  const strings = new Set([ready.state, range.state, denied.state]);
  assert.equal(strings.size, 3);
  assert.equal(denied.reason.split(' · ').length, 2, 'a denial names the condition and the next action');
  assert.equal(bracketPaintText(ready), '');
  assert.equal(bracketPaintText(range), '');
  assert.equal(bracketPaintText(denied), 'BLOCKED · CHANGE ANGLE');
  assert.equal(bracketShapeId(ready), 'can');
  assert.equal(bracketShapeId(range), 'range');
  assert.equal(bracketShapeId(denied), 'denied');
});

test('G1 bracket words do not overlap the player hull screen rect', () => {
  const hull = { x: 700, y: 400, w: 64, h: 64 };
  const onHull = placeBracketWords(
    { x: 732, y: 432 },
    hull,
    { w: 160, h: 18 },
    { w: 1440, h: 900 },
  );
  const overlaps = onHull.x < hull.x + hull.w
    && onHull.x + onHull.w > hull.x
    && onHull.y < hull.y + hull.h
    && onHull.y + onHull.h > hull.y;
  assert.equal(overlaps, false);
});

test('latch words sit beside the projected body footprint, never across it', () => {
  const body = { pos: { x: 100, z: 100 }, radius: 20 };
  const worldToScreen = ({ x, z }) => ({ x: x * 2 + 100, y: z * 2 + 50, onScreen: true });
  const bodyRect = subjectHullScreenRect(body, worldToScreen);
  assert.ok(bodyRect, 'the body projects to a measurable screen footprint');
  assert.equal(bodyRect.x + bodyRect.w / 2, 300);
  assert.equal(bodyRect.y + bodyRect.h / 2, 250);
  assert.ok(bodyRect.w >= 108, 'the footprint includes the projected radius and air gap');
  const placed = placeBracketWords(
    { x: 300, y: 250 },
    null,
    { w: 150, h: 30 },
    { w: 1440, h: 900 },
    [bodyRect],
  );
  assert.notEqual(placed.hidden, true);
  const overlaps = placed.x < bodyRect.x + bodyRect.w
    && placed.x + placed.w > bodyRect.x
    && placed.y < bodyRect.y + bodyRect.h
    && placed.y + placed.h > bodyRect.y;
  assert.equal(overlaps, false, 'the floating latch caption leaves the body visible');
});

test('world words clear the measured portrait objective, radar, controls and captions', () => {
  const mark = Object.freeze({ x: 300, y: 290 });
  const obstacles = [
    { left: 14, top: 14, width: 176, height: 124 },
    { left: 242, top: 196, width: 136, height: 148 },
    { left: 18, top: 244, width: 216, height: 57 },
    { left: 182, top: 490, width: 196, height: 156 },
    { left: 56, top: 154, width: 278, height: 30 },
    { left: 14, top: 367, width: 366, height: 60 },
    { left: 12, top: 433, width: 162, height: 162 },
  ];
  const hull = { x: 163, y: 300, w: 64, h: 64 };
  const placed = placeBracketWords(mark, hull, { w: 160, h: 48 }, { w: 390, h: 664 }, obstacles);
  assert.notEqual(placed.hidden, true);
  for (const box of [...obstacles, { left: hull.x, top: hull.y, width: hull.w, height: hull.h }]) {
    assert.equal(placed.x < box.left + box.width && placed.x + placed.w > box.left
      && placed.y < box.top + box.height && placed.y + placed.h > box.top, false);
  }
  assert.ok(placed.x >= 8 && placed.y >= 8 && placed.x + placed.w <= 382 && placed.y + placed.h <= 656);
  assert.deepEqual(mark, { x: 300, y: 290 }, 'only the words move; the world mark remains on its body');
});

test('a full-screen HUD panel suppresses words rather than painting over its controls', () => {
  const placed = placeBracketWords({ x: 195, y: 300 }, null,
    { w: 160, h: 30 }, { w: 390, h: 664 },
    [{ left: 0, top: 0, width: 390, height: 664 }]);
  assert.equal(placed.hidden, true);
});

test('the live HUD obstacle list reserves the flight vitals legend overflow', () => {
  assert.ok(LIVE_HUD_PANEL_SELECTORS.split(',').map((s) => s.trim()).includes('#hud .orr-cluster__legend'));
  const legend = { left: 430, top: 420, width: 128, height: 76 };
  const placed = placeBracketWords({ x: 494, y: 458 }, null,
    { w: 150, h: 26 }, { w: 1280, h: 720 }, [legend]);
  assert.equal(placed.x < legend.left + legend.width && placed.x + placed.w > legend.left
    && placed.y < legend.top + legend.height && placed.y + placed.h > legend.top, false);
});

test('the live HUD obstacle list reserves Swarm round cards for latch denial words', () => {
  const selectors = LIVE_HUD_PANEL_SELECTORS.split(',').map((s) => s.trim());
  assert.ok(selectors.includes('.sf-sj__col'));
  const roundCard = { left: 390, top: 116, width: 270, height: 82 };
  const placed = placeBracketWords({ x: 520, y: 188 }, null,
    { w: 142, h: 24 }, { w: 1280, h: 720 }, [roundCard]);
  assert.notEqual(placed.hidden, true);
  assert.equal(placed.x < roundCard.left + roundCard.width && placed.x + placed.w > roundCard.left
    && placed.y < roundCard.top + roundCard.height && placed.y + placed.h > roundCard.top, false);
});
