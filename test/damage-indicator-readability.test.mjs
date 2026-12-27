import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDamageIndicatorCue,
  createDamageIndicators,
} from '../src/ui/damageIndicators.js';

test('damage cue distinguishes shield, armor, and critical hull without damage numbers', () => {
  assert.deepEqual(buildDamageIndicatorCue({
    applied: 8,
    dominantLayer: 'shield',
    after: { shield: 42, shieldMax: 55, armor: 30, armorMax: 30, hull: 140, hullMax: 140 },
  }), {
    layer: 'shield', glyph: '', tone: 'shield', severity: 'hit', ttl: 0.65,
    sourceKey: 'environment', remainingPct: 76,
  });

  assert.deepEqual(buildDamageIndicatorCue({
    applied: 12,
    attackerId: 9,
    dominantLayer: 'armor',
    after: { shield: 0, shieldMax: 55, armor: 12, armorMax: 30, hull: 120, hullMax: 140 },
  }), {
    layer: 'armor', glyph: '', tone: 'warning', severity: 'warning', ttl: 0.75,
    sourceKey: 'actor:9', remainingPct: 40,
  });

  assert.deepEqual(buildDamageIndicatorCue({
    applied: 18,
    attackerId: 9,
    dominantLayer: 'hull',
    after: { shield: 0, shieldMax: 55, armor: 0, armorMax: 30, hull: 21, hullMax: 140 },
  }), {
    // COMBAT-READ-1: no text or target plate; the red wedge is gone in under one second.
    layer: 'hull', glyph: '', tone: 'danger', severity: 'critical', ttl: 0.85,
    sourceKey: 'actor:9', remainingPct: 15,
  });

  assert.equal(buildDamageIndicatorCue({ applied: 0, dominantLayer: null }), null);
  assert.equal(buildDamageIndicatorCue({ amount: 4 }).layer, 'shield', 'legacy damage emitters still wake the cue');
});

test('impact markers coalesce repeated hits, cap simultaneous sources, and retire quietly', () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const document = new FakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  try {
    const player = { id: 1, pos: { x: 0, z: 0 } };
    const indicators = createDamageIndicators().bind(() => player, 1);
    const hit = (attackerId, layer, x, z, after) => indicators.onDamage({
      targetId: 1,
      attackerId,
      applied: 10,
      dominantLayer: layer,
      after,
      attackerPos: { x, z },
    });

    hit(9, 'shield', 80, 0, { shield: 35, shieldMax: 55 });
    hit(9, 'shield', 82, 2, { shield: 30, shieldMax: 55 });
    assert.equal(indicators._activeCount(), 1, 'same source and layer refresh one marker');

    hit(10, 'armor', -80, 0, { armor: 18, armorMax: 30 });
    hit(11, 'hull', 0, 80, { hull: 50, hullMax: 140 });
    hit(12, 'hull', 0, -80, { hull: 20, hullMax: 140 });
    assert.equal(indicators._activeCount(), 3, 'marker pool never becomes a damage halo');

    indicators.tick(0.1, { worldToScreen(point) { return { x: 640 + point.x, y: 360 + point.z, onScreen: true }; } });
    const visible = indicators.el.children.filter((child) => child.style.display === 'flex');
    assert.equal(visible.length, 3);
    assert.ok(visible.some((child) => child.className.includes('layer-armor')));
    assert.ok(visible.some((child) => child.className.includes('layer-hull')));
    assert.ok(visible.every((child) => child.getAttribute('aria-hidden') === 'true'));

    indicators.tick(2, { worldToScreen(point) { return { x: 640 + point.x, y: 360 + point.z, onScreen: true }; } });
    assert.equal(indicators._activeCount(), 0);
  } finally {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});

test('same-angle markers from one source share one projection per tick', () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = new FakeDocument();
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  try {
    const player = { id: 1, pos: { x: 0, z: 0 } };
    const indicators = createDamageIndicators().bind(() => player, 1);
    const hit = (layer, after) => indicators.onDamage({
      targetId: 1, attackerId: 9, applied: 10, dominantLayer: layer, after,
      attackerPos: { x: 80, z: 0 },
    });
    hit('shield', { shield: 35, shieldMax: 55 });
    hit('hull', { hull: 50, hullMax: 140 });
    assert.equal(indicators._activeCount(), 2, 'a layer change from one source keeps two markers');
    const calls = [];
    indicators.tick(0.1, { worldToScreen(point, out) {
      calls.push({ x: point.x, z: point.z });
      const o = out || {};
      o.x = 640 + point.x; o.y = 360 + point.z; o.onScreen = true;
      return o;
    } });
    assert.equal(calls.length, 1, 'both markers share the one source point at the bounded pool size');
    indicators.tick(2, { worldToScreen(point, out) { return Object.assign(out || {}, { x: 0, y: 0, onScreen: true }); } });
  } finally {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});

