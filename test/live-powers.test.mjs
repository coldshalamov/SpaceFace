// The boot job's pictures of the powers, without a browser: the same scenes on a real Swarm host, each power really
// happening to the bodies laid for it, and the picking of drawn frames by step.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lookup } from '../scripts/ci/evidence/catalog.mjs';
import { PNG } from 'pngjs';
import { chooseFrames, frameNumber } from '../scripts/ci/evidence/live-powers.mjs';
import { POWER_SHOTS } from '../scripts/ci/evidence/power-sets.mjs';
import { follow, readPower, setPower, strikePowers } from '../scripts/ci/evidence/power-stage.mjs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { swarmLaunchConfig } from '../src/testing/bots/harness.js';

test('a picture is known by the number in its corner, and each moment gets its own', () => {
  for (const n of [0, 1, 0x3a7, 4095]) for (const filterType of [0, 1, 2, 3, 4]) {
    const data = Buffer.alloc(64 * 4 * 8, 200);
    for (const at of [0, 4, 256, 260]) data.set([n >> 8, n >> 4, n].map(v => (v & 15) * 16 + 8), at);
    assert.equal(frameNumber(PNG.sync.write({ width: 64, height: 8, data }, { filterType })), n);
  }
  const log = [[1, 100], [2, 104], [3, 112], [4, 120], [5, 131]].map(([n, step]) => ({ n, step }));
  const chosen = (...wishes) => chooseFrames(log, wishes).map(row => row?.n ?? null);
  assert.deepEqual(chosen({ step: 101 }, { step: 110 }, { step: 130 }), [2, 3, 5]);
  assert.deepEqual(chosen({ step: 101 }, { step: 102 }, { step: 103 }), [2, 3, 4], 'never the same frame twice');
  assert.deepEqual(chosen({ n: 2 }, { step: 200 }), [2, 5], 'a late picture is better than none');
  assert.deepEqual(chooseFrames([], [{ step: 1 }]), [null]);
});

test('every picture can be asked for by name', () => {
  assert.equal(lookup('powers').shots.length, POWER_SHOTS.length);
  assert.equal(lookup('swarm-pull-2').picture, 'swarm-pull-2');
});

test('each power reaches the bodies laid for it', async t => {
  const launch = swarmLaunchConfig({ seed: 73311, hullId: 'ship_hornet', loadout: null, wave: 1 });
  const h = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts: { seed: 73311, crucibleLaunch: true, crucibleSetup: launch } } });
  try {
    await h.enterFlight({ steps: 250 });
    const { state, host, input } = h, options = { wait: () => h.step(1) };
    const aim = at => {
      const point = { ...at, active: true, screenX: 700, screenY: 300 };
      input.ingestLaneDomEvent({ type: 'cursorProjection', ...point, tetherPointer: point });
      return point;
    };
    const tap = async (code, at) => {
      const point = at && aim(at);
      input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }, () => point ?? null));
      await h.step(1);
      input.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
    };
    const play = async (event, steps, act, keep = false) => {
      if (!keep) await follow(host, { event: 'none', ms: 0 }, options);
      const pressed = Math.round(state.simTime * 60);
      await act?.();
      const ran = await follow(host, { event, keep: true, ms: 20_000 }, options);
      assert.equal(ran.missed, undefined, JSON.stringify(ran));
      await h.step(steps);
      t.diagnostic(`${event} ${ran.from - pressed} steps after the press`);
      return readPower(host);
    };
    // The glass lies upside down over this floor: its right edge is towards -x.
    const right = { x: -1, z: 0 };
    const on = ([r, d]) => ({ x: pilot().pos.x - r, z: pilot().pos.z - d });
    const pilot = () => state.entities.get(state.playerId);
    const lay = async (name, more) => {
      const set = setPower(host, { name, right, ...more });
      await h.step(3);
      assert.ok(Math.abs(Math.sin(pilot().rot / 2)) > 0.99, name + ': the nose points right on the glass');
      return { ...set, foes: set.foes.map(id => ({ ...state.entities.get(id).pos })), rocks: set.rocks.map(id => ({ ...state.entities.get(id).pos })) };
    };

    const first = await lay('rope', { move: true });
    t.diagnostic('open ground ' + first.room);
    assert.ok(first.room > 250, 'room to throw things about');
    let read = await play('rope:latched', 20, () => tap('KeyF', first.rocks[0]));
    assert.equal(read.held, true);
    await tap('KeyF');
    await h.step(5);
    assert.equal(readPower(host).held, false);

    for (const [name, code, event, steps] of [['pull', 'Digit1', 'pull', 36], ['shove', 'Digit2', 'shove', 20]]) {
      const set = await lay(name);
      read = await play(event, steps, () => tap(code, name === 'pull' ? on([150, -45]) : set.foes[0]));
      t.diagnostic(`${name} ${JSON.stringify(read)}`);
      assert.ok(read.fastest > 30, name);
    }
    let set = await lay('pin');
    await tap('Tab', set.foes[0]);
    await h.step(4);
    assert.equal(readPower(host).lock, true, 'Tab takes the raider under the swarm');
    read = await play('pin:held', 22, () => tap('Digit3', set.foes[0]));
    t.diagnostic('pin ' + JSON.stringify(read));

    set = await lay('bomb');
    await play('bomb:stuck', 2, () => tap('Digit4', set.rocks[0]));
    read = await play('bomb:blast', 16, () => tap('Digit4', set.rocks[0]));
    t.diagnostic('bomb ' + JSON.stringify(read));
    assert.ok(read.fastest > 20);

    set = await lay('telekinesis');
    const mouse = async (type, button, ...spot) => {
      const cursorWorld = aim(on(spot));
      input.ingestLaneDomEvent({ type, button, clientX: 700, clientY: 300, overFlightCanvas: true, cursorWorld });
      await h.step(1);
    };
    await mouse('mousedown', 2, 75, -95);
    await mouse('mouseup', 2, 195, -15);
    assert.equal(state.player.telekinesis.boxes.length, 1);
    await mouse('mousedown', 0, 135, -55);
    read = await play('telekinesis:thrown', 20, () => mouse('mouseup', 0, 60, 45));
    t.diagnostic('telekinesis ' + JSON.stringify(read));
    assert.ok(read.fastest > 60);

    set = await lay('plow');
    input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => null));
    await play('rig', 3, () => tap('Digit5', on([200, 0])));
    read = await play('rig:scooped', 14, null, true);
    t.diagnostic('scooped ' + JSON.stringify(read));
    read = await play('rig', 8, () => tap('Digit5', on([200, 0])));
    t.diagnostic('launched ' + JSON.stringify(read));
    assert.ok(read.fastest > 150);
    assert.notEqual(state.run.phase, 'ended');
    assert.equal(strikePowers(host), true);
  } finally { await h.dispose(); }
});
