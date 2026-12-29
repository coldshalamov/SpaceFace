import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { installInputLatencyWitness, summarizeInputLatency, traceSwarmInput } from '../scripts/measure-input-latency.mjs';
import { applySimCommandEnvelope, createSimCommandRing } from '../src/sim/runtime/simCommandChannel.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';

function makeWitness(t, waitForFirstPicture = false) {
  let time = 0;
  t.mock.method(performance, 'now', () => time);
  const events = new Map();
  const player = { id: 5, alive: true, occupantGeneration: 4 };
  const render = stageLoadSession({ frameCap: 60, 'paint.firstPlayableFrameAt': 0, admissionRunGeneration: 2, presentedContextGeneration: 1, worldSubmittedFrames: 0 });
  const state = { timeScale: 1, mode: 'flight', playerId: 5, input: { moveZ: 0 }, render,
    entities: new Map([[5, player]]), run: { ruleset: 'swarm', phase: 'active', arenaId: 'helios_core', wave: 1, retireToken: 1 } };
  const uniforms = { uDrive: { value: 0 }, uOpacity: { value: 1 }, uRadiance: { value: 1 } };
  const mesh = { visible: true, parent: {}, userData: { presentationOccupantGeneration: 4 } };
  const stream = { _owner: player, group: { visible: true, parent: {} },
    _throat: { visible: true, count: 1, material: { uniforms } } };
  const document = {
    visibilityState: 'visible', getElementById: () => null,
    addEventListener: (name, callback) => events.set(name, callback),
    removeEventListener: name => events.delete(name),
  };
  const window = {
    SF: { state, registry: new Map([['render', { _meshes: new Map([[5, mesh]]) }], ['vfx', { _energy: { plasmaStream: stream } }]]) },
    addEventListener: (name, callback) => events.set(name, callback),
    removeEventListener: name => events.delete(name),
  };
  const wire = createSimCommandRing(() => 7);
  let commandSequence = 0;
  const key = (name, isTrusted = true, stop = null) => {
    const event = { code: 'KeyW', isTrusted, timeStamp: time };
    events.get(name)(event);
    if (name !== 'keydown' || stop === 'before-dispatch') return;
    wire.pushControl(flightKeyDownDescriptor(state, event));
    const commands = wire.drain();
    window.__SF_WORLD_DRAW_WITNESS__.dispatch(commands, ++commandSequence, time + 1);
    if (!isTrusted) assert.equal(commands[0].inputTiming, undefined);
    if (stop === 'before-worker') return;
    const start = time;
    time += 4;
    applySimCommandEnvelope(structuredClone(commands[0]), {
      state: { tick: render.worldSubmittedFrames },
      ingestDomEvent(d) {
        assert.equal(d.inputTiming, undefined, 'diagnostics cannot enter the replayed descriptor');
        time++;
        return stop !== 'suppressed';
      },
    });
    time = start;
  };
  const draw = (glow, gap = 17, overrides = {}) => {
    time += gap;
    render.worldSubmittedFrames++;
    uniforms.uDrive.value = glow;
    const picture = { lifecycleGeneration: 7, admissionGeneration: 2, playerId: 5,
      epoch: 1, sequence: render.worldSubmittedFrames, coverageTick: render.worldSubmittedFrames,
      timeOrigin: performance.timeOrigin, monotonicMs: time - 4, ...overrides };
    const observe = window.__SF_WORLD_DRAW_WITNESS__;
    time -= 2;
    observe.snapshot(picture, 4);
    time += 2;
    observe(render);
    observe.submitted(picture);
  };

  assert.equal(runInNewContext(`(${installInputLatencyWitness})({ rate: 60, waitForFirstPicture })`, {
    window, document, performance, waitForFirstPicture,
  }), 'armed');
  return { window, document, witness: window.__SF_INPUT_LATENCY_WITNESS__, draw, key, state, player, events };
}

test('only the boot trace can wait out a stale picture before measuring, with a new neutral pair', t => {
  const { document, witness, draw, key, state } = makeWitness(t, true);
  draw(0.4);
  let stale = true;
  document.getElementById = id => stale && id === 'sf-world-hold' ? {} : null;
  assert.equal(witness.ready(), false);
  draw(0.9);
  assert.equal(witness.ready(), false);
  stale = false;
  draw(0.03);
  assert.equal(witness.ready(), false);
  draw(0.04);
  assert.equal(witness.ready(), true);
  witness.arm();
  key('keydown');
  state.input.moveZ = 1;
  draw(0.17);
  assert.equal(witness.take().baselineGlow, 0.04);
  key('keyup');
  assert.equal(witness.finish().interruption, null);
});

