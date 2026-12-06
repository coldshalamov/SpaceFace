// The one HUD slot table. Rule: the flight HUD reads declared slot rects and measures nothing; geometry is a
// pure function of viewport, scale, safe area, margin, mode and input class.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  computeHudSlots, hudViewportClass, rectsIntersect, COLLAPSE_ORDER, NEVER_COLLAPSED, RETICLE_CLEAR_RADIUS_PX,
  reticleClearRadius, HUD_MODES,
} from '../src/ui/hudLayout.js';
import { resolveObjectiveHudLayout } from '../src/ui/hud.js';

const VIEWPORTS = [
  [1600, 900], [1280, 720], [844, 390], [1280, 460], [1024, 600], [667, 375], [932, 430],
];
const SCALES = [0.75, 1, 1.5];
const PHONE_INSETS = { top: 0, right: 44, bottom: 0, left: 34 };

function allRows() {
  const rows = [];
  for (const [width, height] of VIEWPORTS) {
    for (const hudScale of SCALES) {
      for (const touch of [false, true]) {
        for (const mode of HUD_MODES) rows.push({ width, height, hudScale, touch, mode });
      }
    }
  }
  return rows;
}
const label = (r) => `${r.width}x${r.height} scale ${r.hudScale} ${r.touch ? 'touch' : 'pointer'} ${r.mode}`;

test('class names sit at exactly wide 1600, standard 1200, compact 900, phone-landscape for touch or 460 tall', () => {
  assert.equal(hudViewportClass(1600, 900), 'wide');
  assert.equal(hudViewportClass(1599, 900), 'standard');
  assert.equal(hudViewportClass(1200, 900), 'standard');
  assert.equal(hudViewportClass(1199, 900), 'compact');
  assert.equal(hudViewportClass(900, 900), 'compact');
  assert.equal(hudViewportClass(1280, 460), 'phone-landscape');
  assert.equal(hudViewportClass(1280, 461), 'standard');
  assert.equal(hudViewportClass(844, 390, true), 'phone-landscape');
  assert.equal(hudViewportClass(1600, 900, true), 'phone-landscape');
});

test('every shown slot sits inside the safe frame and no two shown slots overlap, across the whole matrix', () => {
  for (const row of allRows()) {
    const slots = computeHudSlots(row);
    assert.deepEqual([...slots.unresolved], [], `${label(row)}: the collapse order must clear every conflict`);
    const names = Object.keys(slots.slots).filter((name) => name !== 'reticle');
    for (const name of names) {
      const r = slots.slots[name];
      assert.ok(r.width > 0 && r.height > 0, `${label(row)}: ${name} has a real size`);
      assert.ok(r.x >= slots.frame.left - 0.01 && r.y >= slots.frame.top - 0.01
        && r.x + r.width <= slots.frame.right + 0.01 && r.y + r.height <= slots.frame.bottom + 0.01,
        `${label(row)}: ${name} ${JSON.stringify(r)} is inside the frame ${JSON.stringify(slots.frame)}`);
      if (slots.reticle) assert.ok(!rectsIntersect(r, slots.reticleClear), `${label(row)}: ${name} keeps off the reticle clear zone`);
    }
    for (let i = 0; i < names.length; i += 1) {
      for (let j = i + 1; j < names.length; j += 1) {
        assert.ok(!rectsIntersect(slots.slots[names[i]], slots.slots[names[j]]),
          `${label(row)}: ${names[i]} and ${names[j]} are disjoint`);
      }
    }
  }
});

test('the reticle is a point, not a plate: exempt from the disjoint rule, with a 120 px clear zone that no slot enters', () => {
  assert.equal(RETICLE_CLEAR_RADIUS_PX, 120);
  assert.equal(reticleClearRadius(900), 120);
  assert.equal(reticleClearRadius(720), 101);
  assert.equal(reticleClearRadius(900), 120);
  assert.equal(reticleClearRadius(390, true), 39);
  const s = computeHudSlots({ width: 1600, height: 900 });
  assert.deepEqual({ ...s.slots.reticle }, { x: 800, y: 450, width: 0, height: 0 });
  assert.equal(s.reticleClear.width, 240);
  const docked = computeHudSlots({ width: 1600, height: 900, mode: 'docked-overlay' });
  assert.equal(docked.slots.reticle, undefined, 'docked overlay has no reticle');
});

