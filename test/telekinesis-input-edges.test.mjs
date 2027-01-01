// Right mouse is telekinesis: the input system turns raw mouse descriptors into ordered
// `state.input.telekinesisEdges` ({ kind, pressed, x, z }) and never into a Line edge.
import assert from 'node:assert/strict';
import test from 'node:test';

import { applyFlightKeyEvent, input } from '../src/systems/input.js';
import { flightMouseDownDescriptor } from '../src/core/inputCapture.js';
import { resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { swarmFlightActionAllowed, SWARM_HELP_ROWS } from '../src/data/swarmControls.js';
import { SLICES } from '../src/ui/contextWheel.js';

function makeState({ owned = true } = {}) {
  const state = createGameState(7);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [] };
  state.player = { id: 1, alive: true };
  state.entities = new Map([[1, {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
  }]]);
  state.run = owned ? { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 1 } : null;
  return state;
}

function makeHost(state) {
  const host = Object.create(input);
  host.init({ state, bus: { emit() {} }, helpers: {} });
  return host;
}

const down = (host, state, button, x = 640, y = 400) => host.ingestLaneDomEvent(
  flightMouseDownDescriptor({ button, timeStamp: 1000 }, null, { clientX: x, clientY: y }, state));
const up = (host, button) => host.ingestLaneDomEvent({ type: 'mouseup', button, timeStamp: 1100 });
const cursor = (host, x, z) => host.ingestLaneDomEvent({ type: 'cursorProjection', x, z });
const tick = (host, state) => { host.update(1 / 60, state); return state.input.telekinesisEdges.map((e) => ({ ...e })); };

test('right mouse when owned is telekinesis edges with the world cursor, never a Line edge', () => {
  const state = makeState();
  const host = makeHost(state);
  try {
    cursor(host, 10, 20);
    down(host, state, 2);
    cursor(host, 90, 70);
    up(host, 2);
    assert.equal(host._keyEdgeQueue?.length ?? 0, 0, 'no tether edge from the right button');
    const edges = tick(host, state);
    assert.deepEqual(edges.map((e) => [e.kind, e.pressed]), [['right', true], ['right', false]]);
    assert.deepEqual([edges[0].x, edges[0].z], [10, 20]);
    assert.deepEqual([edges[1].x, edges[1].z], [90, 70]);
    assert.deepEqual(tick(host, state), [], 'the array is reset every tick');
  } finally { host.destroy(); }
});

test('right mouse when telekinesis is not owned does nothing', () => {
  const state = makeState({ owned: false });
  const host = makeHost(state);
  try {
    down(host, state, 2);
    up(host, 2);
    assert.equal(host._keyEdgeQueue?.length ?? 0, 0);
    assert.deepEqual(tick(host, state), []);
  } finally { host.destroy(); }
});

test('left mouse while aiming is a direction edge and does not fire; otherwise it fires', () => {
  const state = makeState();
  const host = makeHost(state);
  try {
    down(host, state, 0);
    assert.deepEqual(host._keyEdgeQueue.map((e) => e.action), ['fire']);
    up(host, 0);
    state.player.telekinesis = { phase: 'aim' };
    host._keyEdgeQueue.length = 0;
    cursor(host, 5, 6);
    down(host, state, 0);
    assert.equal(host._keyEdgeQueue.length, 0, 'no fire edge while aiming');
    assert.equal(host._m0, false);
    cursor(host, 50, 60);
    up(host, 0);
    const edges = tick(host, state);
    assert.deepEqual(edges.map((e) => [e.kind, e.pressed, e.x, e.z]),
      [['left', true, 5, 6], ['left', false, 50, 60]]);
    state.player.telekinesis = { phase: 'idle' };
    down(host, state, 0);
    assert.deepEqual(host._keyEdgeQueue.map((e) => e.action), ['fire']);
  } finally { host.destroy(); }
});

test('a held left mouse stops reading as gun fire once aiming opens', () => {
  const state = makeState();
  const host = makeHost(state);
  try {
    down(host, state, 0);
    host.update(1 / 60, state);
    assert.equal(state.input.fire, true);
    state.player.telekinesis = { phase: 'aim' };
    host.update(1 / 60, state);
    assert.equal(state.input.fire, false);
  } finally { host.destroy(); }
});

