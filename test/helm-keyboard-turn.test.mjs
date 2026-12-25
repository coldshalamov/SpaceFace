// Owner 2026-12-11 13:08Z, playing: "the ship is flying at my pointer, I've never asked for the
// pointer to be a flight direction mechanism". Pointer steering is DELETED, not just re-defaulted. The old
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

// ---- The live worker host (createSimHost, what wholeSimBrowserWorker runs), fed the wire
// descriptors main sends: real mousemove + cursorProjection, real keydown/keyup, real pad frames.
// These read the HULL (p.rot), not an intent field, so a later steering writer cannot slip past.
const wire = (d) => ({ kind: 'domEvent', d });
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const keyDown = (code) => wire({ type: 'keydown', code, pressed: true, repeat: false, shiftKey: false, blocked: false });
const keyUp = (code) => wire({ type: 'keyup', code, pressed: false });

async function liveHost(t) {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  const host = await createSimTestHost({ seed: 4242 });
  t.after(() => host.dispose());
  await host.step(5);
  const s = host.state;
  const p = s.entities.get(s.playerId);
  assert.ok(p && p.alive, 'the fresh adventure ship is in flight');
  assert.equal(activeScheme(s), 'pilot', 'a new profile flies Pilot (owner 12-11)');
  return { host, s, p };
}

async function holdKey(host, code, ticks) {
  await host.step(0, keyDown(code));
  await host.step(ticks);
  await host.step(1, keyUp(code));
}

test('live host, mouse and keyboard: the real cursor swings the guns 2.5 rad and the hull holds; D and A turn it', async (t) => {
  const { host, s, p } = await liveHost(t);
  const rot0 = p.rot;
  const at = (a) => ({ x: p.pos.x + Math.cos(a) * 300, z: p.pos.z + Math.sin(a) * 300 });
  await host.step(1, wire({ type: 'mousemove', clientX: 820, clientY: 300, overFlightCanvas: true }));
  for (let i = 0; i < 120; i++) {
    const c = at(rot0 + 2.5 * Math.min(1, i / 60));
    await host.step(1, wire({ type: 'cursorProjection', x: c.x, z: c.z }));
  }
  assert.ok(Math.abs(wrapA(s.input.aimAngle - (rot0 + 2.5))) < 0.05,
    `the aim follows the cursor (aim ${s.input.aimAngle.toFixed(2)}, cursor bearing ${(rot0 + 2.5).toFixed(2)})`);
  assert.ok(Math.abs(wrapA(p.rot - rot0)) < 0.01,
    `owner 12-11: the pointer is not a flight direction, the hull holds (turned ${wrapA(p.rot - rot0).toFixed(3)} rad)`);
  // The cursor stays parked off the nose while the keys fly the ship.
  const before = p.rot;
  await holdKey(host, 'KeyD', 20);
  const right = wrapA(p.rot - before);
  assert.ok(right > 1, `D turns the hull right at the ship's turn rate with the mouse in hand (${right.toFixed(2)} rad in 20 ticks)`);
  await host.step(30);
  const mid = p.rot;
  await holdKey(host, 'KeyA', 20);
  const left = wrapA(p.rot - mid);
  assert.ok(left < -1, `A turns the hull left (${left.toFixed(2)} rad in 20 ticks)`);
});

test('live host, keyboard only (the mouse never moves): D and A turn the hull, W flies it', async (t) => {
  const { host, p } = await liveHost(t);
  const rot0 = p.rot;
  await holdKey(host, 'KeyD', 20);
  assert.ok(wrapA(p.rot - rot0) > 1, `D yaws right without a mouse (${wrapA(p.rot - rot0).toFixed(2)})`);
  await host.step(30);
  const mid = p.rot;
  await holdKey(host, 'KeyA', 20);
  assert.ok(wrapA(p.rot - mid) < -1, `A yaws left without a mouse (${wrapA(p.rot - mid).toFixed(2)})`);
  await host.step(30);
  const x0 = p.pos.x, z0 = p.pos.z, heading = p.rot;
  await holdKey(host, 'KeyW', 60);
  const dx = p.pos.x - x0, dz = p.pos.z - z0;
  assert.ok(Math.hypot(dx, dz) > 20, 'W thrusts the ship');
  assert.ok(Math.abs(wrapA(Math.atan2(dz, dx) - heading)) < 0.35, 'W thrusts along the nose the keys set');
});

test('live host, controller (twin-stick): the right stick brings the nose round to its aim', async (t) => {
  const { host, s, p } = await liveHost(t);
  // 908c6e116d: independent aim is the default; nose-follows-right-stick is the Linked ('twinstick') scheme.
  s.settings.controls.gamepad.scheme = 'twinstick';
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  let ms = 1000;
  const pad = (axes) => wire({ type: 'gamepadFrame', promptDevice: 'gamepad',
    frame: { sampledAtMs: (ms += 17), pads: [{ id: 'Standard Test Pad', index: 0, mapping: 'standard', connected: true, axes, buttons }] } });
  // Connect at rest so the stick quarantine clears, then try each stick direction and keep the
  // one that points well off the nose.
  for (let i = 0; i < 3; i++) await host.step(1, pad([0, 0, 0, 0]));
  let best = null;
  for (const axes of [[0, 0, 1, 0], [0, 0, 0, -1], [0, 0, -1, 0], [0, 0, 0, 1]]) {
    await host.step(1, pad(axes));
    await host.step(1, pad(axes));
    const err = Math.abs(wrapA(s.input.aimAngle - p.rot));
    if (!best || err > best.err) best = { axes, err };
    for (let i = 0; i < 2; i++) await host.step(1, pad([0, 0, 0, 0]));
  }
  assert.ok(best.err > 0.8, `some stick direction aims well off the nose (best ${best.err.toFixed(2)} rad)`);
  for (let i = 0; i < 90; i++) await host.step(1, pad(best.axes));
  const err = Math.abs(wrapA(s.input.aimAngle - p.rot));
  assert.ok(err < 0.15, `the hull came round to the right-stick aim (left ${err.toFixed(2)} rad of ${best.err.toFixed(2)})`);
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
