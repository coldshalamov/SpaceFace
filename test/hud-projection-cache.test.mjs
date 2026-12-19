// FX-18: one projection per displayed HUD anchor per presented frame, without moving receipts.
// Run: node --test test/hud-projection-cache.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createFlightProjectionCache } from '../src/ui/flightViewProjection.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createFloatingText } from '../src/ui/floatingText.js';
import { createFloatLedger } from '../src/ui/floatingTextRules.js';

function countingProjector(map = (p) => ({ x: 100 + p.x, y: 200 + p.z, onScreen: true, behind: false })) {
  const calls = [];
  const scratch = { x: 0, y: 0, onScreen: false, behind: false };
  const helpers = {
    worldToScreen(world, out) {
      calls.push({ x: world.x, y: world.y, z: world.z });
      // Like the renderer, the answer lands in a record the next projection overwrites.
      const r = map(world);
      const o = out && typeof out === 'object' ? out : scratch;
      o.x = r.x; o.y = r.y; o.onScreen = r.onScreen; o.behind = r.behind;
      return o;
    },
  };
  return { helpers, calls };
}

test('two live readers of one displayed point cost one projection and each keeps its own copy', () => {
  const { helpers, calls } = countingProjector();
  const cache = createFlightProjectionCache({ helpers });
  assert.equal(cache.beginFrame(), true);
  const lock = { x: 0, y: 0, onScreen: false };
  const halo = { x: 0, y: 0, onScreen: false };
  const a = cache.worldToScreen({ x: 30, y: 0, z: 40 }, lock);
  const b = cache.worldToScreen({ x: 30, z: 40 }, halo); // a missing y is the flight plane
  assert.equal(calls.length, 1, 'the second reader of the same point is served from the frame');
  assert.equal(a, lock, 'each reader gets its own record back');
  assert.equal(b, halo);
  assert.deepEqual([halo.x, halo.y, halo.onScreen, halo.behind], [130, 240, true, false]);
  // A third reader projecting a different point must not move the copies already handed out.
  cache.worldToScreen({ x: 500, y: 0, z: 0 }, { x: 0, y: 0 });
  assert.deepEqual([lock.x, lock.y, halo.x, halo.y], [130, 240, 130, 240], 'answers are copies, never the scratch');
  const fresh = cache.worldToScreen({ x: 30, y: 0, z: 40 });
  assert.deepEqual(fresh, { x: 130, y: 240, onScreen: true, behind: false }, 'a caller without a record gets a new one');
  assert.equal(calls.length, 2);
  assert.deepEqual([cache.stats.frameProjections, cache.stats.frameHits], [2, 2]);
  cache.endFrame();
});

test('the cache lives one presented frame; outside a frame every call reaches the projector', () => {
  const { helpers, calls } = countingProjector();
  const cache = createFlightProjectionCache({ helpers });
  const p = { x: 1, y: 0, z: 2 };
  cache.worldToScreen(p, {});
  cache.worldToScreen(p, {});
  assert.equal(calls.length, 2, 'an event handler between frames never reads a stale answer');
  cache.beginFrame();
  assert.equal(cache.beginFrame(), false, 'a nested owner (hud.frame under uiRoot.frame) shares the open frame');
  cache.worldToScreen(p, {});
  cache.worldToScreen(p, {});
  cache.endFrame();
  cache.beginFrame();
  cache.worldToScreen(p, {});
  cache.endFrame();
  assert.equal(calls.length, 4, 'the next frame projects again on its own camera');
});

test('resize, restore and a frame-origin rebase drop the frame at once; the camera answer stays truthful', () => {
  let offset = 0;
  const { helpers, calls } = countingProjector((w) => ({ x: w.x + offset, y: w.z, onScreen: true, behind: false }));
  const state = { world: { frameOriginSeq: 3 } };
  const cache = createFlightProjectionCache({ helpers, state: () => state });
  const p = { x: 10, y: 0, z: 0 };
  cache.beginFrame();
  assert.equal(cache.worldToScreen(p, {}).x, 10);
  offset = 50; // the display rectangle changed under a live frame (window resize)
  cache.invalidate();
  assert.equal(cache.worldToScreen(p, {}).x, 60, 'a resize re-projects the same anchor');
  offset = 70;
  state.world.frameOriginSeq = 4; // the frame origin rebased
  assert.equal(cache.worldToScreen(p, {}).x, 80, 'a rebase re-projects without being told');
  assert.equal(calls.length, 3);
  cache.endFrame();
});

