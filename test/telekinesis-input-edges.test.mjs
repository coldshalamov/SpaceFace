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
  const rows = SWARM_HELP_ROWS.filter((r) => /Line|Telekinesis/.test(r[1]));
  assert.deepEqual(rows.map((r) => r[2]), ['telekinesis', 'tether']);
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
    assert.deepEqual(host._keyEdgeQueue.map((e) => e.action), ['fire'], 'LMB still replays as fire when not aiming');
    const edges = tick(host, state);
    assert.deepEqual(edges.map((e) => [e.kind, e.pressed, e.x, e.z]),
      [['right', true, 30, 40], ['right', false, 130, 140]]);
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
