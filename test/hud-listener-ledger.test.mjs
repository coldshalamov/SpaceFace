import { HudDocument } from './helpers/hud-fake-dom.mjs';
// Every window/document listener the HUD adds is removed when the HUD goes:
// the real createHud, cargo bag and BaseScreen are built and torn down five
// times through their ordinary routes, and the live window-listener count
// must return to exactly what it was before the first build. A ledger on the
// fake window (and document) records live (target, type, handler) triples.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createHud } from '../src/ui/hud.js';
import { createBus } from '../src/core/eventBus.js';
import { createCargoBag } from '../src/ui/cargoBag.js';
import { baseScreen } from '../src/ui/screens/base.js';
import { ownListener } from '../src/ui/kit/listeners.js';



class ListenerLedger {
  constructor() {
    this.rows = new Map(); // key -> { targetName, target, type, fn }
  }
  key(targetName, type, opts) {
    const capture = opts === true || (opts && typeof opts === 'object' && opts.capture === true);
    return `${targetName}|${type}|${capture ? 1 : 0}`;
  }
  add(targetName, target, type, fn, opts) {
    const key = this.key(targetName, type, opts);
    if (!this.rows.has(key)) this.rows.set(key, { targetName, target, type, fns: new Set() });
    this.rows.get(key).fns.add(fn);
  }
  remove(targetName, type, fn, opts) {
    const row = this.rows.get(this.key(targetName, type, opts));
    if (row) row.fns.delete(fn);
  }
  count(targetName, type) {
    let n = 0;
    for (const row of this.rows.values()) {
      if (targetName && row.targetName !== targetName) continue;
      if (type && row.type !== type) continue;
      n += row.fns.size;
    }
    return n;
  }
  dispatch(targetName, type, event = { type }) {
    for (const row of [...this.rows.values()]) {
      if (row.targetName !== targetName || row.type !== type) continue;
      for (const fn of [...row.fns]) fn(event);
    }
  }
  describe(targetName) {
    const parts = [];
    for (const row of this.rows.values()) {
      if (row.targetName !== targetName) continue;
      for (const fn of row.fns) parts.push(`${row.type}:${fn.name || 'anonymous'}`);
    }
    return parts.sort().join(', ');
  }
}

function installFixture() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevPerf = globalThis.performance;
  const prevGetComputedStyle = globalThis.getComputedStyle;
  const prevRaf = globalThis.requestAnimationFrame;

  const doc = new HudDocument({ offset: 100 });
  const ledger = new ListenerLedger();
  doc.addEventListener = (type, fn, opts) => ledger.add('document', doc, type, fn, opts);
  doc.removeEventListener = (type, fn, opts) => ledger.remove('document', type, fn, opts);

  const hudRoot = doc.createElement('div');
  hudRoot.id = 'hud';
  doc.body.appendChild(hudRoot);

  const aimReticle = doc.createElement('div');
  aimReticle.id = 'aim-reticle';
  aimReticle.appendChild(doc.createElement('svg'));
  doc.body.appendChild(aimReticle);

  const win = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener(type, fn, opts) { ledger.add('window', win, type, fn, opts); },
    removeEventListener(type, fn, opts) { ledger.remove('window', type, fn, opts); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  globalThis.window = win;
  globalThis.document = doc;
  let clockMs = 1000;
  globalThis.performance = { now: () => clockMs };
  const rafQueue = [];
  globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none' ? 'none' : (element?.style?.display || 'block'),
    getPropertyValue: () => '',
  });

  const bus = createBus();
  const player = {
    id: 'player', type: 'ship', team: 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angle: 0, angVel: 0,
    turnRate: 3.0, hull: 100, hullMax: 100, shield: 60, shieldMax: 60, cap: 100, capMax: 100,
    boost: { energy: 100, max: 100, dashImpulse: 10, dashCdT: 0 },
    data: { defId: 'hitch', weapons: [], combat: { lockProgress: 0, lockTarget: null } },
  };
  const state = {
    mode: 'flight', playerId: 'player', simTime: 0, tick: 0,
    entities: new Map([[player.id, player]]), entityList: [player],
    player: {
      targetId: null, credits: 500,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900, heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      video: { motionReduce: false, flashReduce: false },
      accessibility: { colorblindMode: 'none', reducedMotion: false, reducedFlash: false },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: { boost: false }, pointerScreen: { active: true, x: 960, y: 540 } },
    missions: { active: [] }, story: { beatIndex: -1 }, nav: {},
    world: { currentSectorId: 'helios', scanPings: {} },
    fuel: { current: 100, max: 100 },
  };
  const helpers = {
    worldToScreen: (pos, out) => {
      const o = out || {};
      o.x = 960 + (pos?.x || 0);
      o.y = 540 + (pos?.z || 0);
      o.onScreen = true;
      return o;
    },
  };
  const ctx = { bus, state, helpers };

  return {
    doc, win, ledger, bus, state, ctx, hudRoot, player,
    rootEl() {
      const el = doc.createElement('div');
      doc.body.appendChild(el);
      return el;
    },
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.performance = prevPerf;
      globalThis.getComputedStyle = prevGetComputedStyle;
      if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRaf;
    },
  };
}

