// RC-08 — an off-screen hostile's edge marker must sit BESIDE the ORRERY furniture, not over it.
//
// The live power rail is the bottom-left Cluster (hull rings, Speed Dial, ordnance crescent) —
// a 760x540 canvas anchored left:18 (8 under 1400px), bottom:24, scaled by --orr-cluster-scale
// (.85/.7/.6 at >1700/>1300/else) times --sf-hud-edge-fit (.85/.75/.62 under 1279w/719h,
// 1099w/659h, 959w/599h — hudStyles.js). The old reservation was a generic bottom-CENTRE rail
// box from the pre-ORRERY HUD: it covered none of the Cluster, so a lower-left shooter pinned
// its mark straight onto the dial and the BLAST key. These pins drive the real layout pass with
// fake DOM/window plumbing and assert the published marker box never enters the furniture rect.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createThreatHalo, edgeMarkerAlongReachPx } from '../src/ui/threatHalo.js';
import { drawThreatHaloRecords } from '../src/ui/markerCanvas.js';

function mockDocument() {
  const elements = [];
  const fakeElement = (tag) => {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      className: '',
      attributes: {},
      style: {},
      children: [],
      innerHTML: '',
      parentNode: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      removeAttribute(k) { delete this.attributes[k]; },
      getAttribute(k) { return this.attributes[k]; },
      appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
      },
    };
    elements.push(el);
    return el;
  };
  return { elements, document: { createElement: fakeElement } };
}

function visibleArcs(mock) {
  return mock.elements.filter(
    (el) => String(el.className).includes('sf-threat-halo__slot--arc') && el.style.display === 'block');
}

function visibleMissiles(mock) {
  return mock.elements.filter(
    (el) => String(el.className).includes('sf-threat-halo__slot--missile') && el.style.display === 'block');
}

/** The visor power-bar footprint the halo mirrors (1280×720, 1366×650, 1920×1080, 1024×640). */
function clusterRect(width, height) {
  const safeInsetX = Math.max(0, (width - height * 16 / 9) / 2);
  const safeFrameW = Math.max(320, width - 2 * safeInsetX);
  const visorWidth = width <= 760
    ? Math.max(280, width - 36)
    : (width <= 1599 ? Math.min(width * 0.54, Math.max(safeFrameW * 0.56, safeFrameW - 470)) : Math.min(width * 0.49, safeFrameW * 0.54, 792));
  const visorLeft = Math.max(12, Math.min(24, width * 0.01435)) + safeInsetX;
  const visorBottom = Math.max(24, Math.min(43, height * 0.0436));
  const visorHeight = width <= 1200 ? 182 : 244;
  return { x: 0, y: height - visorBottom - visorHeight, width: visorLeft + visorWidth, height: visorBottom + visorHeight };
}

function dockRect(width, height) {
  const safeInsetX = Math.max(0, (width - height * 16 / 9) / 2);
  const safeFrameW = Math.max(320, width - 2 * safeInsetX);
  const edge = Math.min(32, Math.max(16, height * 0.024));
  const edgeFit = (width <= 959 || height <= 599) ? 0.62
    : (width <= 1099 || height <= 659) ? 0.75
    : (width <= 1279 || height <= 719) ? 0.85 : 1;
  const chartW = Math.min(Math.max(216, Math.min(462, width * 0.2763)), safeFrameW * 0.30);
  const chartH = Math.max(112, Math.min(207, width * 0.1238)) + 64;
  const dockW = Math.max(chartW, (width <= 760 || height <= 620) ? 204 : ((width <= 900 || height <= 650) ? 220 : 256));
  const w = Math.max(edge + dockW * edgeFit, Math.max(12, Math.min(20, width * 0.012)) + chartW);
  const h = Math.min(Math.max((dockW + 110) * edgeFit + edge, chartH + Math.max(16, Math.min(34, height * 0.0362))), height * 0.5);
  return { x: width - safeInsetX - w, y: height - h, width: w, height: h };
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y;
}

