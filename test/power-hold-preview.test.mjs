// Row 493 — aimed powers hold to preview, release to use. An aimed key grips on the press (the held-key preview
// draws what it will move) and fires on the release; a whole tap between two updates fires at once.
// A screen, focus loss, a sector change or a fenced pad cancels the grip without firing. Settings →
// Gameplay → Powers "Use on press" keeps fire-on-press. Drives the shipped input owner.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { advanceFixedTimestep } from '../src/core/loop.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { input, applyFlightKeyEvent, domMouseDownEvent, domMouseUpEvent } from '../src/systems/input.js';
import { heldPower, powersFireOnPress } from '../src/systems/powerVerbs.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

const POWER_FLAGS = ['deployWell', 'deployRepulsor', 'chargeDetonate', 'deployMassSeed', 'dropBomb', 'chargeThrow', 'toggleClearingCone', 'toggleSkimCollector'];

function boot() {
  const sim = createSimulation({ seed: 4931, bus: createBus(), systems: [input] });
  const { state } = sim;
  state.mode = 'flight';
  // R17 (2026-11-20): powers act on press by default; this file pins the opt-in "Aim first".
  state.settings.gameplay.powerFire = 'aim';
  const p = sim.spawn({ ...makeShipEntitySpec('ship_kestrel', { pos: { x: 0, z: 0 }, rot: 0 }), isPlayer: true });
  state.playerId = p.id;
  state.world = { ...(state.world || {}), currentSectorId: 'sector_a' };
  const host = sim.registry.get('input');
  const key = (code, pressed, extra = {}) => applyFlightKeyEvent(host, { code, pressed, ...extra });
  const fired = () => POWER_FLAGS.filter((f) => state.input.actions[f] === true);
  const step = () => { sim.step(); return fired(); };
  return { sim, state, host, key, step };
}

test('a held key grips and previews; the key-up fires it once; a whole tap fires at once', () => {
  const t = boot();
  assert.equal(powersFireOnPress(t.state), false, 'Aim first holds to preview');
  t.key('Digit1', true);
  assert.deepEqual(t.step(), [], 'held: nothing fires yet');
  assert.equal(heldPower(t.state), 'pull', 'the preview reads the grip');
  for (let i = 0; i < 4; i++) t.key('Digit1', true, { repeat: true });
  assert.deepEqual(t.step(), [], 'key repeats add nothing');
  assert.equal(heldPower(t.state), 'pull');
  t.key('Digit1', false);
  assert.deepEqual(t.step(), ['deployWell'], 'letting go uses it');
  assert.equal(heldPower(t.state), null);
  assert.deepEqual(t.step(), [], 'once');

  t.key('Digit3', true);
  t.key('Digit3', false);
  assert.deepEqual(t.step(), ['deployMassSeed'], 'a tap inside one update fires on that update');
  assert.equal(heldPower(t.state), null, 'a tap never shows a preview');
});

test('cast with the mouse thumb while flying and firing, or use the keypad', () => {
  const t = boot();
  const down = (button, extra) => domMouseDownEvent(t.host, { button, ...extra });
  const up = button => domMouseUpEvent(t.host, { button });
  t.key('KeyW', true);
  down(0);
  down(3);
  assert.deepEqual(t.step(), []);
  assert.equal(heldPower(t.state), 'pull');
  assert.ok(t.state.input.fire);
  up(3);
  assert.deepEqual(t.step(), ['deployWell']);
  assert.ok(t.state.input.fire);
  assert.ok(t.host._keys.KeyW);
  down(4); up(4);
  assert.deepEqual(t.step(), ['deployRepulsor']);
  up(0);
  t.key('Numpad3', true); t.key('Numpad3', false);
  assert.deepEqual(t.step(), ['deployMassSeed']);
  assert.deepEqual(t.step(), []);
  down(3, { modalBlocked: true }); up(3);
  assert.deepEqual(t.step(), []);
  t.sim.dispose();
});

test('a screen, focus loss or a sector change cancels the grip: the later key-up fires nothing', () => {
  const t = boot();
  t.key('Digit1', true);
  t.step();
  assert.equal(heldPower(t.state), 'pull');
  t.state.ui = { screenStack: ['pause'] };
  assert.deepEqual(t.step(), []);
  assert.equal(heldPower(t.state), null, 'a screen over the grip ends the preview');
  t.state.ui = { screenStack: [] };
  assert.deepEqual(t.step(), [], 'still held after the screen: not a new press');
  t.key('Digit1', false);
  assert.deepEqual(t.step(), [], 'the key-up after a cancelled grip fires nothing');
  t.key('Digit1', true);
  t.key('Digit1', false);
  assert.deepEqual(t.step(), ['deployWell'], 'the next press works');

  t.key('Digit3', true);
  t.step();
  assert.equal(heldPower(t.state), 'pin');
  t.host.releaseHeldControls('blur');
  assert.equal(heldPower(t.state), null, 'focus loss ends the preview');
  t.key('Digit3', false);
  assert.deepEqual(t.step(), [], 'and the key-up fires nothing');

  t.key('Digit1', true);
  t.step();
  t.state.world.currentSectorId = 'sector_b';
  assert.deepEqual(t.step(), []);
  assert.equal(heldPower(t.state), null, 'a new sector drops the grip');
  t.key('Digit1', false);
  assert.deepEqual(t.step(), [], 'no well lands in the new sector from the old aim');
});

