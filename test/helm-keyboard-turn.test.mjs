// W1-KEYBOARD-TURN: a keyboard-only pilot can steer in Helm Assist (a Settings pick; the default is Pilot since owner 12-11).
// The Left/Right arrows always turn the nose (also under thrust), A/D strafe, the keyboard owns
// the nose while a yaw key is held, and a >4 px mouse move after release hands it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { input } from '../src/systems/input.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { activeScheme, resolveActionCodes, resolveActionLabel } from '../src/data/inputBindingLabels.js';

const DT = 1 / 60;

function makeHelm() {
  const state = createGameState(1325);
  state.settings.gameplay.controlScheme = 'helm-assist';
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.run = { kind: 'adventure', phase: 'active' };
  state.playerId = 1;
  // The cursor sits 90 degrees off the nose, so cursor-follow would command a hard turn.
  state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 });
  state.player = state.entities.get(1);
  const host = Object.create(input);
  host.init({ state, bus: createBus() });
  const send = (code, pressed = true) => host.ingestLaneDomEvent({
    type: pressed ? 'keydown' : 'keyup', code, pressed,
  });
  const mouse = (x, y) => host.ingestLaneDomEvent({ type: 'mousemove', clientX: x, clientY: y, movementX: 1 });
  host.ingestLaneDomEvent({ type: 'viewport', width: 640, height: 480 });
  mouse(320, 240);
  host.ingestLaneDomEvent({ type: 'cursorProjection', x: 0, z: 200 });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) { state.tick += 1; state.simTime += DT; host.update(DT, state); }
  };
  return { state, host, send, mouse, tick, flight: state.input };
}

test('helm-assist, when picked, prints arrows for Steer left/right', () => {
  const { state } = makeHelm();
  assert.equal(activeScheme(state), 'helm-assist');
  assert.deepEqual(resolveActionCodes(state, 'yawLeft'), ['ArrowLeft']);
  assert.deepEqual(resolveActionCodes(state, 'yawRight'), ['ArrowRight']);
  assert.deepEqual(resolveActionCodes(state, 'strafeLeft'), ['KeyA']);
  assert.deepEqual(resolveActionCodes(state, 'strafeRight'), ['KeyD']);
  assert.equal(resolveActionLabel(state, 'yawLeft'), '←');
  assert.equal(resolveActionLabel(state, 'yawRight'), '→');
});

test('helm-assist: holding an arrow for a second turns the nose with and without thrust', () => {
  for (const [code, sign] of [['ArrowLeft', -1], ['ArrowRight', 1]]) {
    for (const thrust of [false, true]) {
      const { send, tick, flight } = makeHelm();
      if (thrust) send('KeyW');
      send(code);
      for (let i = 0; i < 60; i++) {
        tick();
        assert.equal(flight.turnIntent, sign, `${code} thrust=${thrust}: nonzero hand turn on tick ${i}`);
        assert.equal(flight.turnIntentFromAim, false, 'the keyboard, not the cursor, owns the nose');
        assert.equal(flight.moveX, 0, 'an arrow never strafes');
      }
    }
  }
});

test('helm-assist: A and D strafe and do not turn the ship by hand', () => {
  for (const [code, sign] of [['KeyA', -1], ['KeyD', 1]]) {
    for (const thrust of [false, true]) {
      const { send, tick, flight } = makeHelm();
      if (thrust) send('KeyW');
      send(code);
      tick(30);
      assert.equal(flight.moveX, sign, `${code} strafes`);
      assert.equal(flight.turnIntentFromAim, true, `${code} leaves the nose on the cursor`);
    }
  }
});

test('helm-assist: after release the nose stays put until the mouse moves more than 4 px', () => {
  const { send, mouse, tick, flight } = makeHelm();
  tick();
  assert.equal(flight.turnIntentFromAim, true, 'the cursor steers before any key');
  assert.ok(Math.abs(flight.turnIntent) > 0.5, 'the cursor is far off the nose');
  send('ArrowLeft');
  tick(10);
  assert.equal(flight.turnIntent, -1);
  send('ArrowLeft', false);
  tick(10);
  assert.equal(flight.turnIntent, 0, 'released: nose is not yanked back to the cursor');
  assert.equal(flight.turnIntentFromAim, false);
  mouse(323, 242); // 3.6 px
  tick();
  assert.equal(flight.turnIntentFromAim, false, 'a 4 px wobble is not a hand-back');
  mouse(330, 240); // 10 px from the release point
  tick();
  assert.equal(flight.turnIntentFromAim, true, 'a 10 px move hands the nose back to the cursor');
  assert.ok(Math.abs(flight.turnIntent) > 0.5);
  tick(5);
  assert.equal(flight.turnIntentFromAim, true, 'and the cursor keeps it');
});

test('helm-assist: on an attached Line, W plus A or D is the orbit chord (no arrows needed)', () => {
  // W-1 review: the swing must survive for a mouse + WASD pilot. Forward plus a side key on an
  // attached Line turns the swing; A/D strafe again the moment the Line is off or W is released.
  for (const [code, sign] of [['KeyA', -1], ['KeyD', 1]]) {
    const { state, send, tick, flight } = makeHelm();
    state.player.tether = { active: true, targetId: 2 };
    send('KeyW');
    send(code);
    tick(10);
    assert.equal(flight.moveX, 0, `W+${code} on a Line does not strafe`);
    assert.equal(flight.turnIntent, sign, `W+${code} on a Line turns the swing`);
    send('KeyW', false);
    tick(2);
    assert.equal(flight.moveX, sign, `${code} without W strafes again`);
    assert.equal(flight.turnIntentFromAim, true, 'the swing chord does not latch the nose: the cursor takes it back on release');
  }
});

test('owner 12-11: the default scheme is Pilot, so the pointer never steers the ship', () => {
  const state = createGameState(1325);
  assert.equal(activeScheme(state), 'pilot');
});

test('owner 12-11: a stored profile on the old Helm Assist default flies Pilot; a later explicit pick sticks', async () => {
  const { mergeProfileSettings } = await import('../src/core/graphicsProfileBootstrap.js');
  const base = createGameState(7).settings;
  const old = mergeProfileSettings(base, { gameplay: { controlScheme: 'helm-assist', controlSchemeV2: true } });
  assert.equal(old.gameplay.controlScheme, 'pilot');
  const picked = mergeProfileSettings(base, { gameplay: { controlScheme: 'helm-assist', controlSchemeV2: true, controlSchemeV3: true } });
  assert.equal(picked.gameplay.controlScheme, 'helm-assist');
});
