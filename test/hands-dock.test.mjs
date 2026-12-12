// Dock closes the flight context. A held confirm cannot also make a purchase.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { input } from '../src/systems/input.js';
import { installCarriedConfirmFence } from '../src/core/inputCapture.js';

const DT = 1 / 60;

class FakeEventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, event = {}) {
    const payload = event;
    payload.type = type;
    if (typeof payload.preventDefault !== 'function') payload.preventDefault = () => {};
    for (const listener of [...(this.listeners.get(type) || [])]) listener(payload);
  }
}

function installFakeDom() {
  const previous = {};
  for (const name of ['window', 'document', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener']) {
    previous[name] = { present: Object.prototype.hasOwnProperty.call(globalThis, name), value: globalThis[name] };
  }
  const windowTarget = new FakeEventTarget();
  windowTarget.innerWidth = 1280; windowTarget.innerHeight = 800;
  const canvasTarget = new FakeEventTarget();
  const documentTarget = new FakeEventTarget();
  documentTarget.pointerLockElement = null;
  documentTarget.body = { classList: { contains: () => false } };
  documentTarget.getElementById = (id) => (id === 'gl-canvas' ? canvasTarget : null);
  documentTarget.activeElement = null;
  globalThis.window = windowTarget;
  globalThis.document = documentTarget;
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  globalThis.addEventListener = windowTarget.addEventListener.bind(windowTarget);
  globalThis.removeEventListener = windowTarget.removeEventListener.bind(windowTarget);
  return {
    windowTarget, canvasTarget, documentTarget,
    restore() {
      for (const [name, entry] of Object.entries(previous)) {
        if (entry.present) globalThis[name] = entry.value; else delete globalThis[name];
      }
    },
  };
}

function shipBody(id, x, z, team) {
  return {
    id, occupantGeneration: id, type: 'ship', alive: true, collides: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 12, mass: 16,
    hull: 100, team, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 40, shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true },
  };
}

function makeFixture() {
  const dom = installFakeDom();
  const state = createGameState(99);
  state.mode = 'flight';
  state.playerId = 1;
  state.tick = 1; state.simTime = 1;
  state.ui.screenStack = [];
  const player = shipBody(1, 0, 0, 0);
  state.entities = new Map([[1, player]]);
  state.entityList = [player];
  state.entityIndex = { shipLike: [player], ships: [player], projectiles: [], wrecks: [], dockStations: [], stations: [] };
  state.spatialHash = new SpatialHash(32);
  state.spatialHash.rebuild(state.entityList);
  primeCoreRows(state);
  state.player.tether = { active: false, targetId: null, attachmentId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' };

  const bus = createBus();
  const host = Object.create(input);
  host.init({
    state, bus,
    helpers: { raycastToPlane: (ndc, out) => { out.x = ndc.x * 400; out.z = -ndc.y * 400; return out; } },
  });

  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1; state.simTime += DT;
      host.update(DT, state);
    }
  };
  const key = (code, pressed, repeat = false) => dom.windowTarget.dispatch(
    pressed ? 'keydown' : 'keyup', { code, repeat, target: null },
  );
  return { dom, state, host, step, key };
}

test('holding the berth confirm through dock carries the consumed press and fences it on undock', () => {
  const f = makeFixture();
  try {
    const { state, host } = f;
    // The pilot holds Enter (the secondary berth key) and Space through the dock press.
    f.key('Enter', true);
    f.key('Space', true);
    f.step(2);
    assert.equal(host._keys.Enter, true, 'berth press is physically held');
    assert.equal(host._keys.Space, true);

    state.ui.docked = true;
    f.step(2);
    assert.equal(host._keys.Enter, false, 'flight hold ended');
    assert.equal(host._birthFenceKeys.Enter, true, 'flight side fences the carried press too');
    assert.equal(host._birthFenceKeys.Space, true);

    // Auto-repeat of the still-held keys while docked must not clear the fence or
    // queue a flight edge.
    f.key('Enter', true, true);
    f.key('Space', true, true);
    f.step(2);
    assert.equal(host._birthFenceKeys.Enter, true, 'repeat while docked is still the outgoing hold');
    assert.equal((host._keyEdgeQueue || []).length, 0, 'no flight edge from the carried press');
    assert.ok(!state.input.actions?.fire, 'no fire verb from the carried press');

    // Undock with the keys still held: repeats stay fenced; only the release clears;
    // a fresh press then works normally (exactly once per press).
    state.ui.docked = false;
    f.step();
    f.key('Enter', true, true);
    f.step();
    assert.equal(host._birthFenceKeys.Enter, true, 'held key stays fenced after undock');
    f.key('Enter', false);
    f.key('Space', false);
    f.step();
    assert.equal(host._keys.Enter, false, 'release ends the carried press');
    assert.equal(host._birthFenceKeys.Enter, undefined, 'release consumes the fence');
    f.key('Enter', true);
    f.step();
    assert.equal(host._keys.Enter, true, 'a fresh confirm press registers');
    f.key('Enter', false);
    f.step();
    assert.equal(host._keys.Enter, false);
  } finally { f.host.destroy(); f.dom.restore(); }
});

test('station confirm fence swallows the carried press and arms purchases on the next edge only', () => {
  const target = new FakeEventTarget();
  const ev = (props) => ({
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
    ...props,
  });
  const dispose = installCarriedConfirmFence(target, ['Enter', 'Space']);
  const fire = (type, props) => { const e = ev(props); target.dispatch(type, e); return e; };

  // Held through docking: auto-repeat Enter and the Space release (which would
  // natively click the first focused station button) are swallowed.
  assert.equal(fire('keydown', { code: 'Enter', repeat: true }).defaultPrevented, true,
    'carried Enter repeat cannot confirm');
  assert.equal(fire('keyup', { code: 'Space' }).defaultPrevented, true,
    'carried Space release cannot buy the first item');
  assert.equal(fire('keyup', { code: 'Enter' }).defaultPrevented, true,
    'carried Enter release is consumed too');

  // A fresh confirm edge passes: press and release both live.
  assert.ok(!fire('keydown', { code: 'Space', repeat: false }).defaultPrevented);
  assert.ok(!fire('keyup', { code: 'Space' }).defaultPrevented, 'fresh Space confirm activates');
  assert.ok(!fire('keydown', { code: 'Enter', repeat: false }).defaultPrevented);
  assert.ok(!fire('keyup', { code: 'Enter' }).defaultPrevented, 'fresh Enter confirm activates');

  // Codes never carried are untouched, and after the fence is spent a repeat of a
  // fresh hold is ordinary key repeat, not the dock press.
  assert.ok(!fire('keydown', { code: 'KeyE', repeat: true }).defaultPrevented);

  dispose();
  assert.ok(!fire('keydown', { code: 'Enter', repeat: true }).defaultPrevented,
    'guard removed on hide/dispose');
});

test('a confirm released before the station shows still confirms on its next press', () => {
  const target = new FakeEventTarget();
  const ev = (props) => ({
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
    ...props,
  });
  const dispose = installCarriedConfirmFence(target, ['Enter']);
  const fresh = ev({ code: 'Enter', repeat: false });
  target.dispatch('keydown', fresh);
  assert.ok(!fresh.defaultPrevented, 'non-repeat press after a lost release is a fresh edge');
  const rel = ev({ code: 'Enter' });
  target.dispatch('keyup', rel);
  assert.ok(!rel.defaultPrevented, 'and its release confirms normally');
  dispose();
});