test('Backspace while aiming is a cancel edge; outside aiming it is not', () => {
  const state = makeState();
  const host = makeHost(state);
  try {
    applyFlightKeyEvent(host, { code: 'Backspace', pressed: true });
    applyFlightKeyEvent(host, { code: 'Backspace', pressed: false });
    assert.deepEqual(tick(host, state), []);
    state.player.telekinesis = { phase: 'aim' };
    applyFlightKeyEvent(host, { code: 'Backspace', pressed: true });
    assert.deepEqual(tick(host, state).map((e) => e.kind), ['cancel']);
  } finally { host.destroy(); }
});

test('labels: the Line is F, telekinesis is RMB, Swarm admits telekinesis and drops bullet time', () => {
  const state = makeState();
  assert.equal(resolveActionLabel(state, 'tether'), 'F');
  assert.equal(resolveActionLabel(state, 'telekinesis'), 'RMB');
  state.settings.controls.bindings = { tether: ['KeyG'] };
  assert.equal(resolveActionLabel(state, 'tether'), 'G');
  assert.equal(swarmFlightActionAllowed(state, 'telekinesis'), true);
  assert.equal(swarmFlightActionAllowed(state, 'bulletTime'), false);
  assert.ok(!SLICES.some((s) => s.action === 'bulletTime'));
  const rows = SWARM_HELP_ROWS.filter((r) => /Rope|Telekinesis/.test(r[1]));
  assert.deepEqual(rows.map((r) => r[2]), ['telekinesis', 'tether', ['reelIn', 'reelOut']]);
});

test('reference-tape descriptors (type and button only) still produce the edges', () => {
  const state = makeState();
  const host = makeHost(state);
  try {
    cursor(host, 30, 40);
    host.ingestLaneDomEvent({ type: 'mousedown', button: 2 });
    cursor(host, 130, 140);
    host.ingestLaneDomEvent({ type: 'mouseup', button: 2 });
    host.ingestLaneDomEvent({ type: 'mousedown', button: 0 });
    host.ingestLaneDomEvent({ type: 'mouseup', button: 0 });
    // The box opens aim on this same step, so the left press behind it is the arrow (12-07 rule).
    assert.equal(host._keyEdgeQueue?.length ?? 0, 0, 'LMB behind a box on the same step is the arrow, not fire');
    const edges = tick(host, state);
    assert.deepEqual(edges.map((e) => [e.kind, e.pressed, e.x, e.z]),
      [['right', true, 30, 40], ['right', false, 130, 140], ['left', true, 130, 140], ['left', false, 130, 140]]);
    host.ingestLaneDomEvent({ type: 'mousedown', button: 0 });
    host.ingestLaneDomEvent({ type: 'mouseup', button: 0 });
    tick(host, state);
    assert.equal(state.input.fire, true, 'the first free tick consumes the press');
    tick(host, state);
    assert.equal(state.input.fire, false, 'the following tick consumes the release');
  } finally { host.destroy(); }
});

test('two boxes, a direction drag and a release between two slow ticks arrive in one tick, in order, none merged', () => {
  const state = makeState();
  const host = makeHost(state);
  try {
    state.player.telekinesis = { phase: 'aim' };
    const at = (x, z) => cursor(host, x, z);
    at(0, 0); down(host, state, 2); at(100, 100); up(host, 2);
    at(200, 0); down(host, state, 2); at(300, 90); up(host, 2);
    at(10, 10); down(host, state, 0); at(400, 10); up(host, 0);
    const edges = tick(host, state);
    assert.deepEqual(edges.map((e) => `${e.kind}:${e.pressed ? 'down' : 'up'}@${e.x},${e.z}`), [
      'right:down@0,0', 'right:up@100,100',
      'right:down@200,0', 'right:up@300,90',
      'left:down@10,10', 'left:up@400,10',
    ]);
    assert.equal(host._keyEdgeQueue?.length ?? 0, 0, 'no fire edge from the aiming left button');
    assert.deepEqual(tick(host, state), [], 'delivered once');
  } finally { host.destroy(); }
});