test('an armed trace, a focus pause and the cadence probe still stop on holds', t => {
  const { document, witness, draw } = makeWitness(t, true);
  draw(0.03);
  draw(0.04);
  witness.arm();
  document.getElementById = id => id === 'sf-world-hold' ? {} : null;
  assert.equal(witness.result().reason, 'world-picture-held');
  assert.equal(witness.finish().interruption, 'world-picture-held');
  const paused = makeWitness(t, true);
  paused.document.getElementById = id => id === 'sf-focus-pause' ? {} : null;
  assert.equal(paused.witness.ready(), 'focus-paused');
  paused.witness.finish();
  const cadence = makeWitness(t);
  cadence.document.getElementById = document.getElementById;
  assert.equal(cadence.witness.ready(), 'world-picture-held');
  cadence.witness.finish();
});

test('the boot trace never presses W through a persistent hold or one that returns while arming', async t => {
  for (const persistent of [true, false]) {
    const { window, document, draw, events } = makeWitness(t, true);
    draw(0.03);
    draw(0.04);
    let held = persistent;
    document.getElementById = id => held && id === 'sf-world-hold' ? {} : null;
    const evaluate = async (fn, arg) => fn === installInputLatencyWitness ? 'armed'
      : runInNewContext('(' + fn.toString() + ')(arg)', { window, arg });
    const keys = [];
    const result = await traceSwarmInput({ evaluate, keyboard: { down: key => keys.push(key), up: key => keys.push(key) },
      async waitForFunction(fn, key, { timeout }) {
        assert.equal(timeout, 3000);
        const ready = await evaluate(fn, key);
        held = true;
        if (!ready) throw new Error('deadline');
        return ready;
      } });
    assert.equal(result.status, 'unattempted');
    assert.equal(result.reason, 'world-picture-held');
    assert.deepEqual(keys, []);
    assert.equal(events.size, 0);
  }
});

test('latency witness requires trusted new input and a brighter accepted same-life nozzle', t => {
  const { window, witness, draw, key, state, player, events } = makeWitness(t);
  draw(0.040);
  draw(0.035);
  assert.equal(witness.ready(), true);
  witness.arm();
  key('keydown', false);
  draw(0.035);
  assert.equal(witness.result(), null, 'synthetic input does not open a measurement');
  key('keydown');
  draw(0.11);
  assert.equal(witness.result(), null, 'a brighter coasting plume with no applied forward intent does not qualify');
  state.input.moveZ = 1;
  draw(0.035);
  assert.equal(witness.result(), null, 'a held key with no visual response does not qualify');
  draw(0.16);
  const first = witness.take();
  assert.equal(first.latencyMs, 51);
  assert.deepEqual({ ...first.route }, {
    sequence: 2, commandSequence: 2, lifecycle: 7, playerId: 5, life: 4,
    dispatchDelayMs: 1, workerWaitMs: 3, inputFoldMs: 1, foldToPictureMs: 42,
    snapshotWaitMs: 2, presentationMs: 2, repeatedPictures: 0,
    firstTick: 4, coveredTick: 5, pictureTick: 6, pictureSequence: 6,
  });

  key('keyup', false);
  state.input.moveZ = 0;
  draw(0.21);
  draw(0.21);
  assert.equal(witness.ready(), false, 'synthetic release cannot rearm the witness');
  for (const [stop, reason] of [['before-dispatch', 'input-not-dispatched'],
    ['before-worker', 'input-not-consumed'], ['suppressed', 'input-not-consumed'], [null, 'forward-picture-missing']]) {
    key('keyup');
    state.input.moveZ = 0;
    draw(0.04);
    draw(0.03);
    witness.arm();
    key('keydown', true, stop);
    state.input.moveZ = 1;
    draw(0.22, 17, { lifecycleGeneration: 6 });
    draw(0.26, 17, { epoch: 2 });
    draw(0.27, 17, { sequence: 2 });
    const old = { coverageTick: 1, sequence: 1 };
    draw(0.28, 17, old);
    draw(0.32, 17, old);
    assert.equal(witness.result(), null, 'an old or unrelated picture must not earn a response');
    const miss = witness.take();
    assert.equal(miss.status, 'timeout');
    assert.equal(miss.reason, reason);
    if (miss.route) assert.equal(miss.route.repeatedPictures, 1);
  }
  key('keyup');
  state.input.moveZ = 1;
  state.input.moveZ = 1;
  draw(0.20);
  draw(0.20);
  assert.equal(witness.ready(), false, 'the accepted picture still applies forward input');
  state.input.moveZ = 0;
  draw(0.19);
  assert.equal(witness.ready(), false, 'one neutral draw is insufficient');
  draw(0.18);
  assert.equal(witness.ready(), true, 'two accepted neutral-axis draws rearm even with a warm bell');

  witness.arm();
  key('keydown');
  state.input.moveZ = 1;
  draw(0.21);
  assert.equal(witness.result(), null, 'a small gain over the warm baseline is insufficient');
  draw(0.23);
  const second = witness.take();
  assert.equal(second.latencyMs, 34);
  assert.equal(second.baselineGlow, 0.19, 'the response is measured against both released frames');

  key('keyup');
  state.input.moveZ = 0;
  draw(0.22);
  draw(0.20);
  witness.arm();
  key('keydown');
  state.input.moveZ = 1;
  draw(0.2, 401);
  assert.equal(witness.take().status, 'timeout', 'a late draw cannot turn the timeout into a response');

  key('keyup');
  state.input.moveZ = 0;
  draw(0.98);
  draw(0.98);
  witness.arm();
  key('keydown');
  state.input.moveZ = 1;
  draw(0.98);
  const saturated = witness.take();
  assert.equal(saturated.status, 'timeout');
  assert.equal(saturated.reason, 'saturated-nozzle-baseline');
  assert.equal(saturated.baselineGlow, 0.98);
  assert.equal(saturated.maxGlow, 0.98);
  assert.equal(saturated.acceptedMoveZ, 1);
  assert.ok(saturated.lastAcceptedFrame > saturated.baselineFrame);

  state.entities.set(5, { ...player, occupantGeneration: 5 });
  assert.equal(witness.result().status, 'interrupted');
  assert.equal(witness.result().reason, 'fight-changed');
  const finished = witness.finish();
  assert.equal(finished.interruption, 'fight-changed');
  assert.equal(finished.releaseBaseline.keyHeld, true);
  assert.equal(finished.releaseBaseline.lastAcceptedMoveZ, 1);
  assert.equal(finished.releaseBaseline.lastValidGlow, 0.98);
  assert.equal(finished.releaseBaseline.neutralDraws, 0);
  assert.equal(window.__SF_WORLD_DRAW_WITNESS__, undefined);
  assert.equal(events.size, 0);
});