test('ownListener returns an idempotent remover for exactly the handler it added', () => {
  const seen = [];
  const target = {
    addEventListener(type, fn) { seen.push(['add', type, fn]); },
    removeEventListener(type, fn) { seen.push(['remove', type, fn]); },
  };
  const handler = () => {};
  const off = ownListener(target, 'resize', handler);
  off();
  off();
  assert.deepEqual(seen.map(([kind, type]) => `${kind}:${type}`), ['add:resize', 'remove:resize']);
  assert.equal(seen[1][2], handler, 'the remover removes the same handler reference');
  assert.equal(typeof ownListener(null, 'resize', handler), 'function', 'a missing target still returns a remover');
});

test('five real HUD rebuilds leave the live window-listener count at its pre-build value', () => {
  const fx = installFixture();
  try {
    const beforeWindow = fx.ledger.count('window');
    const beforeDocument = fx.ledger.count('document');
    for (let i = 0; i < 5; i++) {
      const hud = createHud(fx.ctx);
      assert.ok(fx.ledger.count('window') > beforeWindow,
        `build ${i + 1} wires its window resize handlers (live: ${fx.ledger.describe('window')})`);
      fx.ledger.dispatch('window', 'resize', { type: 'resize' });
      hud.destroy();
      assert.equal(fx.ledger.count('window'), beforeWindow,
        `after destroy ${i + 1} no window listener survives (live: ${fx.ledger.describe('window')})`);
    }
    assert.equal(fx.ledger.count('document'), beforeDocument,
      `five HUD rebuilds leave no document listener behind (live: ${fx.ledger.describe('document')})`);
  } finally {
    fx.restore();
  }
});

test('five cargo bag create/destroy cycles leave the live window-listener count flat', () => {
  const fx = installFixture();
  try {
    const before = fx.ledger.count('window');
    for (let i = 0; i < 5; i++) {
      const bag = createCargoBag({ root: fx.rootEl(), state: fx.state, bus: fx.bus });
      assert.equal(fx.ledger.count('window'), before + 1,
        `bag ${i + 1} owns exactly one window resize listener while alive`);
      fx.ledger.dispatch('window', 'resize', { type: 'resize' });
      bag.destroy();
      assert.equal(fx.ledger.count('window'), before,
        `after bag destroy ${i + 1} its resize listener is gone (live: ${fx.ledger.describe('window')})`);
    }
  } finally {
    fx.restore();
  }
});

test('BaseScreen mount/onHide cycles (and the onShow reopen route) keep one owned resize listener', () => {
  const fx = installFixture();
  try {
    const screen = Object.assign(Object.create(baseScreen), { _rootEl: null, _ctx: null });
    const rootEl = fx.rootEl();
    const ctx = {
      state: { player: {}, ui: {}, world: { currentSectorId: 'helios' } },
      bus: fx.bus,
      registry: {
        get: (id) => (id === 'claims' ? { list: () => [], ledger: () => null } : null),
      },
    };
    const before = fx.ledger.count('window');
    for (let i = 0; i < 5; i++) {
      screen.mount(rootEl, ctx);
      assert.equal(fx.ledger.count('window'), before + 1,
        `mount ${i + 1} wires the field repaint exactly once`);
      fx.ledger.dispatch('window', 'resize', { type: 'resize' });
      screen.onHide();
      assert.equal(fx.ledger.count('window'), before,
        `onHide ${i + 1} removes the field repaint (live: ${fx.ledger.describe('window')})`);
      assert.equal(rootEl._orrBaseFieldResize, false, 'onHide clears the wired flag so a reopen can re-wire');
      // The ordinary reopen route: mount runs once, onShow runs on every open.
      screen.onShow(ctx);
      assert.equal(fx.ledger.count('window'), before + 1,
        `onShow ${i + 1} re-wires the field repaint for the reopened screen`);
      fx.ledger.dispatch('window', 'resize', { type: 'resize' });
      screen.onHide();
      assert.equal(fx.ledger.count('window'), before,
        `second onHide ${i + 1} removes it again (live: ${fx.ledger.describe('window')})`);
    }
  } finally {
    fx.restore();
  }
});
