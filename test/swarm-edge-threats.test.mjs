// FX-THREATS-OFF-GLASS — in Swarm the closer view never hides who is about to hit you:
// a winding-up hostile's edge arrow goes solid (no blink, full plate, grown), a boss's
// arrow is bigger and leads the order, a boss keeps its arrow even unarmed, and eight
// arrows fly while Adventure keeps four with no solid tell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createThreatHalo, TELEGRAPH_CUE_TICKS } from '../src/ui/threatHalo.js';
import { drawThreatHaloRecords } from '../src/ui/markerCanvas.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';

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
      removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; },
    };
    elements.push(el);
    return el;
  };
  return { elements, document: { createElement: fakeElement } };
}

function busOf() {
  const listeners = new Map();
  return {
    on(n, f) { if (!listeners.has(n)) listeners.set(n, new Set()); listeners.get(n).add(f); return () => listeners.get(n).delete(f); },
    emit(n, p) { for (const f of listeners.get(n) || []) f(p); },
  };
}

const offGlass = (world, out) => { out.x = 640 + world.x * 0.2; out.y = 360 + world.z * 0.2; out.onScreen = false; out.behind = false; return out; };
const onGlass = (world, out) => { out.x = 640; out.y = 360; out.onScreen = true; out.behind = false; return out; };

function boot({ swarm = true } = {}) {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  const oldWin = globalThis.window;
  globalThis.document = mock.document;
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  const bus = busOf();
  const halo = createThreatHalo(mock.document.createElement('div'), bus);
  const player = { id: 'player', type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const lancer = { id: 'lancer', type: 'ship', team: 1, alive: true, pos: { x: 900, z: 0 }, vel: { x: 0, z: 0 }, data: { encounter: true, weapons: ['wpn_lance'] } };
  const boss = {
    id: 'boss', type: 'ship', team: 1, alive: true, pos: { x: 600, z: 300 }, vel: { x: 0, z: 0 },
    data: { encounter: true, weapons: [], boss: { kind: 'swarm', name: 'Test Maw', wave: 1, fightId: 'swarm:w1', scoreId: null, mode: 'swarm' } },
  };
  const entityList = [player, lancer, boss];
  const state = {
    tick: 10, simTime: 10 / 60, playerId: player.id, entityList,
    entities: new Map(entityList.map((e) => [e.id, e])),
    ...(swarm ? { run: { kind: 'survival', phase: 'live', ruleset: SWARM_RULESET } } : {}),
  };
  const restore = () => { globalThis.document = oldDoc; globalThis.window = oldWin; halo.destroy(); };
  const recOf = (id) => halo.records.hostiles.find((r) => r.show && r.id === id);
  return { halo, bus, player, lancer, boss, state, restore, recOf };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a winding-up Lancer off the glass goes solid until the tell ends; on the glass it gets no arrow', () => {
  const f = boot();
  try {
    f.bus.emit('ai:telegraph', { entityId: 'lancer', kind: 'engine_flare', durationTicks: TELEGRAPH_CUE_TICKS, tick: 10 });
    f.halo.update(f.player, f.state, offGlass);
    const rec = f.recOf('lancer');
    assert.ok(rec, 'the Lancer has an arrow');
    assert.equal(rec.solidTell, true, 'solid while winding up');
    assert.equal(rec.boss, false);
    assert.ok(rec.tellAt > 0, 'tellAt stamped when the tell turned solid');
    // The tell ends: advance past the cue's life.
    f.state.tick = 10 + TELEGRAPH_CUE_TICKS + 5;
    f.state.simTime = f.state.tick / 60;
    f.halo.update(f.player, f.state, offGlass);
    const after = f.recOf('lancer');
    assert.ok(after, 'the arrow stays once the tell ends');
    assert.equal(after.solidTell, false, 'no longer solid');
  } finally { f.restore(); }

  const g = boot();
  try {
    g.bus.emit('ai:telegraph', { entityId: 'lancer', kind: 'engine_flare', durationTicks: TELEGRAPH_CUE_TICKS, tick: 10 });
    g.halo.update(g.player, g.state, onGlass);
    assert.equal(g.recOf('lancer'), undefined, 'a ship on the glass gets no arrow');
  } finally { g.restore(); }
});

test('a boss cast off the glass: solid, tellAt set once per cast, cleared by telegraphEnd', async () => {
  const f = boot();
  try {
    for (let i = 0; i < 3; i++) {
      f.bus.emit('capitalBoss:telegraph', { fightId: 'swarm:w1', castId: 'cast-a', tick: 10 });
      f.halo.update(f.player, f.state, offGlass);
    }
    const rec = f.recOf('boss');
    assert.ok(rec, 'the boss has an arrow');
    assert.equal(rec.boss, true);
    assert.equal(rec.solidTell, true, 'solid while its cast runs');
    const firstTellAt = rec.tellAt;
    assert.ok(firstTellAt > 0);
    await sleep(10);
    f.bus.emit('capitalBoss:telegraph', { fightId: 'swarm:w1', castId: 'cast-b', tick: 10 });
    f.halo.update(f.player, f.state, offGlass);
    const rec2 = f.recOf('boss');
    assert.ok(rec2.tellAt > firstTellAt, 'a new castId stamps tellAt again');
    f.bus.emit('capitalBoss:telegraphEnd', { fightId: 'swarm:w1', castId: 'cast-b' });
    f.halo.update(f.player, f.state, offGlass);
    const rec3 = f.recOf('boss');
    assert.ok(rec3, 'the boss keeps its arrow after the cast');
    assert.equal(rec3.solidTell, false, 'telegraphEnd clears the solid tell');
    assert.equal(rec3.boss, true, 'still a boss arrow');
  } finally { f.restore(); }
});