test('collapse order is lowest priority first: tell band, left context, caption lane, receipt lane, objective detail, then the target card', () => {
  assert.deepEqual(COLLAPSE_ORDER.map((s) => `${s.slot}:${s.how}`), [
    'tellBand:hide', 'leftContext:hide', 'captionLane:hide', 'receiptLane:hide',
    'objective:compact', 'targetCard:compact', 'swarmColumn:compact', 'targetCard:hide',
  ]);
  const order = COLLAPSE_ORDER.filter((s) => s.how === 'hide').map((s) => s.slot);
  for (const row of allRows()) {
    const s = computeHudSlots(row);
    const positions = s.collapsed.map((name) => order.indexOf(name));
    assert.ok(positions.every((p) => p >= 0), `${label(row)}: only collapsible slots collapse (${s.collapsed})`);
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b), `${label(row)}: collapsed names come out in priority order`);
    for (const never of NEVER_COLLAPSED) {
      assert.ok(!s.collapsed.includes(never), `${label(row)}: ${never} never collapses`);
    }
    for (const name of ['shipCluster', 'speed', 'scope', 'alertLane']) {
      if (row.mode !== 'docked-overlay') assert.ok(s.slots[name], `${label(row)}: ${name} is always shown in flight`);
    }
  }
});

test('desktop parity: objective, vitals, right dock and action match the old resolveObjectiveHudLayout within 2 px', () => {
  for (const [width, height] of [[1600, 900], [1280, 720], [1280, 460], [1024, 600]]) {
    const old = resolveObjectiveHudLayout(width, height);
    const mine = computeHudSlots({ width, height }).legacy;
    for (const key of ['objective', 'vitals', 'action', 'rightDock', 'commandDeck', 'receipt']) {
      for (const field of ['x', 'y', 'width', 'height']) {
        assert.ok(Math.abs(old[key][field] - mine[key][field]) <= 2,
          `${width}x${height} ${key}.${field}: old ${old[key][field]} vs ${mine[key][field]}`);
      }
    }
  }
  // Literal numbers at the two desktop sizes, kept after the old function is retired.
  const a = computeHudSlots({ width: 1600, height: 900 }).legacy;
  assert.deepEqual({ ...a.vitals }, { x: 12, y: 718, width: 272, height: 170 });
  assert.deepEqual({ ...a.objective }, { x: 12, y: 626, width: 245, height: 84 });
  assert.deepEqual({ ...a.rightDock }, { x: 1390, y: 478, width: 198, height: 410 });
  assert.deepEqual({ ...a.action }, { x: 540, y: 812, width: 520, height: 76 });
  const b = computeHudSlots({ width: 1280, height: 720 }).legacy;
  assert.deepEqual({ ...b.vitals }, { x: 12, y: 538, width: 272, height: 170 });
  assert.deepEqual({ ...b.action }, { x: 380, y: 632, width: 520, height: 76 });
});

test('a desktop window that fits shows everything: nothing collapses at 1600x900 or 1280x720', () => {
  for (const [width, height] of [[1600, 900], [1280, 720]]) {
    const s = computeHudSlots({ width, height });
    assert.deepEqual([...s.collapsed], [], `${width}x${height} collapsed`);
    assert.deepEqual([...s.compacted], [], `${width}x${height} compacted`);
  }
});

test('the phone at 844x390 seats vitals, target card, verb deck, speed and scope disjoint, and keeps the target card', () => {
  for (const [width, height] of [[844, 390], [667, 375], [932, 430]]) {
    for (const mode of HUD_MODES) {
      const s = computeHudSlots({ width, height, touch: true, mode, insets: width >= 800 ? PHONE_INSETS : undefined });
      assert.deepEqual([...s.unresolved], [], `${width}x${height} ${mode}`);
      if (mode === 'docked-overlay') continue;
      for (const name of ['shipCluster', 'verbDeck', 'speed', 'scope', 'powerArc', 'pause', 'alertLane', 'voiceSeat']) {
        assert.ok(s.slots[name], `${width}x${height} ${mode}: ${name} shown`);
      }
    }
  }
});

