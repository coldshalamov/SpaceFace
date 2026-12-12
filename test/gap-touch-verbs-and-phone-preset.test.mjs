import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { applyFirstRunGraphicsPreset } from '../src/core/graphicsProfileBootstrap.js';
import { MASSLINE2_FLAGS, PRODUCTION_FEATURES } from '../src/data/featureFlags.js';
import { createTouch } from '../src/systems/touch.js';
import { input } from '../src/systems/input.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { telekinesis } from '../src/systems/telekinesis.js';

test('first launch respects phone density and memory, hybrid PCs and authored profiles', () => {
  const gpu = { tier: 'discrete' };
  const pick = (s, gb, ratio, coarse = true, storage = null) =>
    applyFirstRunGraphicsPreset(s, gpu, storage, { maxTouchPoints: 4, deviceMemory: gb }, {
      innerWidth: 840, innerHeight: 390, devicePixelRatio: ratio, matchMedia: () => ({ matches: coarse }),
    });
  for (const [memory, ratio, coarse, expected] of [
    [4, 2, true, 'low'], [8, 3, true, 'low'], [undefined, 2, true, 'low'],
    [8, 2, true, 'medium'], [8, 2, false, 'high'],
  ]) {
    const state = createGameState(47);
    assert.equal(pick(state, memory, ratio, coarse), true);
    assert.equal(pick(state, 8, 1), false);
    assert.equal(state.settings.video.qualityPreset, expected);
  }
  assert.equal(pick(createGameState(47), 4, 3, true, { getItem: () => '{"version":1,"settings":{"video":{"bloom":false}}}' }), false);
});

function flight(t) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.run = { ruleset: 'swarm' };
  state.playerId = 1;
  state.tick = 10;
  state.player.alive = true;
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 400, z: 250 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 200, rot: 0, data: { combat: {}, weapons: [] } };
  const rock = { id: 2, type: 'asteroid', alive: true, pos: { x: 600, z: 200 }, vel: { x: 0, z: 0 },
    radius: 12, mass: 12, data: {} };
  state.entities = new Map([[1, player], [2, rock]]);
  state.entityList = [player, rock];
  const listeners = new Map();
  const win = { innerWidth: 1000, innerHeight: 500,
    addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
  const doc = { body: {}, documentElement: { dataset: {} }, querySelector: () => null };
  const helpers = {
    raycastToPlane: p => ({ x: (p.x + 1) * 500, z: (1 - p.y) * 250 }),
    worldToScreen: pos => ({ x: pos.x, y: pos.z }),
  };
  const bus = createBus();
  const host = Object.assign(Object.create(input), { state, bus, helpers, _keys: {}, _ndc: { x: 0, y: 0 },
    _screen: { x: 0, y: 0, active: false }, _m0: false, _m1: false });
  const touch = createTouch({ state, bus, helpers,
    mobileSeams: { win, doc, mountView: () => ({ root: {}, destroy() {} }) },
    sendTouchThrow: d => host.ingestLaneDomEvent(structuredClone(d)) });
  touch.setEnabled(true);
  t.after(() => touch.destroy());
  function finger(type, id, x, y, time) {
    listeners.get('pointer' + type)({ type: 'pointer' + type, pointerType: 'touch', pointerId: id,
      clientX: x, clientY: y, timeStamp: time, target: { closest: () => null } });
  }
  return { state, bus, helpers, rock, touch, finger, step: () => host.update(1 / 60, state) };
}

test('a faster flick on the held body queues a stronger impulse along the flick, capped at full launch', t => {
  const saved = { ...MASSLINE2_FLAGS };
  Object.assign(MASSLINE2_FLAGS, PRODUCTION_FEATURES.massline2);
  t.after(() => Object.assign(MASSLINE2_FLAGS, saved));
  const launch = elapsed => {
    const h = flight(t);
    h.state.player.tether = { active: true, targetId: h.rock.id, attachmentId: 4, phase: 'slack' };
    const cuts = [];
    const system = Object.create(masslineThrow);
    system.init({ ...h, registry: { get: name => name === 'actions'
      ? { kernel: { attachments: { cut: id => { cuts.push(id); return { ok: true }; } } } } : null } });
    t.after(() => system.destroy());
    h.finger('down', 1, 600, 200, 0);
    h.finger('up', 1, 720, 200, elapsed);
    h.step();
    system.update(1 / 60, h.state);
    assert.deepEqual(cuts, [4]);
    const [kick] = consumePhysicsCommand(h.rock).impulses;
    assert.ok(kick.x > 0 && Math.abs(kick.z) < 1e-5);
    return kick.x / h.rock.mass;
  };
  const fast = launch(100);
  assert.ok(launch(250) < fast);
  assert.equal(launch(40), fast);
});

test('two gun-side fingers place one real telekinesis box, cancellation leaves no pending press', t => {
  const h = flight(t);
  const tk = Object.create(telekinesis);
  tk.init(h);
  t.after(() => tk.destroy());
  for (const end of ['cancel', 'up']) {
    h.finger('down', 1, 500, 125, 0);
    h.finger('down', 2, 540, 150, 10);
    h.finger('move', 2, 750, 375, 80);
    assert.ok(h.touch.mobile.model.box);
    h.finger(end, 2, 750, 375, 100);
    h.finger('up', 1, 500, 125, 105);
    assert.equal(h.touch.mobile.model.box, null);
    h.step();
    tk.update(1 / 60, h.state);
    assert.equal(h.state.input.selectEdges.length, 0);
    assert.equal(h.state.player.telekinesis.phase, end === 'up' ? 'aim' : 'idle');
    h.state.tick++;
  }
  assert.deepEqual(h.state.player.telekinesis.boxes, [{ x0: 500, z0: 125, x1: 750, z1: 375 }]);
});

test('reset and relatch both reject an old finger release', t => {
  const saved = { ...MASSLINE2_FLAGS };
  Object.assign(MASSLINE2_FLAGS, PRODUCTION_FEATURES.massline2);
  t.after(() => Object.assign(MASSLINE2_FLAGS, saved));
  const h = flight(t);
  h.state.player.tether = { active: true, targetId: h.rock.id, attachmentId: 4, phase: 'slack' };
  for (const reset of [() => h.touch.mobile.model.reset(), () => { h.state.player.tether.attachmentId++; }]) {
    h.finger('down', 1, 600, 200, 0);
    reset();
    h.finger('up', 1, 720, 200, 100);
    h.step();
    assert.equal(h.state.input.actions.touchThrow, undefined);
  }
});
