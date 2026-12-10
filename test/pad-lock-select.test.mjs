// Pad lock/select: while LB is held, a fast right-stick flick locks the hostile in that
// direction (a cone pick at the stick aim point, same select edge as Tab); LB+B with a lock
// held clears it instead of pinging the scanner, and with no lock it still pings. Driven
// through the REAL poller (createGamepad over a synthetic standard-mapping pad) and the REAL
// input host, then the sim's selection step — the same route a pad pilot takes.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createGamepad, gamepadButtonLabels, GAMEPAD_DEFAULT_BINDINGS } from '../src/systems/gamepad.js';
import { input } from '../src/systems/input.js';
import { selectNext, tickSelection } from '../src/combat/targetSelect.js';
import { CONTROL_PROMPTS } from '../src/ui/controlPrompts.js';

const BTN = { cancel: 1, l1: 4, r3: 11 };

function makePad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
  return {
    id: 'pad-lock-select synthetic pad', index: 0, connected: true, mapping: 'standard', timestamp: 1,
    axes: [0, 0, 0, 0], buttons,
    vibrationActuator: { playEffect() { return Promise.resolve('complete'); }, reset() {} },
  };
}
function press(pad, index, down = true) {
  pad.buttons[index] = { pressed: !!down, value: down ? 1 : 0, touched: !!down };
  pad.timestamp += 1;
}
function ship(id, x, z, team = 1) {
  return { id, type: 'ship', team, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 12, mass: 500,
    data: { ai: { archetype: 'pirate' }, combat: {} } };
}
function makeWorld(contacts) {
  const state = createGameState(29029);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [], dockInRange: false };
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 16, data: {} };
  state.player = { id: 1, targetId: null, targetKind: null,
    tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' } };
  const list = [player, ...contacts];
  state.entities = new Map(list.map((e) => [e.id, e]));
  state.entityList = list;
  state.input = state.input || {};
  return state;
}
function makeRig(contacts) {
  const pad = makePad();
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [pad] }, configurable: true, writable: true,
  });
  const state = makeWorld(contacts);
  // Keep the shipped idle-stick auto-acquire out of these tests: it would lock a hostile on
  // its own before any flick, which is a different behaviour from the one under test.
  state.input.targetAssistDisabled = true;
  const gp = createGamepad({ bus: createBus(), state });
  const host = Object.create(input);
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._m2 = false;
  host.helpers = { raycastToPlane: () => ({ x: 0, z: 0 }) };
  host.bus = { emit() {} };
  host.gamepad = gp;
  host.touch = null;
  host.state = state;
  let releaseAll = () => {};
  for (const idx of Object.values(BTN)) releaseAll = ((prev) => () => { press(pad, idx, false); prev(); })(releaseAll);
  /** One sim tick: mutate the pad, run the real input host (which polls the pad), then the
   *  sim's selection step on this tick's edges. Returns copies of this tick's edges. */
  const step = (mutate) => {
    if (mutate) mutate(pad);
    state.tick += 1;
    state.simTime = (Number(state.simTime) || 0) + 1 / 60;
    host.update(1 / 60, state);
    const edges = (state.input.selectEdges || []).map((e) => ({ ...e }));
    tickSelection(state);
    return edges;
  };
  return { pad, state, gp, host, step, releaseAll };
}

test('LB + right-stick flick right locks the hostile on the right, not the nearer one on the left', () => {
  const { state, step, releaseAll } = makeRig([ship(10, 200, 0), ship(11, -100, 0)]);
  try {
    step(); // rest sample: stick centred, pad acquired
    step((pad) => press(pad, BTN.l1)); // LB held, stick still centred (the low sample)
    const edges = step((pad) => { pad.axes = [0, 0, 0.95, 0]; }); // flick right
    const flick = edges.find((e) => e.kind === 'tab' && e.coneDeg === 40);
    assert.ok(flick, 'a cone tab edge lands this tick');
    assert.deepEqual([flick.x, flick.z], [300, 0], 'the flick pointer is player + aim direction x 300');
    assert.equal(state.player.targetId, 10, 'the right-hand hostile locks');
    assert.equal(state.player.targetKind, 'hostile');
  } finally { releaseAll(); }
});

test('a flick with no hostile in the cone falls back to the nearest-the-point pick', () => {
  const s = makeWorld([ship(10, -200, 0), ship(11, 0, -200)]);
  // Pointer dead ahead (+x); both hostiles are ~90 degrees off. Fallback = nearest to (300,0):
  // id 11 at (0,-200) is ~361 away, id 10 ~500.
  const pick = selectNext(s, 'hostile', { x: 300, z: 0 }, null, 40);
  assert.equal(pick.id, 11, 'fallback still locks, nearest the aim point');
});

