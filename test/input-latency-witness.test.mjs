import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { installInputLatencyWitness, summarizeInputLatency } from '../scripts/measure-input-latency.mjs';

test('latency witness requires trusted new input and a brighter accepted same-life nozzle', () => {
  let time = 0;
  const events = new Map();
  const player = { id: 5, alive: true, occupantGeneration: 4 };
  const render = stageLoadSession({ frameCap: 60, 'paint.firstPlayableFrameAt': 0, admissionRunGeneration: 2, presentedContextGeneration: 1, worldSubmittedFrames: 0 });
  const state = { timeScale: 1, mode: 'flight', playerId: 5, input: { moveZ: 0 }, render,
    entities: new Map([[5, player]]), run: { ruleset: 'swarm', phase: 'active', arenaId: 'helios_core', wave: 1, retireToken: 1 } };
  const uniforms = { uDrive: { value: 0 }, uOpacity: { value: 1 }, uRadiance: { value: 1 } };
  const mesh = { visible: true, parent: {}, userData: { presentationOccupantGeneration: 4 } };
  const stream = { _owner: player, group: { visible: true, parent: {} },
    _throat: { visible: true, count: 1, material: { uniforms } } };
  let holdPlate = null;
  const document = {
    visibilityState: 'visible', getElementById: name => name === 'sf-world-hold' ? holdPlate : null,
    addEventListener: (name, callback) => events.set(name, callback),
    removeEventListener: name => events.delete(name),
  };
  const window = {
    SF: { state, registry: new Map([['render', { _meshes: new Map([[5, mesh]]) }], ['vfx', { _energy: { plasmaStream: stream } }]]) },
    addEventListener: (name, callback) => events.set(name, callback),
    removeEventListener: name => events.delete(name),
  };
  const key = (name, isTrusted = true) => events.get(name)({ code: 'KeyW', isTrusted, timeStamp: time });
  const draw = (glow, gap = 17) => {
    time += gap;
    render.worldSubmittedFrames++;
    uniforms.uDrive.value = glow;
    window.__SF_WORLD_DRAW_WITNESS__(render);
  };

  assert.equal(runInNewContext(`(${installInputLatencyWitness})({ rate: 60 })`, {
    window, document, performance: { now: () => time },
  }), 'armed');
  const witness = window.__SF_INPUT_LATENCY_WITNESS__;
  draw(0.040);
  draw(0.035);
  holdPlate = {};
  assert.equal(witness.ready(), false, 'a launch hold plate blocks arming without poisoning the witness');
  assert.equal(witness.status().reason, 'flight-held');
  holdPlate = null;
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
  assert.equal(witness.take().latencyMs, 51);

  key('keyup', false);
  state.input.moveZ = 0;
  draw(0.21);
  draw(0.21);
  assert.equal(witness.ready(), false, 'synthetic release cannot rearm the witness');
  key('keyup');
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
  holdPlate = {};
  assert.equal(witness.status().reason, 'fight-changed', 'sticky interruption wins over a transient gate reason');
  const finished = witness.finish();
  assert.equal(finished.interruption, 'fight-changed');
  assert.equal(finished.releaseBaseline.keyHeld, true);
  assert.equal(finished.releaseBaseline.lastAcceptedMoveZ, 1);
  assert.equal(finished.releaseBaseline.lastValidGlow, 0.98);
  assert.equal(finished.releaseBaseline.neutralDraws, 0);
  assert.equal(window.__SF_WORLD_DRAW_WITNESS__, undefined);
  assert.equal(events.size, 0);
});

test('adventure latency witness measures thrust without Swarm-only run fields and catches sector change', () => {
  let time = 0;
  const events = new Map();
  const player = { id: 5, alive: true, occupantGeneration: 7 };
  const render = stageLoadSession({ frameCap: 60, 'paint.firstPlayableFrameAt': 0, admissionRunGeneration: 2, presentedContextGeneration: 1, worldSubmittedFrames: 0 });
  const world = { currentSectorId: 'sector_helios_prime' };
  const state = { timeScale: 1, mode: 'flight', playerId: 5, input: { moveZ: 0 }, render, world,
    entities: new Map([[5, player]]), run: { kind: 'adventure', ruleset: null, phase: 'inactive' } };
  const uniforms = { uDrive: { value: 0 }, uOpacity: { value: 1 }, uRadiance: { value: 1 } };
  const mesh = { visible: true, parent: {}, userData: { presentationOccupantGeneration: 7 } };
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
  const key = (name, isTrusted = true) => events.get(name)({ code: 'KeyW', isTrusted, timeStamp: time });
  const draw = (glow) => {
    time += 17;
    render.worldSubmittedFrames++;
    uniforms.uDrive.value = glow;
    window.__SF_WORLD_DRAW_WITNESS__(render);
  };
  assert.equal(runInNewContext(`(${installInputLatencyWitness})({ rate: 60, scope: 'adventure' })`, {
    window, document, performance: { now: () => time },
  }), 'armed');
  const witness = window.__SF_INPUT_LATENCY_WITNESS__;
  draw(0.04);
  draw(0.035);
  assert.equal(witness.ready(), true);
  assert.equal(witness.status().reason, null);
  witness.arm();
  key('keydown');
  state.input.moveZ = 1;
  draw(0.02);
  draw(0.24);
  assert.equal(witness.take().latencyMs, 34);
  key('keyup');
  state.input.moveZ = 0;
  state.world = { currentSectorId: 'sector_ceres_belt' };
  assert.equal(witness.result().reason, 'fight-changed');
  assert.equal(witness.finish().interruption, 'fight-changed');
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
  assert.equal(interrupted.unattempted, 1);
  assert.equal(interrupted.cadenceQualified, false);
  assert.equal(interrupted.meetsTargets, false);
  assert.equal(interrupted.releaseBaseline, releaseBaseline);

  const complete = summarizeInputLatency({ rate: 60, requested: 18, samples: samples.slice(0, 18),
    intervals: [16.6, 16.7, 16.8], settings });
  assert.equal(complete.p95Ms, 20);
  assert.equal(complete.meetsTargets, true);
});
