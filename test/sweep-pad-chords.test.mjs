// SWEEP-PAD-CHORDS — the controller shift layer, end to end.
//
// D-FH2-SWEEP-B1 Job 4: a pad pilot's LB+R3 / LB+L3 must reach the same target and object pick
// the keyboard's Tab / Shift-Tab reach in flight, combat and a Swarm run. And an LB chord must
// never also toggle the Plow: the Plow's solo edge waits for the LB release, and fires there
// only when no chord key was pressed under the held bumper.
//
// Everything below runs the REAL poller (createGamepad) and the REAL input host, so the proof is
// the edge state.input receives, not an allowlist string. Mirrors the harness in
// test/controller-1-pad-show-route.test.mjs.
//
// Run: node --test test/sweep-pad-chords.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { input } from '../src/systems/input.js';
import {
  contextActionAllowed,
  inputContextFor,
} from '../src/data/inputContexts.js';

const BTN = {
  accept: 0, cancel: 1, action: 2, alt: 3, l1: 4, r1: 5, l2: 6, r2: 7,
  view: 8, menu: 9, l3: 10, r3: 11, dUp: 12, dDown: 13, dLeft: 14, dRight: 15, home: 16,
};

function makePad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
  return {
    id: 'SWEEP-PAD-CHORDS synthetic pad', index: 0, connected: true, mapping: 'standard', timestamp: 1,
    axes: [0, 0, 0, 0], buttons,
    vibrationActuator: { playEffect() { return Promise.resolve('complete'); }, reset() {} },
  };
}

function installPad(pad) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [pad] }, configurable: true, writable: true,
  });
}

function press(pad, index, down = true) {
  pad.buttons[index] = { pressed: !!down, value: down ? 1 : 0, touched: !!down };
  pad.timestamp += 1;
}

function makeState() {
  const state = createGameState(7101);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [], dockInRange: false };
  state.player = {
    id: 1, targetId: null,
    tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' },
  };
  state.entities = new Map([[1, {
    id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
  }]]);
  return state;
}

/** The ordinary state a player is in for each context the target chords must work in. */
function contextState(context) {
  const state = makeState();
  if (context === 'combat') {
    // A live hostile under the reticle makes isCombatContext true.
    state.player.targetId = 2;
    state.entities.set(2, {
      id: 2, type: 'ship', alive: true, team: 1,
      pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    });
  } else if (context === 'swarm') {
    state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  }
  return state;
}

function makeHost(gp, state) {
  const host = Object.create(input);
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._m2 = false;
  host.helpers = { raycastToPlane: () => ({ x: 0, z: 0 }) };
  host.bus = { emit() {} };
  host.gamepad = gp;
  host.touch = null;
  // The live host's init sets this; _padEdge reads it for the context allowlist.
  host.state = state;
  return host;
}

/** One pad gesture, sampled into the real poller and merged by the real input host. */
function withPad(setup, run, state = makeState()) {
  const pad = makePad();
  installPad(pad);
  const gp = createGamepad({ bus: createBus(), state });
  const host = makeHost(gp, state);
  try {
    gp.tick(1 / 60, state);
    setup(pad, gp, state);
    state.tick += 1;
    // The input host ticks the poller itself; ticking here first would consume the press edge.
    host.update(1 / 60, state);
    return run(state, gp, host, pad);
  } finally {
    for (const index of Object.values(BTN)) press(pad, index, false);
  }
}

function selectKindsFor(context, button) {
  return withPad(
    (pad) => { press(pad, BTN.l1); press(pad, BTN[button]); },
    (state) => (state.input.selectEdges || []).map((edge) => edge.kind),
    contextState(context),
  );
}

test('flight: LB+R3 and LB+L3 push the pad Tab / Shift-Tab select edges', () => {
  const st = contextState('flight');
  assert.equal(inputContextFor(st), 'flight');
  assert.equal(contextActionAllowed(st, 'cycleTarget'), true, 'flight admits LB+R3');
  assert.equal(contextActionAllowed(st, 'cycleObject'), true, 'flight admits LB+L3');
  assert.deepEqual(selectKindsFor('flight', 'r3'), ['tab'], 'LB+R3 picks the next hostile');
  assert.deepEqual(selectKindsFor('flight', 'l3'), ['shiftTab'], 'LB+L3 picks the next object');
});