test('behind-camera and legacy projector answers read back exactly as the projector gave them', () => {
  const behind = createFlightProjectionCache({ helpers: { worldToScreen: (w, o) => Object.assign(o, { x: -40, y: 900, onScreen: false, behind: true }) } });
  behind.beginFrame();
  behind.worldToScreen({ x: 1, y: 0, z: 1 }, {});
  const again = behind.worldToScreen({ x: 1, y: 0, z: 1 }, {});
  assert.deepEqual(again, { x: -40, y: 900, onScreen: false, behind: true },
    'a cached behind-camera hit keeps its flag, so a damage wedge or edge mark keeps its side');
  behind.endFrame();

  // Legacy helpers ignore the output record and never report `behind`.
  const legacy = createFlightProjectionCache({ helpers: { worldToScreen: (w) => ({ x: w.x, y: w.z }) } });
  legacy.beginFrame();
  legacy.worldToScreen({ x: 5, z: 6 }, {});
  const read = legacy.worldToScreen({ x: 5, z: 6 }, {});
  assert.deepEqual([read.x, read.y, read.onScreen, read.behind], [5, 6, undefined, undefined]);
  legacy.endFrame();
  assert.equal(createFlightProjectionCache({ helpers: {} }).helpers.worldToScreen, undefined,
    'the helpers view keeps consumer guards honest when no projector exists');
});

test('a floating hit stays at its impact when a recycled body is reborn under the same id', (t) => {
  const prev = globalThis.document;
  const made = [];
  globalThis.document = {
    createElement() {
      const el = { id: '', style: {}, className: '', children: [],
        get textContent() { return this._text !== undefined ? this._text : this.children.map((c) => c.textContent).join(''); },
        set textContent(v) { this.children.length = 0; this._text = v; },
        appendChild(c) { this.children.push(c); return c; } };
      made.push(el);
      return el;
    },
    getElementById(id) { return made.find((el) => el.id === id) || null; },
  };
  globalThis.document.head = globalThis.document.createElement();
  globalThis.document.body = globalThis.document.createElement();
  t.mock.method(Math, 'random', () => 0.5);
  const state = createGameState(7);
  state.settings = { gameplay: { damageNumbers: true, hitPips: false } };
  const bus = createBus();
  const { helpers, calls } = countingProjector((w) => ({ x: w.x, y: w.z, onScreen: true, behind: false }));
  const cache = createFlightProjectionCache({ helpers, state: () => state });
  const text = createFloatingText({ state, bus, floatLedger: createFloatLedger(), helpers: cache.helpers });
  t.after(() => { text.destroy(); if (prev === undefined) delete globalThis.document; else globalThis.document = prev; });

  const body = { id: 31, alive: true, occupantGeneration: 1, pos: { x: 100, z: 100 } };
  state.entities.set(31, body);
  bus.emit('combat:damage', { amount: 9, targetId: 31, attackerId: state.playerId });
  body.pos.x = 140; // the struck hull moves: its live word follows it
  calls.length = 0;
  cache.beginFrame(); text.update(0.05); cache.endFrame();
  assert.deepEqual(calls.at(-1), { x: 140, y: 0, z: 100 }, 'a live word follows its own hull');

  // The pool hands the same object to a new life under the same id, far away.
  body.occupantGeneration = 2;
  body.pos.x = 900; body.pos.z = -400;
  calls.length = 0;
  cache.beginFrame(); text.update(0.05); cache.endFrame();
  assert.deepEqual(calls.at(-1), { x: 140, y: 0, z: 100 }, 'the receipt keeps the seat where its hull was hit');
});
