// The boot job's pictures of the powers, without a browser: the same scenes on a real Swarm host, each power really
// happening to the bodies laid for it, and the picking of drawn frames by step.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lookup } from '../scripts/ci/evidence/catalog.mjs';
import { POWER_SHOTS, pickFrames, stepOfPicture } from '../scripts/ci/evidence/live-powers.mjs';
import { follow, readPower, setPower, strikePowers } from '../scripts/ci/evidence/power-stage.mjs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { swarmLaunchConfig } from '../src/testing/bots/harness.js';

test('a drawn frame is named by the step it showed, and each moment gets its own', () => {
  const log = [[0, 100], [100, 102], [200, 105], [300, 111], [400, 118], [500, 126]];
  assert.equal(stepOfPicture(log, 150), 105, 'the note after the picture knows what it showed');
  assert.equal(stepOfPicture(log, 900), 126);
  const frames = [50, 150, 250, 350, 450].map(at => ({ at, data: String(at) }));
  const picked = pickFrames(frames, log, 102, [2, 8, 20]);
  assert.deepEqual(picked.map(f => f.step), [3, 9, 24]);
  assert.equal(new Set(pickFrames(frames, log, 102, [40, 41, 42]).map(f => f.at)).size, 3, 'a late picture is better than the same one twice');
  assert.deepEqual(pickFrames([], log, 102, [1]), [null]);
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
    const play = async (event, steps, act, more = {}) => {
      if (!more.keep) await follow(host, { event: 'none', steps: [0], ms: 0 }, options);
      await act?.();
      const ran = await follow(host, { event, steps, keep: true, ms: 20_000, ...more }, { wait: options.wait });
      assert.equal(ran.missed, undefined, JSON.stringify(ran));
      return readPower(host);
    };
    const lay = async (name, more) => { const set = setPower(host, { name, ...more }); await h.step(3); return set; };

    const first = await lay('rope', { move: true });
    t.diagnostic('open ground ' + first.room);
    assert.ok(first.room > 250, 'room to throw things about');
    let read = await play('rope:latched', [20], () => tap('KeyF', first.rocks[0]));
    assert.equal(read.held, true);
    await tap('KeyF');
    await h.step(5);
    assert.equal(readPower(host).held, false);

    for (const [name, code, event, steps] of [['pull', 'Digit1', 'pull', [72]], ['shove', 'Digit2', 'shove', [26]]]) {
      const set = await lay(name);
      read = await play(event, steps, () => tap(code, name === 'pull' ? { x: set.pilot.x + 190, z: set.pilot.z - 50 } : set.foes[0]));
      t.diagnostic(`${name} ${JSON.stringify(read)}`);
      assert.ok(read.fastest > 30, name);
    }
    let set = await lay('pin');
    await play('pin:cast', [3], () => tap('Digit3', set.foes[0]));
    read = await play('pin:held', [26], null, { keep: true });
    t.diagnostic('pin ' + JSON.stringify(read));

    set = await lay('bomb');
    await play('bomb', [6], () => tap('Digit4', set.rocks[0]));
    await play('bomb:stuck', [2], null, { keep: true });
    read = await play('bomb:blast', [18], () => tap('Digit4', set.rocks[0]));
    t.diagnostic('bomb ' + JSON.stringify(read));
    assert.ok(read.fastest > 20);

    set = await lay('telekinesis');
    const mouse = async (type, button, x, z) => {
      const cursorWorld = aim({ x: set.pilot.x + x, z: set.pilot.z + z });
      input.ingestLaneDomEvent({ type, button, clientX: 700, clientY: 300, overFlightCanvas: true, cursorWorld });
      await h.step(1);
    };
    await mouse('mousedown', 2, 85, -150);
    await mouse('mouseup', 2, 235, -35);
    assert.equal(state.player.telekinesis.boxes.length, 1);
    await mouse('mousedown', 0, 150, -90);
    read = await play('telekinesis:thrown', [22], () => mouse('mouseup', 0, 290, 30));
    t.diagnostic('telekinesis ' + JSON.stringify(read));
    assert.ok(read.fastest > 60);

    set = await lay('plow');
    input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => null));
    await play('rig', [3], () => tap('Digit5', set.foes[0]));
    read = await play('rig:scooped', [24], null, { keep: true });
    t.diagnostic('scooped ' + JSON.stringify(read));
    read = await play('rig', [7], () => tap('Digit5', set.foes[0]));
    t.diagnostic('launched ' + JSON.stringify(read));
    assert.ok(read.fastest > 150);
    assert.notEqual(state.run.phase, 'ended');
    assert.equal(strikePowers(host), true);
  } finally { await h.dispose(); }
});
