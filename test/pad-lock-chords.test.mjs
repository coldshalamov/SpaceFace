// Pad lock chords: the flick lock must spend LB so its release never opens a box, and
// LB+B must clear a lock while a Telekinesis cast is aiming (never a silent swallow: the
// clear edge and the scanner gate read one resolved decision). Driven through the REAL
// poller (createGamepad over a synthetic standard-mapping pad) and the REAL input host,
// then the sim's selection step — the same route a pad pilot takes.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { input } from '../src/systems/input.js';
import { tickSelection } from '../src/combat/targetSelect.js';

const BTN = { action: 2, cancel: 1, l1: 4 };

function makePad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
  return {
    id: 'pad-lock-chords synthetic pad', index: 0, connected: true, mapping: 'standard', timestamp: 1,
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
function makeRig(contacts) {
  const pad = makePad();
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [pad] }, configurable: true, writable: true,
  });
  const state = createGameState(29031);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [], dockInRange: false };
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 16, data: {} };
  state.player = { id: 1, targetId: null, targetKind: null, pilot: { nodes: ['conjurer_telekinesis'] },
    tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' } };
  const list = [player, ...contacts];
  state.entities = new Map(list.map((e) => [e.id, e]));
  state.entityList = list;
  state.input = state.input || {};
  // Keep the shipped idle-stick auto-acquire out: it would lock a hostile on its own
  // before any flick, which is a different behaviour from the one under test.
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

/** Hold LB and flick the right stick right: the hostile on the right locks. */
function flickLock(rig) {
  rig.step(); // rest sample: stick centred, pad acquired
  rig.step((pad) => press(pad, BTN.l1)); // LB held, stick still centred (the low sample)
  const edges = rig.step((pad) => { pad.axes = [0, 0, 0.95, 0]; }); // flick right
  assert.ok(edges.some((e) => e.kind === 'tab' && e.coneDeg === 40), 'the flick writes its cone tab edge');
  assert.equal(rig.state.player.targetId, 10, 'the flick locked the hostile');
}

test('releasing LB after a flick lock never opens a box; a plain LB tap still does; LB+X is the Plow', () => {
  const rig = makeRig([ship(10, 200, 0)]);
  try {
    flickLock(rig);

    // Stick back to centre, then let LB go: the release must stay quiet.
    rig.step((pad) => { pad.axes = [0, 0, 0, 0]; });
    rig.step((pad) => press(pad, BTN.l1, false));
    assert.equal(rig.gp.actions.telekinesis.pressed, false,
      'the flick spent LB, so its release is not a solo telekinesis tap');
    assert.ok(!(rig.state.input.telekinesisEdges || []).some((e) => e.kind === 'right' && e.pressed),
      'no box opens on the flick release');

    // A plain LB tap (no flick, no chord) still owns telekinesis on release.
    rig.step((pad) => press(pad, BTN.l1));
    assert.equal(rig.gp.actions.telekinesis.pressed, false, 'a plain LB press still waits for the release');
    rig.step((pad) => press(pad, BTN.l1, false));
    assert.equal(rig.gp.actions.telekinesis.pressed, true, 'a plain LB tap fires telekinesis on release');
    assert.ok((rig.state.input.telekinesisEdges || []).some((e) => e.kind === 'right' && e.pressed),
      'the box opens through the real input host');

    // LB+X is the Plow, and it spends LB: no box opens on the way in or out.
    rig.step((pad) => press(pad, BTN.l1));
    rig.step((pad) => press(pad, BTN.action));
    assert.equal(rig.gp.actions.rig.pressed, true, 'LB+X fires the Plow');
    assert.equal(rig.state.input.actions.toggleClearingCone, true,
      'the clearing wedge toggles on LB+X');
    rig.step((pad) => press(pad, BTN.action, false));
    rig.step((pad) => press(pad, BTN.l1, false));
    assert.equal(rig.gp.actions.telekinesis.pressed, false,
      'releasing LB after the chord never opens a box');
  } finally { rig.releaseAll(); }
});

test('LB+B during a Telekinesis aim clears the lock and does not ping the scanner', () => {
  const rig = makeRig([ship(10, 200, 0)]);
  try {
    flickLock(rig);

    // Let the sim say the cast is aiming (LB is still held from the flick).
    rig.step((pad) => { pad.axes = [0, 0, 0, 0]; });
    rig.state.player.telekinesis = { phase: 'aim' };

    const clearEdges = rig.step((pad) => press(pad, BTN.cancel)); // LB+B while aiming
    assert.ok(clearEdges.some((e) => e.kind === 'clear'),
      'the aiming LB+B writes the Backspace clear edge');
    assert.equal(rig.state.input.actions.scanPulse, false,
      'the clearing press never pings the scanner');
    assert.equal(rig.state.player.targetId, null, 'the lock is gone');
    assert.equal(rig.state.player.targetKind, null);
  } finally { rig.releaseAll(); }
});
