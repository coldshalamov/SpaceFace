// Owner 2026-12-11: pointer steering is DELETED, not just re-defaulted. The old
// 'helm-assist' scheme (the nose chased the cursor) no longer exists: a stored profile or
// save still naming it resolves to Pilot everywhere, and the mouse can never yaw the ship.
// These tests pin that rule through the live input tick (cursor parked 90° off the nose).
import test from 'node:test';
import assert from 'node:assert/strict';
import { input } from '../src/systems/input.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { activeScheme, resolveActionCodes } from '../src/data/inputBindingLabels.js';

const DT = 1 / 60;

function makeFlight(scheme) {
  const state = createGameState(1325);
  if (scheme) state.settings.gameplay.controlScheme = scheme;
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.run = { kind: 'adventure', phase: 'active' };
  state.playerId = 1;
  // The cursor sits 90 degrees off the nose, so any pointer steering would command a hard turn.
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

test('a stored helm-assist value resolves to Pilot: A/D yaw, never strafe-then-cursor', () => {
  const { state } = makeFlight('helm-assist');
  assert.equal(activeScheme(state), 'pilot');
  assert.deepEqual(resolveActionCodes(state, 'yawLeft'), ['KeyA', 'ArrowLeft']);
  assert.deepEqual(resolveActionCodes(state, 'yawRight'), ['KeyD', 'ArrowRight']);
});

test('the pointer never steers: cursor parked off the nose, mouse moving, no keys — no turn', () => {
  for (const scheme of ['helm-assist', 'pilot', 'classic', undefined]) {
    const { mouse, tick, flight } = makeFlight(scheme);
    tick(30);
    assert.equal(flight.turnIntent, 0, `scheme=${scheme}: the ship does not turn toward the cursor`);
    assert.equal(flight.turnIntentFromAim, false, `scheme=${scheme}: no aim-derived turn`);
    mouse(420, 300);
    tick(30);
    assert.equal(flight.turnIntent, 0, `scheme=${scheme}: moving the mouse still does not steer`);
    assert.equal(flight.turnIntentFromAim, false);
  }
});

test('Pilot: A/D yaw the nose with and without thrust', () => {
  for (const [code, sign] of [['KeyA', -1], ['KeyD', 1]]) {
    for (const thrust of [false, true]) {
      const { send, tick, flight } = makeFlight('helm-assist');
      if (thrust) send('KeyW');
      send(code);
      tick(30);
      assert.equal(flight.turnIntent, sign, `${code} thrust=${thrust}: hand yaw`);
      assert.equal(flight.turnIntentFromAim, false, 'the keyboard owns the nose');
    }
  }
});

test('owner 12-11: the default scheme is Pilot', () => {
  const state = createGameState(1325);
  assert.equal(activeScheme(state), 'pilot');
});

test('owner 12-11: a stored Helm profile flies Pilot whatever flags it carries; no pick resurrects it', async () => {
  const { mergeProfileSettings } = await import('../src/core/graphicsProfileBootstrap.js');
  const base = createGameState(7).settings;
  for (const stored of [
    { gameplay: { controlScheme: 'helm-assist', controlSchemeV2: true } },
    { gameplay: { controlScheme: 'helm-assist', controlSchemeV2: true, controlSchemeV3: true } },
  ]) {
    const merged = mergeProfileSettings(base, stored);
    assert.equal(merged.gameplay.controlScheme, 'pilot', 'Helm is deleted: every stored value reads as Pilot');
  }
});