test('combat: LB+R3 and LB+L3 keep the target picks while a hostile is live', () => {
  const st = contextState('combat');
  assert.equal(inputContextFor(st), 'combat', 'a targeted hostile is the fight context');
  assert.equal(contextActionAllowed(st, 'cycleTarget'), true, 'the fight admits LB+R3');
  assert.equal(contextActionAllowed(st, 'cycleObject'), true, 'the fight admits LB+L3');
  assert.deepEqual(selectKindsFor('combat', 'r3'), ['tab'], 'LB+R3 picks the next hostile in a fight');
  assert.deepEqual(selectKindsFor('combat', 'l3'), ['shiftTab'], 'LB+L3 picks the next object in a fight');
});

test('swarm: LB+R3 and LB+L3 push the same select edges inside a run', () => {
  const st = contextState('swarm');
  assert.equal(inputContextFor(st), 'swarm', 'a live survival run is the Swarm context');
  assert.equal(contextActionAllowed(st, 'cycleTarget'), true, 'the run admits LB+R3');
  assert.equal(contextActionAllowed(st, 'cycleObject'), true, 'the run admits LB+L3');
  assert.deepEqual(selectKindsFor('swarm', 'r3'), ['tab'], 'LB+R3 picks the next hostile in a run');
  assert.deepEqual(selectKindsFor('swarm', 'l3'), ['shiftTab'], 'LB+L3 picks the next object in a run');
});

test('an LB chord fires neither the Plow nor telekinesis; LB+X toggles the Plow, plain LB casts telekinesis on release', () => {
  // e6af90fd7d moved the Plow from plain LB to LB+X and gave LB alone to telekinesis
  // (deferred solo: fires on release unless a chord spent the bumper). LB+R3 and LB+L3
  // each claim the bumper for the chord: neither the Plow nor telekinesis may fire.
  for (const [button, kind] of [['r3', 'tab'], ['l3', 'shiftTab']]) {
    withPad((pad) => press(pad, BTN.l1), (state, gp, host, pad) => {
      assert.equal(gp.actions.rig.held, false, `${button}: plain LB no longer holds the Plow`);
      assert.equal(gp.actions.telekinesis.held, true, `${button}: LB holds telekinesis, deferred`);
      assert.equal(gp.actions.telekinesis.pressed, false, `${button}: the telekinesis edge waits for the release`);
      assert.notEqual(state.input.actions.toggleClearingCone, true,
        `${button}: the LB press does not toggle the Plow`);

      press(pad, BTN[button]);
      state.tick += 1; host.update(1 / 60, state);
      assert.deepEqual((state.input.selectEdges || []).map((edge) => edge.kind), [kind],
        `${button}: the chord fires its select edge`);
      assert.equal(gp.actions.rig.pressed, false, `${button}: the chord does not arm the Plow`);
      assert.equal(gp.actions.telekinesis.pressed, false, `${button}: the chord does not cast telekinesis`);
      assert.notEqual(state.input.actions.toggleClearingCone, true,
        `${button}: the chord never toggles the Plow`);

      press(pad, BTN[button], false);
      press(pad, BTN.l1, false);
      state.tick += 1; host.update(1 / 60, state);
      assert.equal(gp.actions.telekinesis.held, false, `${button}: the deferred telekinesis hold ends`);
      assert.equal(gp.actions.telekinesis.pressed, false,
        `${button}: releasing LB after a chord never casts telekinesis`);
      assert.equal(gp.actions.rig.pressed, false,
        `${button}: releasing LB after a chord never fires the Plow`);
      assert.notEqual(state.input.actions.toggleClearingCone, true,
        `${button}: no Plow toggle after the chord`);
    });
  }

  // A plain LB tap casts telekinesis on release — and never the Plow.
  withPad((pad) => press(pad, BTN.l1), (state, gp, host, pad) => {
    assert.equal(gp.actions.telekinesis.pressed, false, 'a plain LB press still waits');
    assert.notEqual(state.input.actions.toggleClearingCone, true,
      'a plain LB press does not toggle the Plow');
    press(pad, BTN.l1, false);
    state.tick += 1; host.update(1 / 60, state);
    assert.equal(gp.actions.telekinesis.pressed, true, 'a plain LB tap casts telekinesis on release');
    assert.equal(gp.actions.rig.pressed, false, 'a plain LB tap never fires the Plow');
    assert.notEqual(state.input.actions.toggleClearingCone, true,
      'the clearing wedge does not toggle on a plain LB tap');
  });

  // The Plow's seat is LB+X now: the chord toggles it.
  withPad((pad) => { press(pad, BTN.l1); press(pad, BTN.action); }, (state, gp) => {
    assert.equal(gp.actions.rig.pressed, true, 'LB+X presses the Plow');
    assert.equal(state.input.actions.toggleClearingCone, true,
      'the clearing wedge toggles on LB+X');
  });
});