test('"Use on press" fires on the key-down, as before the preview', () => {
  const t = boot();
  t.state.settings.gameplay.powerFire = 'press';
  assert.equal(powersFireOnPress(t.state), true);
  t.key('Digit1', true);
  assert.deepEqual(t.step(), ['deployWell']);
  assert.equal(heldPower(t.state), null, 'no grip, no preview');
  t.key('Digit1', false);
  assert.deepEqual(t.step(), []);
});

test("Bomb's charge-or-bomb choice is read when it fires, not when it was gripped", () => {
  const t = boot();
  t.state.bombs = { selectedId: 'bomb_frag' };
  t.state.player.cargo = { items: { cmdty_impulse_charge: 0 } };
  t.key('Digit4', true);
  t.step();
  assert.equal(heldPower(t.state), 'bomb');
  t.state.player.cargo.items.cmdty_impulse_charge = 2;
  t.key('Digit4', false);
  assert.deepEqual(t.step(), ['chargeThrow'], 'a charge picked up during the hold is what flies');
});

test('pad powers grip and fire the same way; two held powers preview the newest and fire their own', () => {
  const t = boot();
  const idle = () => ({ held: false, pressed: false, released: false, value: 0 });
  const gp = {
    axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0, l2: 0, r2: 0 },
    actions: {},
    isConnected() { return true; },
    tick() {},
  };
  for (const v of ['boost', 'brake', 'fire', 'mine', 'massline', 'pull', 'shove', 'pin', 'bomb', 'rig']) gp.actions[v] = idle();
  t.host.gamepad = gp;
  t.state.settings.controls.gamepad = { ...(t.state.settings.controls.gamepad || {}), enabled: true };
  const pad = (verb, held, pressed = false, released = false) => {
    gp.actions[verb] = { held, pressed, released, value: held ? 1 : 0 };
  };
  // A pad first has to be seen at rest: the lifecycle fence ignores buttons held when it arrives.
  assert.deepEqual(t.step(), []);
  pad('pull', true, true);
  assert.deepEqual(t.step(), []);
  assert.equal(heldPower(t.state), 'pull');
  pad('pull', true);
  pad('pin', true, true);
  assert.deepEqual(t.step(), []);
  assert.equal(heldPower(t.state), 'pin', 'the newest grip is the one previewed');
  pad('pin', false, false, true);
  pad('pull', true);
  assert.deepEqual(t.step(), ['deployMassSeed'], 'releasing Pin fires Pin');
  assert.equal(heldPower(t.state), 'pull', 'the older grip is previewed again');
  pad('pin', false);
  pad('pull', false, false, true);
  assert.deepEqual(t.step(), ['deployWell'], 'then Pull fires its own');
  assert.equal(heldPower(t.state), null);
});

test('one press schedule counts the same uses at 30, 60 and 120 Hz catch-up in hold mode', async () => {
  // Times in 1/6000 seconds make every tested render-frame boundary an integer. The first
  // and third uses are quick taps; the second spans many steps; the final press stays gripped.
  // This drives the shipping worker host the same way the lane pump does: one directive per
  // render frame carrying that frame's exact due step count.
  const events = [[30, true], [60, false], [1200, true], [2400, false], [3030, true], [3060, false], [3630, true]];
  const totals = [];
  for (const hz of [30, 60, 120]) {
    const host = await createSimTestHost({ seed: 4931 });
    try {
      host.state.settings.gameplay.powerFire = 'aim';
      let nextEvent = 0;
      let accumulator = 0;
      let uses = 0;
      for (let frameEnd = 6000 / hz; frameEnd <= 6000; frameEnd += 6000 / hz) {
        while (nextEvent < events.length && events[nextEvent][0] <= frameEnd) {
          applyFlightKeyEvent(host.input, { code: 'Digit1', pressed: events[nextEvent++][1] });
        }
        const frame = advanceFixedTimestep(accumulator, 1 / hz, 1, () => {});
        accumulator = frame.accumulator;
        assert.equal(frame.shedBacklog, false, `${hz} Hz does not exceed the catch-up budget`);
        const reply = await host.send(frame.steps);
        assert.equal(reply.stepsExecuted, frame.steps, `${hz} Hz steps every due tick`);
        // The host publishes the input owner's action sample once per executed fixed step,
        // before the field owner consumes deployWell; count the tick the press fires, not the
        // end-of-frame tail.
        for (const published of reply.inputPublishes || []) {
          if (published.input?.actions?.deployWell === true) uses++;
        }
      }
      assert.equal(heldPower(host.state), 'pull', `${hz} Hz leaves the unfinished press previewed`);
      totals.push(uses);
    } finally {
      host.dispose();
    }
  }
  assert.deepEqual(totals, [3, 3, 3], 'each released press fires once at every actual render cadence');
});