test('a box and the arrow on the same slow step: the left press after a pending right press is the arrow, not gun fire', () => {
  // At the 0.03x crawl one sim step spans about half a second of wall time, so a quick box then
  // arrow lands both drags before the sim publishes phase 'aim' (lane 1, 12-07).
  const state = makeState();
  const host = makeHost(state);
  try {
    state.player.telekinesis = { phase: 'idle', readyAt: 0 };
    const at = (x, z) => cursor(host, x, z);
    at(0, 0); down(host, state, 2); at(100, 100); up(host, 2);
    at(10, 10); down(host, state, 0); at(400, 10); up(host, 0);
    const edges = tick(host, state);
    assert.deepEqual(edges.map((e) => `${e.kind}:${e.pressed ? 'down' : 'up'}`),
      ['right:down', 'right:up', 'left:down', 'left:up'], 'the arrow rides the same step, after the box');
    assert.equal(host._keyEdgeQueue?.length ?? 0, 0, 'the arrow press does not fire the guns');
  } finally { host.destroy(); }
});

test('a left press after a right press the recharge will refuse still fires the guns', () => {
  const state = makeState();
  const host = makeHost(state);
  try {
    state.simTime = 5;
    state.player.telekinesis = { phase: 'idle', readyAt: 9 };
    down(host, state, 2); up(host, 2);
    down(host, state, 0);
    assert.deepEqual(host._keyEdgeQueue.map((e) => e.action), ['fire'], 'a recharging power leaves the guns alone');
    up(host, 0);
    tick(host, state);
    assert.equal(state.input.fire, true, 'the shot reaches the weapon owner on the first step');
    tick(host, state);
    assert.equal(state.input.fire, false, 'the shot does not repeat on release');
    down(host, state, 0);
    assert.deepEqual(host._keyEdgeQueue.map((e) => e.action).filter((a) => a === 'fire').length >= 1, true);
  } finally { host.destroy(); }
});

test('cancel owns the queued box, the next click owns the gun, and a new box can still take the click', () => {
  for (const live of [true, false]) {
    const state = makeState();
    const host = makeHost(state);
    const cancel = () => {
      applyFlightKeyEvent(host, { code: 'Backspace', pressed: true });
      applyFlightKeyEvent(host, { code: 'Backspace', pressed: false });
    };
    try {
      state.player.telekinesis = { phase: live ? 'aim' : 'idle', readyAt: 0 };
      if (!live) down(host, state, 2);
      cancel();
      up(host, 2);
      down(host, state, 0); up(host, 0);
      assert.deepEqual(tick(host, state).map(e => e.kind), live ? ['cancel'] : ['right', 'cancel']);
      assert.deepEqual(state.input.selectEdges, [], 'Backspace kept the selection');
      assert.equal(state.input.fire, true);
      tick(host, state);
      assert.equal(state.input.fire, false);
      state.player.telekinesis.phase = 'aim';
      cancel();
      down(host, state, 2);
      down(host, state, 0);
      assert.deepEqual(tick(host, state).map(e => e.kind), ['cancel', 'right', 'left']);
      assert.equal(state.input.fire, false, 'the new box owns this direction drag');
    } finally { host.destroy(); }
  }
});

test('an interrupted right drag cancels its box even before the first slow tick', () => {
  for (const flag of ['uiCommand', 'offCanvas', 'modalBlocked']) {
    for (const live of [true, false]) {
      const state = makeState();
      const host = makeHost(state);
      try {
        down(host, state, 2);
        if (live) {
          tick(host, state);
          state.player.telekinesis = { phase: 'aim', readyAt: 0 };
        }
        host.ingestLaneDomEvent({ type: 'mousedown', button: 0, [flag]: true });
        up(host, 0);
        up(host, 2);
        assert.deepEqual(tick(host, state).map(e => e.kind), live ? ['cancel'] : ['right', 'cancel'], flag);
        assert.equal(state.input.fire, false);
      } finally { host.destroy(); }
    }
  }
});

test('a finished drag survives a blur on this hull but never crosses a death or respawn', () => {
  for (const reason of ['window-blur', 'player-death', 'player-respawn']) {
    const state = makeState(), host = makeHost(state);
    try {
      cursor(host, 20, 40); down(host, state, 2);
      cursor(host, 120, 90); up(host, 2);
      down(host, state, 0);
      cursor(host, 240, 90); up(host, 0);
      applyFlightKeyEvent(host, { code: 'Tab', pressed: true });
      applyFlightKeyEvent(host, { code: 'Tab', pressed: false });
      host.releaseHeldControls(reason);
      const edges = tick(host, state);
      const sameHull = reason === 'window-blur';
      assert.deepEqual(edges.slice(0, 4).map(e => e.kind), sameHull ? ['right', 'right', 'left', 'left'] : []);
      assert.deepEqual(state.input.selectEdges.map(e => e.kind), sameHull ? ['tab'] : []);
      assert.equal(state.input.aimWorld.x, 240, 'the same scene still knows the cursor');
    } finally { host.destroy(); }
  }
});

