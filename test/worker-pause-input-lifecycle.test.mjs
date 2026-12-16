import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createGamepadCapture } from '../src/core/inputCapture.js';
import { sampleGamepadFrame } from '../src/systems/gamepad.js';

test('a worker pause between fixed ticks discards old taps and samples fresh input on resume', async () => {
  const sim = createSimHost();
  try {
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
    const init = await sim.init({ profile: 'production', seed: 4242, bridgeAll: true, scenarioContract });
    const { state, runtime } = sim.host;
    state.mode = 'flight';
    state.playerId = runtime.spawn({
      type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 }, radius: 4, mass: 12, hull: 100, hullMax: 100,
    }).id;
    state.settings.controls.bindings = { deployBeacon: ['KeyU'] };
    const ring = createSimCommandRing();
    let tick = 0;
    const drain = steps => sim.tick({ tick: ++tick, steps, ackEnd: init.initRebuild?.end ?? 0, commands: ring.drain() });
    const tap = () => {
      for (const code of ['KeyF', 'KeyU']) {
        for (const pressed of [true, false]) {
          pushLaneCommand(ring, { kind: 'domEvent', d: { type: pressed ? 'keydown' : 'keyup', code, pressed } });
        }
      }
    };

    tap();
    assert.equal((await drain(0)).stepsExecuted, 0);
    ring.pushBus({ emit: 'sim:pause', payload: {} });
    pushLaneCommand(ring, { kind: 'uiFold', p: { modalActive: true, screenStackLen: 1 } });
    pushLaneCommand(ring, { kind: 'uiFold', p: { modalActive: false, screenStackLen: 0 } });
    assert.equal((await drain(0)).stepsExecuted, 0);
    assert.equal((await drain(1)).stepsExecuted, 1);
    assert.equal(state.input.actions.massline.latch, false);
    assert.equal(state.input.actions.deployBeacon, false);

    tap();
    assert.equal((await drain(1)).stepsExecuted, 1);
    assert.equal(state.input.actions.massline.latch, true);
    assert.equal(state.input.actions.deployBeacon, true);

    // Drive the same physical capture and descriptor as the presentation host.
    // Some analog triggers cross the threshold without setting 'pressed'.
    const ctx = { gamepadCapture: createGamepadCapture() };
    const pad = { id: 'trigger', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    const nav = { getGamepads: () => [pad] };
    const trigger = async (value, steps = 1) => {
      pad.buttons[7].value = value;
      ctx.gamepadCapture.poll(nav);
      ring.pushControl({ type: 'gamepadFrame', frame: sampleGamepadFrame(false, ctx), promptDevice: 'gamepad' });
      await drain(steps);
    };
    await trigger(0);
    await trigger(0.8);
    assert.equal(state.input.fire, true);
    ring.pushBus({ emit: 'sim:pause', payload: {} });
    pushLaneCommand(ring, { kind: 'uiFold', p: { modalActive: true, screenStackLen: 1 } });
    await trigger(0.8, 0);
    assert.equal(state.input.fire, false, 'pause clears the published hold without waiting for a tick');
    pushLaneCommand(ring, { kind: 'uiFold', p: { modalActive: false, screenStackLen: 0 } });
    await trigger(0.8);
    assert.equal(state.input.fire, false, 'a carried trigger cannot restart fire on resume');
    await trigger(0);
    await trigger(0.8);
    assert.equal(state.input.fire, true, 'release rearms the next trigger press');
    await trigger(0);
    assert.equal(state.input.fire, false);
  } finally {
    sim.shutdown();
  }
});