test('impact markers are one directional wedge with no text node', () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = new FakeDocument();
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  try {
    const indicators = createDamageIndicators().bind(() => ({ pos: { x: 0, z: 0 } }), 1);
    const marker = indicators.el.children[0];
    assert.equal(marker.children.length, 1, 'only the direction wedge is mounted');
    assert.equal(indicators.onDamage({ targetId: 1, attackerId: 9, applied: 10, dominantLayer: 'hull',
      after: { hull: 35, hullMax: 140 }, attackerPos: { x: 80, z: 0 } }), true);
    assert.match(marker.className, /layer-hull/);
    assert.doesNotMatch(marker.className + marker.textContent, /Hull|H/);
  } finally {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...values) { values.forEach((value) => this.values.add(value)); }
  remove(...values) { values.forEach((value) => this.values.delete(value)); }
  toggle(value, force) {
    if (force === undefined ? !this.values.has(value) : force) this.values.add(value);
    else this.values.delete(value);
  }
}

class FakeElement {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.classList = new FakeClassList();
    this.className = '';
    this.style = {};
    this.textContent = '';
    this.id = '';
  }
  appendChild(child) { this.children.push(child); return child; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
}

class FakeDocument {
  constructor() { this.head = new FakeElement(this, 'head'); }
  createElement(tagName) { return new FakeElement(this, tagName); }
  getElementById(id) {
    const stack = [...this.head.children];
    while (stack.length) {
      const item = stack.pop();
      if (item.id === id) return item;
      stack.push(...item.children);
    }
    return null;
  }
}

test('a forward hit outside the Chase viewport keeps its projected bearing through a failed sample', t => {
  const doc = globalThis.document, win = globalThis.window;
  globalThis.document = new FakeDocument();
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => { globalThis.document = doc; globalThis.window = win; });
  const pilot = { id: 1, pos: { x: 0, y: 45, z: 0 } };
  const indicators = createDamageIndicators().bind(() => pilot, 1);
  indicators.onDamage({ targetId: 1, attackerId: 2, attackerPos: { x: 80, y: 45, z: 0 }, amount: 5 });
  const ship = { x: 640, y: 510, onScreen: true };
  const sample = { x: 1600, y: 510, onScreen: false, behind: false };
  const helpers = { worldToScreen(point, out) {
    assert.equal(point.y, 45);
    return Object.assign(out, sample);
  } };
  indicators.tick(.1, helpers, null, ship);
  const wedge = indicators.el.children.find(el => el.style.display === 'flex');
  assert.match(wedge.style.transform, /translate3d\(1101px,360px/);
  const first = wedge.style.transform;
  sample.x = sample.y = 0;
  indicators.tick(.1, helpers, null, ship);
  assert.equal(wedge.style.transform, first);
});

test('damage copies its source and holds the last bearing behind the camera', t => {
  const doc = globalThis.document, win = globalThis.window;
  globalThis.document = new FakeDocument();
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => { globalThis.document = doc; globalThis.window = win; });
  const pilot = { id: 1, pos: { x: 10, z: 5 } };
  const indicators = createDamageIndicators().bind(() => pilot, 1);
  const source = { x: 81, y: 3, z: 24 };
  indicators.onDamage({ targetId: 1, attackerId: 2, attackerPos: source, amount: 5 });
  source.x = -200;
  pilot.pos.x = 30;
  const calls = [];
  const helpers = { worldToScreen(point, out) {
    calls.push({ ...point });
    const behind = calls.length > 1;
    return Object.assign(out, { x: behind ? 100 : 900, y: 360, onScreen: !behind, behind });
  } };
  indicators.tick(.1, helpers);
  const wedge = indicators.el.children.find(el => el.style.display === 'flex');
  const first = wedge.style.transform;
  assert.match(first, /translate3d\(1101px,360px/);
  indicators.tick(.1, helpers);
  assert.equal(wedge.style.transform, first);
  assert.deepEqual(calls, [{ x: 81, y: 3, z: 24 }, { x: 81, y: 3, z: 24 }]);
});
