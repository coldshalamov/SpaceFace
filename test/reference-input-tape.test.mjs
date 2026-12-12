import assert from 'node:assert/strict';
import test from 'node:test';
import { createAuthoritativeStepper } from '../src/core/authoritativeSimStep.js';
import { createRunState } from '../src/core/runState.js';
import { createReferenceInputTape } from '../src/runtime/referenceInputTape.js';
import { runSession } from '../src/systems/runSession.js';
import { applySimCommandEnvelope } from '../src/sim/runtime/simCommandChannel.js';

const down = { type: 'keydown', code: 'KeyW', pressed: true };
const up = { type: 'keyup', code: 'KeyW', pressed: false };
const aim = { type: 'cursorProjection', x: 11, z: 22 };
const row = (tick, d) => ({ tick, command: { kind: 'domEvent', d } });
const fixture = (commands) => ({ schema: 'spaceface.reference-input-tape.v1',
  arenaId: 'helios_core', seed: 123, wave: 12, commands });

test('worker tape dispatches in authored order at gameplay input and skips frozen samples', () => {
  const tape = createReferenceInputTape(fixture([row(0, aim), row(0, down), row(1, up)]));
  const state = { mode: 'flight', tick: 10, ui: {},
    run: { kind: 'survival', arenaId: 'helios_core', seed: 123, wave: 11, phase: 'arena_intro',
      telemetry: { startWave: 12 } } };
  const stepper = createAuthoritativeStepper({ state, mode: 'worker',
    input: { update() { order += `|input${state.tick}`; } },
    core: { preStep() { state.tick++; } },
    postInputPartitions: { all: [], drainStep() {} } });
  let order = '';
  let resets = 0;
  const boundary = {
    beforeInputSample() {
      tape.apply(state, 1, (d) => { order += `|${d.type}${state.tick}`; }, undefined, () => { resets++; });
    },
  };
  assert.equal(tape.suppressLiveEvent(state, 1, 'keydown'), true);
  assert.equal(tape.suppressLiveEvent(state, 1, 'mousedown'), true);
  assert.equal(tape.suppressLiveEvent(state, 1, 'cursorProjection'), true);
  assert.equal(tape.suppressLiveEvent(state, 1, 'keyup'), false);
  assert.equal(tape.suppressLiveEvent(state, 1, 'mouseup'), false);
  assert.equal(tape.suppressLiveEvent(state, 1, 'blur'), false);
  assert.equal(tape.suppressLiveEvent({ ...state, run: { ...state.run, seed: 124 } }, 1, 'keydown'), false);
  assert.equal(tape.suppressLiveEvent({ ...state, run: { ...state.run, telemetry: { startWave: 11 } } }, 1, 'keydown'), false);
  assert.equal(tape.suppressLiveEvent({ ...state, mode: 'menu' }, 1, 'keydown'), false);
  assert.equal(stepper.step(1 / 60, boundary), 'gameplay');
  assert.equal(tape.readProgress().status, 'armed');
  assert.equal(tape.readProgress().firstAuthorityTick, null);
  assert.equal(order, '|input11');
  Object.assign(state.run, { phase: 'wave_intro', wave: 12 });
  assert.equal(tape.suppressLiveEvent(state, 1, 'pointermove'), true);
  assert.equal(tape.suppressLiveEvent(state, 2, 'pointermove'), false);
  assert.equal(stepper.step(1 / 60, boundary), 'gameplay');
  assert.equal(tape.readProgress().appliedCommands, 0);
  assert.equal(resets, 1);
  state.run.phase = 'active';
  assert.equal(tape.suppressLiveEvent(state, 1, 'cursorProjection'), true);
  assert.equal(tape.suppressLiveEvent(state, 1, 'blur'), false);
  assert.equal(stepper.step(1 / 60, boundary), 'gameplay');
  boundary.beforeInputSample();
  state.ui.screenStack = ['pause'];
  assert.equal(stepper.step(1 / 60, boundary), 'keepalive');
  state.ui.screenStack = [];
  assert.equal(stepper.step(1 / 60, boundary), 'gameplay');
  assert.equal(order, '|input11|input12|cursorProjection13|keydown13|input13|input13|keyup15|input15');
  assert.equal(tape.readProgress().status, 'playing');
  tape.commit(state, () => ({ sha256: 'scene15' }));
  state.tick++;
  boundary.beforeInputSample();
  tape.commit(state, () => { assert.fail('captured again after the final command committed'); });
  const progress = tape.readProgress();
  assert.equal(progress.status, 'complete');
  assert.equal(progress.firstAuthorityTick, 13);
  assert.equal(progress.lastAuthorityTick, 16);
  assert.equal(progress.gameplaySamples, 3);
  assert.equal(progress.appliedCommands, 3);
  assert.equal(progress.comparison.tick, 15);
  assert.equal(progress.comparison.relativeTick, 1);
  assert.equal(progress.comparison.sha256, 'scene15');
});