test('the boot trace reports the one edge, including a miss, and always releases W', async () => {
  for (const status of ['submitted', 'timeout', 'interrupted']) {
    const keys = [];
    const witness = {
      ready: () => true, arm() { keys.push('armed'); },
      result: () => status === 'timeout' ? null : { status },
      take: () => ({ status, ...(status === 'submitted' ? { latencyMs: 23 } : { reason: 'test-stop' }) }),
      finish() { keys.push('closed'); return {}; },
    };
    const window = { SF: { state: { render: { frameCap: 60 } } }, __SF_INPUT_LATENCY_WITNESS__: witness };
    const evaluate = async (fn, arg) => {
      if (fn !== installInputLatencyWitness) return runInNewContext('(' + fn.toString() + ')(arg)', { window, arg });
      assert.equal(arg.waitForFirstPicture, true);
      return 'armed';
    };
    const result = await traceSwarmInput({ evaluate, waitForFunction: evaluate, keyboard: {
      down: key => keys.push('down ' + key), up: key => keys.push('up ' + key),
    } });
    assert.deepEqual(keys, ['armed', 'down KeyW', 'up KeyW', 'closed']);
    assert.equal(result.status, status);
    assert.equal(result.latencyMs, status === 'submitted' ? 23 : undefined);
    assert.equal(result.p95Ms, undefined);
  }
  const missing = await traceSwarmInput({ evaluate: async () => undefined });
  assert.equal(missing.status, 'unattempted');
});

test('latency report censors timeouts and flags a starved requested frame cap', () => {
  const settings = { effectiveFrameCap: 60 };
  const samples = Array.from({ length: 18 }, () => ({ status: 'submitted', latencyMs: 20 }));
  samples.push({ status: 'timeout' });
  const releaseBaseline = { keyHeld: false, lastAcceptedMoveZ: 1, neutralDraws: 0 };
  const interrupted = summarizeInputLatency({ rate: 60, requested: 20, samples, intervals: [33, 34, 33], settings,
    releaseBaseline });
  assert.equal(interrupted.medianMs, 20);
  assert.equal(interrupted.p95Ms, null);
  assert.equal(interrupted.timeouts, 1);
  assert.equal(interrupted.missedEdges, 1);
  assert.equal(interrupted.unattempted, 1);
  assert.equal(interrupted.cadenceQualified, false);
  assert.equal(interrupted.meetsTargets, false);
  assert.equal(interrupted.releaseBaseline, releaseBaseline);

  const complete = summarizeInputLatency({ rate: 60, requested: 18, samples: samples.slice(0, 18),
    intervals: [16.6, 16.7, 16.8], settings });
  assert.equal(complete.p95Ms, 20);
  assert.equal(complete.meetsTargets, true);
});