test('the cone narrows the fresh pick; without coneDeg the mouse nearest-the-pointer pick is unchanged', () => {
  const s = makeWorld([ship(10, 500, 0), ship(11, 280, 150)]);
  // id 11 is nearer the pointer point (300,0) but bears ~28 degrees off +x, outside a 40-degree
  // cone (+/-20); id 10 bears dead ahead.
  assert.equal(selectNext(s, 'hostile', { x: 300, z: 0 }, null).id, 11, 'no cone: nearest the pointer');
  assert.equal(selectNext(s, 'hostile', { x: 300, z: 0 }, null, 40).id, 10, 'cone: the body inside 20 degrees');

  const mouse = makeWorld([ship(10, 100, 0), ship(11, 200, 0), ship(12, 300, 0)]);
  assert.equal(selectNext(mouse, 'hostile', { x: 210, z: 0 }, null).id, 11,
    'mouse Tab result is the hand-computed nearest-the-pointer pick');
});

test('a slow stick rise never flicks, and a flick without LB held never flicks', () => {
  const slow = makeRig([ship(10, 200, 0)]);
  try {
    slow.step((pad) => { press(pad, BTN.l1); pad.axes = [0, 0, 0.5, 0]; });
    for (let i = 0; i < 8; i++) slow.step();
    const edges = slow.step((pad) => { pad.axes = [0, 0, 0.95, 0]; });
    assert.equal(edges.some((e) => e.coneDeg === 40), false, 'no low sample within 7 ticks: no flick');
    assert.equal(slow.state.player.targetId, null);
  } finally { slow.releaseAll(); }

  const noLb = makeRig([ship(10, 200, 0)]);
  try {
    noLb.step();
    const edges = noLb.step((pad) => { pad.axes = [0, 0, 0.95, 0]; });
    assert.equal(edges.some((e) => e.coneDeg === 40), false, 'no LB held: no flick');
    assert.equal(noLb.state.player.targetId, null);
  } finally { noLb.releaseAll(); }
});

test('LB+B with a lock held clears the lock and does not ping; with no lock it pings and writes no clear', () => {
  const rig = makeRig([ship(10, 200, 0)]);
  try {
    rig.step();
    rig.step((pad) => press(pad, BTN.l1));
    rig.step((pad) => { pad.axes = [0, 0, 0.95, 0]; });
    assert.equal(rig.state.player.targetId, 10, 'flick locked it');

    const clearEdges = rig.step((pad) => { pad.axes = [0, 0, 0, 0]; press(pad, BTN.cancel); });
    assert.ok(clearEdges.some((e) => e.kind === 'clear'), 'the clearing press writes the Backspace clear edge');
    assert.equal(rig.state.input.actions.scanPulse, false, 'the clearing press does not ping the scanner');
    assert.equal(rig.state.player.targetId, null, 'the lock is gone');
    assert.equal(rig.state.player.targetKind, null);
  } finally { rig.releaseAll(); }

  const free = makeRig([ship(10, 200, 0)]);
  try {
    free.step();
    const edges = free.step((pad) => { press(pad, BTN.l1); press(pad, BTN.cancel); });
    assert.equal(edges.some((e) => e.kind === 'clear'), false, 'no lock held: no clear edge');
    assert.equal(free.state.input.actions.scanPulse, true, 'no lock held: LB+B still pings the scanner');
    assert.equal(free.state.player.targetId, null);
  } finally { free.releaseAll(); }
});

test('the poller exposes the raw LB-held query the flick gate reads', () => {
  const rig = makeRig([ship(10, 200, 0)]);
  try {
    rig.step();
    assert.equal(rig.gp.modifierHeld('l1'), false);
    rig.step((pad) => press(pad, BTN.l1));
    assert.equal(rig.gp.modifierHeld('l1'), true, 'LB down reads held on the newest sample');
    rig.step((pad) => press(pad, BTN.l1, false));
    assert.equal(rig.gp.modifierHeld('l1'), false);
  } finally { rig.releaseAll(); }
});

test('pad device labels name both new inputs, in glyphs and in the flight hint', () => {
  assert.deepEqual(gamepadButtonLabels('scanPulse', GAMEPAD_DEFAULT_BINDINGS), ['LB + B'],
    'the release chord prints its pad glyphs');
  assert.deepEqual(gamepadButtonLabels('cycleTarget', GAMEPAD_DEFAULT_BINDINGS), ['LB + R3']);
  for (const line of [CONTROL_PROMPTS.gamepad.flight, CONTROL_PROMPTS.gamepad.combat]) {
    assert.ok(line.includes('LB + flick right stick lock enemy'), 'hint teaches the flick lock');
    assert.ok(line.includes('LB + B release lock'), 'hint teaches the release');
  }
});