test('a boss with no weapons and no cast still has its arrow in Swarm', () => {
  const f = boot();
  try {
    f.halo.update(f.player, f.state, offGlass);
    const rec = f.recOf('boss');
    assert.ok(rec, 'unarmed boss arrow');
    assert.equal(rec.boss, true);
    assert.equal(rec.solidTell, false);
  } finally { f.restore(); }
});

function nineHostiles(f) {
  const idles = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 1.1;
    const d = 900 + i * 250;
    const e = {
      id: `idle${i}`, type: 'ship', team: 1, alive: true,
      pos: { x: Math.cos(a) * d, z: Math.sin(a) * d }, vel: { x: 0, z: 0 },
      data: { encounter: true, weapons: ['wpn_pulse'] },
    };
    idles.push(e);
    f.state.entityList.push(e);
    f.state.entities.set(e.id, e);
  }
  return idles;
}

test('nine hostiles: Swarm shows eight with the farthest idle dropped and the boss kept; Adventure shows four, none solid', () => {
  const f = boot();
  try {
    const idles = nineHostiles(f);
    f.bus.emit('capitalBoss:telegraph', { fightId: 'swarm:w1', castId: 'cast-a', tick: 10 });
    f.bus.emit('ai:telegraph', { entityId: 'lancer', kind: 'engine_flare', durationTicks: TELEGRAPH_CUE_TICKS * 4, tick: 10 });
    f.halo.update(f.player, f.state, offGlass);
    const shown = f.halo.records.hostiles.filter((r) => r.show);
    assert.equal(shown.length, 8, `eight arrows in Swarm (shown: ${shown.map((r) => r.id).join(',')})`);
    assert.ok(f.recOf('boss'), 'the boss has an arrow');
    assert.ok(f.recOf('lancer'), 'the winding-up Lancer has an arrow');
    const farthest = idles[idles.length - 1];
    assert.equal(f.recOf(farthest.id), undefined, 'the farthest idle one has no arrow');
  } finally { f.restore(); }

  const g = boot({ swarm: false });
  try {
    nineHostiles(g);
    g.bus.emit('capitalBoss:telegraph', { fightId: 'swarm:w1', castId: 'cast-a', tick: 10 });
    g.state.tick = 10;
    g.halo.update(g.player, g.state, offGlass);
    const shown = g.halo.records.hostiles.filter((r) => r.show);
    assert.equal(shown.length, 4, 'four arrows outside Swarm');
    assert.ok(shown.every((r) => !r.solidTell && !r.boss), 'no solid tell and no boss marking in Adventure');
    assert.equal(g.recOf('boss'), undefined, 'an unarmed boss gets no Adventure arrow');
  } finally { g.restore(); }
});

function recordingCtx() {
  const fills = [];
  const scales = [];
  const stack = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '',
    save() { stack.push({ a: this.globalAlpha, f: this.fillStyle }); },
    restore() { const s = stack.pop(); if (s) { this.globalAlpha = s.a; this.fillStyle = s.f; } },
    translate() {}, rotate() {},
    scale(x, y) { scales.push(x); },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, arc() {}, rect() {},
    fill() { fills.push({ alpha: this.globalAlpha, style: this.fillStyle }); },
  };
  return { ctx, fills, scales };
}

test('a solidTell record paints its plate full and grown; a boss grows half again', () => {
  const f = boot();
  try {
    f.bus.emit('capitalBoss:telegraph', { fightId: 'swarm:w1', castId: 'cast-a', tick: 10 });
    f.halo.update(f.player, f.state, offGlass);
    const rec = f.recOf('boss');
    assert.ok(rec?.solidTell && rec?.boss);
    const layer = { colors: { red: '#ff2222' }, snap: (v) => v, inkText: () => {}, textWidth: () => 40 };
    const { ctx, fills, scales } = recordingCtx();
    // Long past tellAt: the 80 ms growth has completed (1.4) and the boss rides at 1.5.
    drawThreatHaloRecords(ctx, layer, { visible: true, hostiles: [rec], hostileCount: 1, missiles: [], missileCount: 0 }, rec.tellAt + 1000, false);
    assert.ok(fills.some((x) => x.alpha >= 0.99), `plate filled at alpha 1 (fills: ${JSON.stringify(fills)})`);
    const expectScale = ((rec.arrowPx || 24) / 24) * 1.4 * 1.5;
    assert.ok(scales.some((s) => Math.abs(s - expectScale) < 1e-9), `boss solid scale ${expectScale} among ${JSON.stringify(scales)}`);
  } finally { f.restore(); }
});