function padHost(state, pressed = {}) {
  const host = makeHost(state);
  const actions = {};
  const names = ['telekinesis', 'fire', 'boost', 'brake', 'mine', 'countermeasure', 'massline', 'cargo'];
  for (const n of names) actions[n] = { held: false, pressed: false, released: false, value: 0 };
  host.gamepad = {
    axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0, l2: 0, r2: 0 },
    actions,
    isConnected() { return true; },
    tick() {},
  };
  return host;
}
const press = (host, name) => { host.gamepad.actions[name] = { held: true, pressed: true, released: false, value: 1 }; };
const hold = (host, name) => { host.gamepad.actions[name] = { held: true, pressed: false, released: false, value: 1 }; };
const lift = (host, name) => { host.gamepad.actions[name] = { held: false, pressed: false, released: true, value: 0 }; };

test('pad: one press opens a single 160 WU box at the reticle, RT throws along the aim, a second press cancels', () => {
  const state = makeState();
  const host = padHost(state);
  try {
    cursor(host, 300, 0);
    host.update(1 / 60, state);
    press(host, 'telekinesis');
    host.update(1 / 60, state);
    const ed = state.input.telekinesisEdges.map((e) => ({ ...e }));
    assert.deepEqual(ed.map((e) => [e.kind, e.pressed]), [['right', true], ['right', false]]);
    const w = Math.abs(ed[1].x - ed[0].x), h = Math.abs(ed[1].z - ed[0].z);
    assert.ok(Math.abs(w - 160) < 1e-6 && Math.abs(h - 160) < 1e-6, 'the reference 160 WU square');
    assert.deepEqual([(ed[0].x + ed[1].x) / 2, (ed[0].z + ed[1].z) / 2], [state.input.aimWorld.x, state.input.aimWorld.z], 'centred on the reticle');

    state.player.telekinesis = { phase: 'aim' };
    lift(host, 'telekinesis');
    press(host, 'fire');
    host.update(1 / 60, state);
    assert.deepEqual(state.input.telekinesisEdges.map((e) => [e.kind, e.pressed]), [['left', true]]);
    assert.equal(state.input.fire, false, 'RT does not shoot while aiming');
    hold(host, 'fire');
    host.update(1 / 60, state);
    lift(host, 'fire');
    host.update(1 / 60, state);
    const rel = state.input.telekinesisEdges[0];
    assert.deepEqual([rel.kind, rel.pressed], ['left', false]);
    assert.ok(Math.hypot(rel.x, rel.z) > 100, 'a point well past the tap edge, along the aim');

    press(host, 'telekinesis');
    host.update(1 / 60, state);
    assert.deepEqual(state.input.telekinesisEdges.map((e) => e.kind), ['cancel']);
  } finally { host.destroy(); }
});

test('pad: a held RT when the cast opens does not throw until pressed fresh', () => {
  const state = makeState();
  const host = padHost(state);
  try {
    state.input.aimWorld = { x: 300, z: 0 };
    state.player.telekinesis = { phase: 'aim' };
    press(host, 'fire');
    host.update(1 / 60, state);
    hold(host, 'fire');
    state.player.telekinesis = { phase: 'idle' };
    host.update(1 / 60, state);
    state.player.telekinesis = { phase: 'aim' };
    host.update(1 / 60, state);
    assert.deepEqual(state.input.telekinesisEdges, []);
  } finally { host.destroy(); }
});

test('pad telekinesis does nothing when the pilot does not own it', () => {
  const state = makeState({ owned: false });
  const host = padHost(state);
  try {
    state.input.aimWorld = { x: 300, z: 0 };
    press(host, 'telekinesis');
    host.update(1 / 60, state);
    assert.deepEqual(state.input.telekinesisEdges, []);
  } finally { host.destroy(); }
});


