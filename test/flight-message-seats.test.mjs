// Words on the flight screen have fixed seats. This lays the whole table out at the sizes people
// play and checks that no two seats that can be up together touch, that none lies on the fixed
// instruments, and that none reaches the pilot's ship in the middle of the glass.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captionRank, flightMessageSeats, leaveFlightSeat, seatRect, takeFlightSeat,
} from '../src/ui/flightMessageSeats.js';
import { HUD_CSS } from '../src/ui/views/hudStyles.js';
import { SWARM_HUD_LAYER_CSS } from '../src/ui/swarmHudLayer.js';
import { MOBILE_CSS } from '../src/systems/mobile/mobileCssSource.js';

const box = (left, top, right, bottom) => ({ left, top, right, bottom });
const hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const mirror = (r, w) => ({ ...r, left: w - r.right, right: w - r.left });

// Instruments measured from the bench pictures of each layout.
const DESKTOP = (w, h) => ({
  objective: box(16, 24, 360, 180),
  hull: box(16, h - 220, 400, h - 8),
  chart: box(w - 350, h - 260, w - 20, h - 8),
  utility: box(w - 652, 24, w - 20, 72),
});
const PHONE = (w, h) => ({
  vitals: box(8, 6, 190, 40),
  objective: box(8, 44, 244, 102),
  boost: box(8, h * 0.48, 160, h * 0.48 + 66),
  tools: box(w - 252, 6, w, 104),
  rope: box(w - 234, h - 190, w - 140, h),
  chart: box(w - 106, h - 110, w, h),
});

const CASES = [];
for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440], [2560, 1080]]) {
  for (const swarm of [false, true]) for (const card of [false, true]) CASES.push({ width, height, swarm, card });
}
for (const [width, height] of [[844, 390], [932, 430], [800, 360]]) {
  for (const lefty of [false, true]) for (const swarm of [false, true]) for (const card of [false, true]) {
    CASES.push({ width, height, phone: true, lefty, swarm, card });
  }
}

for (const c of CASES) {
  const name = `${c.width}x${c.height}${c.phone ? ` phone${c.lefty ? ' left-handed' : ''}` : ''} ${c.swarm ? 'Swarm' : 'Adventure'}${c.card ? ' with a card up' : ''}`;
  test(`seats are clear of each other, the instruments and the ship: ${name}`, () => {
    const seats = flightMessageSeats(c);
    const rects = Object.fromEntries(Object.entries(seats).filter(([, s]) => s)
      .map(([key, s]) => [key, seatRect(s, c.width, c.height)]));
    // Decision, speaker and hail take turns in one place on a phone, and only while a card is up.
    // Receipts are hidden under any card there (hud.js seatFlightVoice), and under a decision everywhere.
    if (c.phone) delete rects.speaker;
    if (!c.card) delete rects.decision;
    if (c.phone && c.card) delete rects.feed;
    const keys = Object.keys(rects);
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      assert.equal(hit(rects[keys[i]], rects[keys[j]]), false, `${keys[i]} touches ${keys[j]}`);
    }
    const cx = c.width / 2, cy = c.height / 2;
    const ship = c.phone ? box(cx - 60, cy - 28, cx + 60, cy + 28) : box(cx - 90, cy - 60, cx + 90, cy + 60);
    const instruments = c.phone ? PHONE(c.width, c.height) : DESKTOP(c.width, c.height);
    if (c.swarm) { delete instruments.objective; delete instruments.utility; }
    for (const [key, r] of Object.entries(rects)) {
      assert.ok(r.left >= 0 && r.top >= 0 && r.right <= c.width && r.bottom <= c.height, `${key} stays on the glass`);
      assert.equal(hit(r, ship), false, `${key} covers the ship`);
      for (const [plate, p] of Object.entries(instruments)) {
        assert.equal(hit(r, c.lefty ? mirror(p, c.width) : p), false, `${key} lies on ${plate}`);
      }
    }
  });
}

test('one speaker holds the caption seat: the law, then the spoken line, then writing on a wall', () => {
  const el = (cls, data = {}) => ({ classList: { contains: (c) => c === cls }, dataset: data });
  const law = el('', { flightCritical: 'true' });
  const spoken = el('sf-caption');
  const wall = el('sf-airlock');
  assert.ok(captionRank(law) > captionRank(spoken));
  assert.ok(captionRank(spoken) > captionRank(wall));
});

test('a seated element beats every sheet and gives the seat back whole', () => {
  const props = new Map();
  const el = { style: {
    setProperty: (k, v, p) => { assert.equal(p, 'important', k); props.set(k, v); },
    removeProperty: (k) => props.delete(k),
  } };
  assert.equal(takeFlightSeat(el, flightMessageSeats({ width: 844, height: 390, phone: true }).caption, { phone: true }), true);
  assert.match(props.get('bottom'), /--sf-safe-bottom/);
  assert.equal(props.get('top'), 'auto');
  leaveFlightSeat(el);
  assert.equal(props.size, 0);
});

test('no style sheet seats the warning or receipt lanes for itself', () => {
  for (const [file, text] of Object.entries({
    HUD_CSS, MOBILE_CSS, SWARM_HUD_LAYER_CSS,
  })) {
    for (const [, selector, body] of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*#(?:alerts|toasts)\b[^{}]*)\{([^{}]*)\}/g)) {
      if (!/#(?:alerts|toasts)\)?\s*(?:,|$)/.test(selector.trim())) continue;
      assert.doesNotMatch(body, /(?:^|[;\s])(?:left|right|top|bottom|inset)\s*:/, `${file}: ${selector.trim()}`);
    }
  }
});