function markerBox(slot, size = 26) {
  // The glyph box is centred on the translate3d point: 26x26 for an attacker chevron, 22x22 for
  // a missile chevron (its live countermeasure word is painted outside this box).
  const m = /translate3d\((-?\d+(?:\.\d+)?)px,(-?\d+(?:\.\d+)?)px/.exec(slot.style.transform || '');
  assert.ok(m, 'the slot carries its edge transform');
  const half = size / 2;
  return { x: Number(m[1]) - half, y: Number(m[2]) - half, width: size, height: size };
}

function boot(width, height, { missile = false, cmEffect = true, lean = false } = {}) {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  const oldWin = globalThis.window;
  globalThis.document = mock.document;
  globalThis.window = { innerWidth: width, innerHeight: height };
  const halo = createThreatHalo(mock.document.createElement('div'), lean ? { lean: true } : undefined);
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const shooter = {
    id: 7, type: 'ship', team: 1, alive: true,
    pos: { x: -400, z: 400 }, vel: { x: 0, z: 0 },
    data: { encounter: true, weapons: ['wpn_pulse'] },
  };
  let entityList = [player, shooter];
  if (missile) {
    // A fitted ECM with a live effect: the missile slot carries 'JAMMING 4s', whose 64 px word
    // never rotates, so the placement solver must keep the wide footprint clear of the edge.
    player.data = {
      fittings: ['mod_ecm_jammer_l'],
      cm: cmEffect
        ? { cooldownT: 9, effectT: 4, effect: { cfg: { kind: 'ecm' } } }
        : { cooldownT: 6.5, effectT: 0, effect: null },
    };
    entityList = [player, {
      id: 11, type: 'projectile', alive: true,
      pos: { x: -4000, z: -4000 }, vel: { x: 0, z: 0 },
      data: { kind: 'missile', targetId: player.id },
    }];
  }
  const state = { tick: 10, simTime: 10 / 60, playerId: player.id, entityList,
    entities: new Map(entityList.map(e => [e.id, e])) };
  const restore = () => { globalThis.document = oldDoc; globalThis.window = oldWin; };
  return { mock, halo, player, shooter, state, restore };
}

const LOWER_LEFT = (sx, sy) => (world, out) => {
  out.x = sx; out.y = sy; out.onScreen = false; out.behind = false; return out;
};

test('a moving right-edge pack keeps its distance tag clear of a kill receipt and returns when it fades', () => {
  const f = boot(1444, 814, { lean: true });
  try {
    const wing = { ...f.shooter, id: 8 };
    f.state.entityList.push(wing);
    f.state.entities.set(wing.id, wing);
    const project = LOWER_LEFT(1500, 181);
    const toast = { owner: 'receipt', left: 1142, top: 172, right: 1410, bottom: 218 };
    f.halo.update(f.player, f.state, project, [toast]);
    const mark = f.halo.leanRecords.hostiles.find(r => r.show);
    assert.ok(mark?.tagShow && mark.tagDist);
    assert.match(mark.tagKind, /×2/);
    assert.ok(mark.y + 13 < toast.top || mark.y - 13 > toast.bottom);
    f.halo.update(f.player, f.state, project, []);
    assert.ok(mark.y > toast.top && mark.y < toast.bottom);
  } finally { f.restore(); }
});

test('a top-edge pack slides clear of the whole utility row including Overhead', () => {
  const f = boot(1540, 819, { lean: true });
  try {
    const wing = { ...f.shooter, id: 8 };
    f.state.entityList.push(wing);
    f.state.entities.set(wing.id, wing);
    const row = { owner: 'utility', left: 924, top: 24, right: 1480, bottom: 54 };
    f.halo.update(f.player, f.state, LOWER_LEFT(1180, -70), [row]);
    const mark = f.halo.leanRecords.hostiles.find(r => r.show);
    assert.ok(mark?.tagShow && mark.tagDist);
    assert.match(mark.tagKind, /×2/);
    assert.equal(mark.tagSide, 'in', 'a sideways tag would cover the second pointer');
    assert.ok(f.halo.leanRecords.hostiles.filter(r => r.show).every(r => r.y - 19 > row.bottom));
  } finally { f.restore(); }
});

test('RC-08: a lower-left off-screen hostile parks beside the visor power bar, never over it', () => {
  for (const [w, h, px, py] of [
    [1280, 720, -150, 820],
    [1366, 650, -160, 760],
    [1920, 1080, -200, 1260],
    [1024, 640, -120, 740],
  ]) {
    const f = boot(w, h);
    try {
      f.halo.update(f.player, f.state, LOWER_LEFT(px, py));
      const marks = visibleArcs(f.mock);
      assert.equal(marks.length, 1, `${w}x${h}: the shooter keeps its chevron — nothing hid it`);
      const box = markerBox(marks[0]);
      const cluster = clusterRect(w, h);
      assert.ok(!overlaps(box, cluster),
        `${w}x${h}: chevron ${JSON.stringify(box)} must not overlap the visor bar ${JSON.stringify(cluster)}`);
      assert.ok(!overlaps(box, dockRect(w, h)),
        `${w}x${h}: chevron must not ride under the right dock either`);
      const edge = marks[0].getAttribute('data-edge');
      assert.ok(edge === 'bottom' || edge === 'left', `${w}x${h}: a lower-left bearing stays low or left`);
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      if (edge === 'bottom') assert.ok(Math.abs(cy - (h - 25)) < 0.2, 'pinned to the bottom edge band');
      else assert.ok(Math.abs(cx - 25) < 0.2, 'pinned to the left edge band');
      assert.ok(box.width >= 24 && box.height >= 24, 'chevron keeps full legible size');
    } finally {
      f.restore();
    }
  }
});

test('RC-08: a straight-down left-side hostile clears the left column and the visor bar', () => {
  const f = boot(1280, 720);
  try {
    f.halo.update(f.player, f.state, LOWER_LEFT(-300, 600));
    const marks = visibleArcs(f.mock);
    assert.equal(marks.length, 1, 'the chevron publishes between the two reservations');
    const box = markerBox(marks[0]);
    assert.ok(!overlaps(box, clusterRect(1280, 720)), 'clear of the visor bar');
    const edge = marks[0].getAttribute('data-edge');
    assert.equal(edge, 'left');
    const cx = box.x + box.width / 2;
    assert.ok(Math.abs(cx - 25) < 0.2, 'still pinned to the left edge band');
  } finally {
    f.restore();
  }
});

test('RC-08: the along-edge reach keeps the rotating chevron diagonal and a missile\'s real half span', () => {
  // A wide missile is the 22 px glyph plus its 64 px live countermeasure word (half span 43).
  // The word never rotates, so its true reach is 43 + 6 = 49 — not the 1.42x shared factor.
  assert.equal(edgeMarkerAlongReachPx(true, 43), 49, 'wide missile reaches halfAlong + 6');
  assert.ok(Math.abs(edgeMarkerAlongReachPx(false, 13) - (13 * Math.SQRT2 + 6)) < 1e-9,
    'the rotating 26 px attacker chevron still reaches 13 * sqrt2 + 6');
  const oldMissileReach = 43 * 1.42 + 6; // 61.06: the shared factor this fix removes
  assert.ok(edgeMarkerAlongReachPx(true, 43) < oldMissileReach,
    `missile reach ${edgeMarkerAlongReachPx(true, 43)} must stay smaller than the old ${oldMissileReach}`);
  // No live word (cooling or ready) means no 64 px label: reserve only the 22 px glyph's half span.
  assert.equal(edgeMarkerAlongReachPx(true, 11), 17, 'a missile without a live word reserves only its glyph');
});

/** The live word's painted box, conservatively: 12 px caps with letter spacing are under 90 px wide. */
function cmLabelBox(slot, cx, cy) {
  const t = slot._sfCmLabel.style.transform || '';
  const W = 90;
  const H = 20;
  const up = t.includes('calc(-100% - 15px)');
  const lead = t.split(',')[0];
  if (lead === 'translate(0') return { x: cx, y: up ? cy - 15 - H : cy + 15, width: W, height: H };
  if (lead === 'translate(-100%') return { x: cx - W, y: up ? cy - 15 - H : cy + 15, width: W, height: H };
  if (t.startsWith('translate(calc(-100% - 15px)')) {
    return { x: cx - 15 - W, y: cy - H / 2, width: W, height: H };
  }
  return { x: cx + 15, y: cy - H / 2, width: W, height: H };
}

test('RC-08: a missile with a live countermeasure word hugs every corner with 6 px clear of every edge', () => {
  const width = 1920;
  const height = 1080;
  // Bearings that reach all four edge bands: strong x reaches the side edges, strong y the top/bottom.
  const corners = [
    ['top-left', 'left', -1200, -120],
    ['top-right', 'top', width + 40, -1000],
    ['bottom-left', 'bottom', -40, height + 1000],
    ['bottom-right', 'right', width + 1200, height + 120],
  ];
  const clear = (name, label, box) => {
    assert.ok(box.x >= 6, `${name}: ${label} left ${box.x.toFixed(1)} keeps 6 px clear of the left edge`);
    assert.ok(box.y >= 6, `${name}: ${label} top ${box.y.toFixed(1)} keeps 6 px clear of the top edge`);
    assert.ok(box.x + box.width <= width - 6, `${name}: ${label} right ${(box.x + box.width).toFixed(1)} keeps 6 px clear of the right edge`);
    assert.ok(box.y + box.height <= height - 6, `${name}: ${label} bottom ${(box.y + box.height).toFixed(1)} keeps 6 px clear of the bottom edge`);
  };
  for (const [name, edge, sx, sy] of corners) {
    const f = boot(width, height, { missile: true });
    try {
      f.halo.update(f.player, f.state, LOWER_LEFT(sx, sy));
      const slots = visibleMissiles(f.mock);
      assert.equal(slots.length, 1, `${name}: the inbound seeker keeps its missile slot`);
      const slot = slots[0];
      assert.equal(slot.getAttribute('data-edge'), edge, `${name}: the marker sits on the ${edge} edge band`);
      assert.equal(slot.getAttribute('data-cm'), 'effect', `${name}: the live countermeasure reads on the slot`);
      assert.equal(slot._sfCmLabel.textContent, 'JAMMING 4s', `${name}: the live word is the effect name`);
      assert.equal(slot._sfCmLabel.style.display, 'block', `${name}: the live word is shown`);
      const box = markerBox(slot, 22);
      clear(name, 'glyph', box);
      clear(name, 'word', cmLabelBox(slot, box.x + box.width / 2, box.y + box.height / 2));
    } finally {
      f.restore();
    }
  }
});

test('RC-08: the live marker canvas anchors a side-edge word inside the glyph, never past the edge', () => {
  const width = 1920;
  const written = [];
  const ctx = new Proxy({ globalAlpha: 1 }, {
    get(target, key) {
      if (key in target) return target[key];
      return typeof key === 'string' ? () => {} : undefined;
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  // Words reach the marker canvas through the layer's one text call (sprite-backed in the game).
  const layer = {
    colors: { signal: '#e6b478', readFont: 'sans' },
    font: () => '12px sans',
    inkText(context, text, x, y, o = {}) { written.push({ text, x, y, align: o.align || 'left', baseline: o.baseline || 'middle' }); },
  };
  const missile = (edge, x) => ({
    show: true, x, y: 500, edge, cm: 'effect', cmFrac: 1, cmLabel: 'JAMMING 4s', cmTowardCenter: false,
  });
  for (const [edge, x, align] of [['left', 25, 'left'], ['right', width - 25, 'right']]) {
    written.length = 0;
    drawThreatHaloRecords(ctx, layer, { visible: true, hostileCount: 0, missileCount: 1, missiles: [missile(edge, x)] }, 0, false);
    const word = written.find((w) => w.text === 'JAMMING 4s');
    assert.ok(word, `${edge}: the live word is painted`);
    assert.equal(word.align, align, `${edge}: the word is anchored to the glyph's inner side`);
    assert.equal(word.x, x, `${edge}: the word starts or ends at the glyph, not centred past the edge`);
  }
});

test('RC-08: the live lean records take the same tighter cooling reach as the DOM path', () => {
  const width = 1920;
  const height = 1080;
  const cooling = boot(width, height, { missile: true, cmEffect: false, lean: true });
  const live = boot(width, height, { missile: true, lean: true });
  try {
    const sx = -40;
    const sy = height + 1000;
    cooling.halo.update(cooling.player, cooling.state, LOWER_LEFT(sx, sy));
    live.halo.update(live.player, live.state, LOWER_LEFT(sx, sy));
    const cool = cooling.halo.leanRecords.missiles.find((r) => r.show);
    const word = live.halo.leanRecords.missiles.find((r) => r.show);
    assert.ok(cool && word, 'both lean missile records publish');
    assert.equal(cool.cm, 'cooling', 'the lean record carries the recharge state');
    assert.equal(cool.cmLabel, '', 'no word while only recharging');
    assert.equal(word.cm, 'effect', 'the live word record carries its effect');
    assert.equal(word.cmLabel, 'JAMMING 4s', 'the live word is in the record the canvas paints');
    assert.ok(cool.x < word.x - 25, `the ordinary lean route parks the cooling marker closer (${cool.x} vs ${word.x})`);
  } finally {
    cooling.restore();
    live.restore();
  }
});

test('RC-08: a cooling missile with no word keeps only its glyph footprint and sits closer to the corner', () => {
  const width = 1920;
  const height = 1080;
  const cooling = boot(width, height, { missile: true, cmEffect: false });
  const live = boot(width, height, { missile: true });
  try {
    const sx = -40;
    const sy = height + 1000;
    cooling.halo.update(cooling.player, cooling.state, LOWER_LEFT(sx, sy));
    live.halo.update(live.player, live.state, LOWER_LEFT(sx, sy));
    const coolSlot = visibleMissiles(cooling.mock)[0];
    const liveSlot = visibleMissiles(live.mock)[0];
    assert.ok(coolSlot && liveSlot, 'both seekers keep their bottom-edge slot');
    assert.equal(coolSlot.getAttribute('data-cm'), 'cooling', 'the recharge reads on the slot');
    assert.equal(coolSlot._sfCmLabel.style.display, 'none', 'no word while only recharging');
    const coolBox = markerBox(coolSlot, 22);
    const liveBox = markerBox(liveSlot, 22);
    assert.ok(coolBox.x + coolBox.width / 2 < liveBox.x + liveBox.width / 2 - 25,
      `a cooling missile must sit closer to the corner than the wide word marker (${coolBox.x} vs ${liveBox.x})`);
  } finally {
    cooling.restore();
    live.restore();
  }
});