test('safe-area insets move the touch deck and the scope inward; lefty mirrors the phone seats', () => {
  const plain = computeHudSlots({ width: 844, height: 390, touch: true });
  const notch = computeHudSlots({ width: 844, height: 390, touch: true, insets: PHONE_INSETS });
  assert.ok(notch.slots.verbDeck.x + notch.slots.verbDeck.width < plain.slots.verbDeck.x + plain.slots.verbDeck.width, 'deck moves in from the right');
  assert.ok(notch.slots.shipCluster.x > plain.slots.shipCluster.x, 'vitals move in from the left');
  const lefty = computeHudSlots({ width: 844, height: 390, touch: true, lefty: true });
  assert.ok(lefty.slots.verbDeck.x < 422 && plain.slots.verbDeck.x > 422, 'the verb deck changes sides');
  assert.deepEqual([...lefty.unresolved], []);
});

test('HUD margin 0, 5 and 10 percent shrinks the safe frame monotonically and stays disjoint', () => {
  let last = Infinity;
  for (const margin of [0, 5, 10]) {
    const s = computeHudSlots({ width: 1280, height: 720, margin });
    const area = (s.frame.right - s.frame.left) * (s.frame.bottom - s.frame.top);
    assert.ok(area < last, `margin ${margin} shrinks the frame`);
    last = area;
    assert.deepEqual([...s.unresolved], [], `margin ${margin}`);
  }
  const over = computeHudSlots({ width: 1280, height: 720, margin: 40 });
  assert.equal(over.frame.left, computeHudSlots({ width: 1280, height: 720, margin: 10 }).frame.left, 'margin clamps at 10 percent');
});

test('mode changes the shown set: swarm adds the round column, docked overlay drops the flight-only plates', () => {
  const flight = computeHudSlots({ width: 1280, height: 720 });
  const swarm = computeHudSlots({ width: 1280, height: 720, mode: 'swarm' });
  const docked = computeHudSlots({ width: 1280, height: 720, mode: 'docked-overlay' });
  assert.equal(flight.slots.swarmColumn, undefined);
  assert.ok(swarm.slots.swarmColumn);
  for (const name of ['shipCluster', 'speed', 'scope', 'targetCard', 'verbDeck', 'tellBand', 'voiceSeat']) {
    assert.equal(docked.slots[name], undefined, `${name} is hidden under a docked overlay`);
  }
  for (const name of ['alertLane', 'receiptLane', 'captionLane', 'objective', 'leftContext']) {
    assert.ok(docked.slots[name], `${name} stays under a docked overlay`);
  }
});

test('short windows stop overlapping: 1280x460 and 1024x600 resolve with the low-priority plates collapsed, never overlapped', () => {
  for (const [width, height] of [[1280, 460], [1024, 600]]) {
    for (const mode of HUD_MODES) {
      const s = computeHudSlots({ width, height, mode });
      assert.deepEqual([...s.unresolved], [], `${width}x${height} ${mode}`);
    }
  }
  const short = computeHudSlots({ width: 1280, height: 460 });
  assert.equal(short.viewportClass, 'phone-landscape');
  assert.ok(short.collapsed.length > 0, 'something low priority gave way on the short window');
});

test('it is a pure function: the same input gives identical output, and the source never touches window, document or a clock', () => {
  const input = { width: 1440, height: 810, hudScale: 1.25, margin: 3, mode: 'swarm', insets: { top: 4, right: 5, bottom: 6, left: 7 } };
  const a = computeHudSlots(input);
  const b = computeHudSlots({ ...input, insets: { ...input.insets } });
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  assert.throws(() => { a.slots.objective.x = 1; }, 'slot rects are frozen');
  const source = readFileSync(fileURLToPath(new URL('../src/ui/hudSlots.js', import.meta.url)), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const banned of ['window', 'document', 'Date.now', 'performance.now', 'getBoundingClientRect', 'getComputedStyle', 'Math.random', 'requestAnimationFrame']) {
    assert.ok(!source.includes(banned), `hudSlots.js must not reference ${banned}`);
  }
});

test('hudLayout.js re-exports the table so the HUD layout owner stays one import', async () => {
  const layout = await import('../src/ui/hudLayout.js');
  assert.equal(typeof layout.computeHudSlots, 'function');
  assert.equal(typeof layout.hudViewportClass, 'function');
});