test('worker tape fails closed on malformed commands and never restarts in a new epoch', () => {
  assert.throws(() => createReferenceInputTape(fixture([row(1, down), row(0, up)])), /command at index 1/);
  assert.throws(() => createReferenceInputTape(fixture([row(0, { ...down, capturedAt: 1 })])), /command at index 0/);
  const tape = createReferenceInputTape(fixture([row(0, down), row(1, up)]));
  const state = { mode: 'flight', tick: 20,
    run: { kind: 'survival', arenaId: 'helios_core', seed: 123, wave: 12, phase: 'active' } };
  let delivered = 0;
  const ingest = () => { delivered++; };
  tape.apply(state, 1, ingest);
  state.tick++;
  tape.apply(state, 2, ingest);
  tape.apply(state, 1, ingest);
  assert.equal(delivered, 1);
  assert.equal(tape.readProgress().status, 'interrupted');
  assert.equal(tape.suppressLiveEvent(state, 2, 'keydown'), false);
});

test('worker tape retains actor checkpoints only on the requested committed ticks', () => {
  const recorded = fixture([row(0, down), row(4, up)]);
  assert.throws(() => createReferenceInputTape(recorded, [10, 42]), /interval of 1 to 32/);
  assert.throws(() => createReferenceInputTape(recorded, [12, 11]), /interval of 1 to 32/);
  const tape = createReferenceInputTape(recorded, [11, 12]);
  const state = { mode: 'flight', tick: 10, camera: { zoom: 123 },
    run: { kind: 'survival', arenaId: 'helios_core', seed: 123, wave: 12, phase: 'active' } };
  const capture = (scene, includeActors) => ({ sha256: String(scene.tick),
    ...(includeActors ? { actors: [[79, 3]] } : {}) });
  for (; state.tick <= 14; state.tick++) {
    tape.apply(state, 1, () => {});
    tape.commit(state, capture);
  }
  const { samples, comparison } = tape.readProgress();
  assert.deepEqual(samples.map(sample => [sample.tick, sample.checkpoint.actors, sample.camera[0]]),
    [[10, undefined, 123], [11, [[79, 3]], 123], [12, [[79, 3]], 123]]);
  assert.equal(comparison.sha256, '14');
  assert.equal(comparison.actors, undefined);
});

test('differently delayed mirrored targets cannot overwrite a taped fight', () => {
  function play(tickedTargets) {
    const tape = createReferenceInputTape(fixture([row(0, aim), row(0, down), row(1, up)]));
    const state = { mode: 'flight', tick: 91, input: {}, player: { targetId: 5 },
      run: { kind: 'survival', arenaId: 'helios_core', seed: 123, wave: 12, phase: 'active' } };
    const context = { state, suppressInputWrite: (path) => tape.suppressLiveInputWrite(state, 1, path) };
    const delivered = [];
    for (const targetId of tickedTargets) {
      state.tick++;
      const input = { t: 'input', p: { input: null, writes: [
        { path: 'player.targetId', value: targetId },
        { path: 'input.autoAim', value: { targetId } },
        { path: 'ui.objectSelection', value: { id: targetId } },
        { path: 'input.blocked', value: false },
      ] } };
      assert.equal(applySimCommandEnvelope(input, context).foldCount, 1);
      tape.apply(state, 1, (descriptor) => delivered.push(descriptor));
      assert.equal(state.player.targetId, null);
      assert.equal(state.input.autoAim, null);
      assert.equal(state.ui.objectSelection, null);
    }
    state.run.phase = 'draft';
    const live = { t: 'input', p: { input: null, writes: [{ path: 'player.targetId', value: 7 }] } };
    assert.equal(applySimCommandEnvelope(live, context).foldCount, 1);
    assert.equal(state.player.targetId, 7);
    return delivered;
  }
  assert.deepEqual(play([3, 7]), play([7, 3]));
});

test('worker tape keeps the same epoch across the run owner’s immutable threat updates', () => {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 123 });
  Object.assign(run, { phase: 'active', arenaId: 'helios_core', wave: 12 });
  const line = { phase: 'idle' };
  const state = { mode: 'flight', tick: 21, run, input: { actions: { massline: line } } };
  const owner = Object.create(runSession);
  owner.init({ state });
  try {
    const tape = createReferenceInputTape(fixture([row(0, down), row(1, up)]));
    const delivered = [];
    tape.apply(state, 1, d => delivered.push(d.type));
    tape.commit(state, () => assert.fail('comparison runs only after the last command'));
    line.phase = 'latched';
    assert.equal(owner.setThreat({ threatBudget: 2, spawnedThreat: 1 }), true);
    assert.notEqual(state.run, run);
    state.tick++;
    tape.apply(state, 1, d => delivered.push(d.type));
    tape.commit(state, () => ({ sha256: 'threat-updated' }));
    assert.deepEqual(delivered, ['keydown', 'keyup']);
    assert.equal(tape.readProgress().status, 'complete');
    assert.equal(tape.readProgress().samples[0].input.at(-1)[0], 'idle', 'sample owns its captured Line state');
  } finally {
    owner.destroy();
  }
});
