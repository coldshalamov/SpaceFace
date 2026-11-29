import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createGamepad, GAMEPAD_LANE_TRANSITION_LIMIT } from '../src/systems/gamepad.js';

function frame(buttons = [], { x = 0, tick = 0, connected = true, captureMode = false } = {}) {
  return {
    captureMode,
    sampledAtMs: 1000 + tick,
    pads: connected ? [{
      id: 'standard', connected: true,
      axes: [x, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, index) => ({
        pressed: buttons.includes(index), value: buttons.includes(index) ? 1 : 0,
      })),
    }] : [],
  };
}

function fixture() {
  const state = createGameState(1);
  const events = [];
  const gamepad = createGamepad({ state, bus: { emit(name) { events.push(name); } } });
  const tick = () => gamepad.tick(1 / 60, state);
  gamepad.applyLaneFrame(frame());
  tick();
  return { gamepad, tick, events };
}

test('two worker samples before a due tick retain the ordered Line tap and its sampled identity', () => {
  const { gamepad, tick } = fixture();
  const tether = { attachmentId: 'att_000001', targetId: 7, targetGeneration: 2 };
  gamepad.applyLaneFrame(frame([6], { x: 0.6, tick: 1 }), tether);
  gamepad.applyLaneFrame(frame([], { x: 0.9, tick: 2 }), null);
  tick();
  assert.deepEqual(gamepad.takeLaneMasslineTransition(), { pressed: true, tetherAttachment: tether, sampledAtMs: 1001 });
  assert.deepEqual(gamepad.laneActionTransitions(), {
    edges: [{ action: 'massline', pressed: true, released: false }], tetherAttachment: tether, sampledAtMs: 1001,
  });
  assert.equal(gamepad.getAction('massline').held, false, 'held and axes come from the newest descriptor');
  assert.equal(gamepad.getLaneMasslineHeld(), true, 'the Line grammar receives the discrete press first');
  assert(gamepad.getAxis('leftX') > 0.8);
  tick();
  assert.deepEqual(gamepad.takeLaneMasslineTransition(), { pressed: false, tetherAttachment: null, sampledAtMs: 1002 });
  assert.equal(gamepad.getLaneMasslineHeld(), false);
  tick();
  assert.equal(gamepad.takeLaneMasslineTransition(), null);
});

test('power and chord transitions land in physical order with no sustained re-press', () => {
  const { gamepad, tick } = fixture();
  gamepad.applyLaneFrame(frame([3]));
  gamepad.applyLaneFrame(frame());
  gamepad.applyLaneFrame(frame([4]));
  gamepad.applyLaneFrame(frame([4, 1]));
  tick();
  assert.equal(gamepad.getAction('pull').pressed, true);
  assert.equal(gamepad.getAction('scanPulse').pressed, false);
  tick();
  assert.equal(gamepad.getAction('pull').released, true);
  tick();
  assert.equal(gamepad.getAction('tabPrev').pressed, true);
  assert.equal(gamepad.getAction('scanPulse').pressed, false);
  tick();
  assert.equal(gamepad.getAction('scanPulse').pressed, true);
  assert.equal(gamepad.getAction('bomb').pressed, false, 'chord key is consumed before its solo power');
  assert.equal(gamepad.getAction('scanPulse').held, true);
  tick();
  assert.equal(gamepad.getAction('scanPulse').pressed, false);
  assert.equal(gamepad.getAction('scanPulse').held, true);
});

test('disconnect, cancel, remap capture and overflow retire pending discrete transitions', () => {
  for (const interrupted of ['disconnect', 'cancel', 'capture', 'overflow']) {
    const { gamepad, tick, events } = fixture();
    gamepad.applyLaneFrame(frame([6, 3], { tick: 1 }));
    if (interrupted === 'disconnect') gamepad.applyLaneFrame(frame([], { connected: false }));
    if (interrupted === 'cancel') gamepad.cancelLaneTransitions();
    if (interrupted === 'capture') gamepad.applyLaneFrame(frame([], { captureMode: true }));
    if (interrupted === 'overflow') {
      let refused = 0;
      for (let i = 0; i < GAMEPAD_LANE_TRANSITION_LIMIT; i++) {
        if (gamepad.applyLaneFrame(frame(i % 2 ? [6] : [])) === false) refused++;
      }
      assert.equal(refused, 1, 'overflow reaches the flight input owner');
    }
    tick();
    assert.equal(gamepad.takeLaneMasslineTransition(), null, interrupted);
    assert.equal(gamepad.getLaneMasslineHeld(), false, interrupted);
    assert.equal(gamepad.getAction('pull').pressed, false, interrupted);
    tick();
    assert.equal(gamepad.getAction('massline').held, false, interrupted);
    if (interrupted === 'disconnect') assert(events.includes('gamepad:disconnected'));
  }
});
