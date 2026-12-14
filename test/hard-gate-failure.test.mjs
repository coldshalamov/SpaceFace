// R27 / I18: a hard admission gate has no timer. It opens when its work finishes; a fatal gate
// that fails ends the launch loudly (GATE_FAILED on the one startup-failure screen); a best-effort
// title hand-over item that fails releases quietly. Nothing is ever lifted because a clock ran out.
import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import * as readiness from '../src/render/pipelineReadiness.js';
import { createRevealAdmission, createLoadingPresenter, installLoadingReadiness } from '../src/ui/loadingPresenter.js';

// The title chunk imports no render code, so the game runtime hands the presenter its readiness module.
installLoadingReadiness(readiness);

const {
  registerHardAdmissionGate, pendingHardAdmissionGates, takeHardAdmissionGateFailure,
} = readiness;
// Hard gates live on a render's LoadSession: each test starts from a fresh render.
let R = {};
const freshGates = () => { R = {}; };
const tick = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };

test('there is no gate timer: GATE_SAFETY_MS is gone and a pending gate stays up for ten minutes', async () => {
  freshGates();
  assert.equal('GATE_SAFETY_MS' in readiness, false);
  let clock = 0;
  const admission = createRevealAdmission({ drainCapMs: 500, now: () => clock, readPending: () => 0, readHardPending: () => pendingHardAdmissionGates(R) });
  registerHardAdmissionGate(R, 'foundry-hall', new Promise(() => {}), { generation: 4, fatal: true });
  for (const at of [0, 30_000, 120_000, 600_000]) {
    clock = at;
    assert.equal(admission.settled(), false, `a pending gate holds the veil at ${at} ms`);
  }
  freshGates();
});

test('a resolved gate releases; a rejected fatal gate records one failure and never counts as done work', async () => {
  freshGates();
  let finish;
  registerHardAdmissionGate(R, 'foundry-hall', new Promise((resolve) => { finish = resolve; }), { generation: 7, fatal: true });
  assert.equal(pendingHardAdmissionGates(R, 7), 1);
  finish(); await tick();
  assert.equal(pendingHardAdmissionGates(R, 7), 0);
  assert.equal(takeHardAdmissionGateFailure(R, 7), null);

  registerHardAdmissionGate(R, 'foundry-hall', Promise.reject(Object.assign(new Error('context lost'),
    { code: 'GPU_CONTEXT_LOST' })), { generation: 7, fatal: true });
  await tick();
  const failure = takeHardAdmissionGateFailure(R, 7);
  assert.equal(failure.name, 'foundry-hall');
  assert.equal(failure.error.message, 'context lost');
  assert.equal(takeHardAdmissionGateFailure(R, 7), null, 'a failure is raised once');
});

test('a stale warm-up cannot turn a resident opening into a second failure at reveal', async () => {
  freshGates();
  const work = readiness.registerPostOpeningPipelineGate(R, async () => { throw new Error('program key retired'); });
  await assert.rejects(work, /key retired/);
  assert.equal(takeHardAdmissionGateFailure(R), null);
  assert.equal(pendingHardAdmissionGates(R), 0);
});

test('a best-effort title item that rejects releases and fails nothing', async () => {
  freshGates();
  registerHardAdmissionGate(R, 'title:roster', Promise.reject(new Error('warm failed')));
  await tick();
  assert.equal(pendingHardAdmissionGates(R), 0);
  assert.equal(takeHardAdmissionGateFailure(R), null);
});

test('an abandoned launch does not hold, or fail, a later one', async () => {
  freshGates();
  registerHardAdmissionGate(R, 'foundry-hall', new Promise(() => {}), { generation: 1, fatal: true });
  assert.equal(pendingHardAdmissionGates(R, 2), 0, 'generation 2 does not wait on generation 1');
  registerHardAdmissionGate(R, 'foundry-hall', new Promise(() => {}), { generation: 2, fatal: true });
  assert.equal(pendingHardAdmissionGates(R), 1, 'registering a newer generation retires the older one');
  freshGates();
  registerHardAdmissionGate(R, 'foundry-hall', Promise.reject(new Error('old')), { generation: 1, fatal: true });
  await tick();
  assert.equal(takeHardAdmissionGateFailure(R, 2), null, 'an old launch failure is not this launch failure');
});

function fakeElement() {
  const classes = new Set();
  return {
    textContent: '', style: {}, dataset: {}, attributes: new Map(),
    classList: { add: (v) => classes.add(v), remove: (v) => classes.delete(v), contains: (v) => classes.has(v) },
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
    removeAttribute(name) { this.attributes.delete(name); },
    appendChild() {}, addEventListener() {}, focus() {}, closest() { return null; }, querySelector() { return null; },
  };
}

test('the presenter turns a failed fatal gate into one GATE_FAILED startup failure at the flight reveal', async () => {
  freshGates();
  const rafQueue = new Map();
  let nextRaf = 0;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => { rafQueue.set(++nextRaf, fn); return nextRaf; };
  globalThis.cancelAnimationFrame = (id) => { rafQueue.delete(id); };
  const pump = (frames) => {
    for (let i = 0; i < frames; i += 1) {
      const current = [...rafQueue.values()];
      rafQueue.clear();
      for (const fn of current) fn(i * 16.7);
    }
  };
  const overlay = fakeElement();
  const document = { getElementById: () => overlay, querySelector: () => null, createElement: () => fakeElement() };
  globalThis.document = document;
  const bus = createBus();
  const failures = [];
  bus.on('game:startFailed', (payload) => failures.push(payload));
  const info = { render: { frame: 10 } };
  const render = stageLoadSession({
    renderer: { info }, admissionRunGeneration: 9, 'paint.firstPlayableFrameAt': 10, worldSubmittedFrames: 0,
    pendingPipelineAdmissions: () => 0, pendingHardAdmissions: () => 0,
  });
  R = render;
  const state = { mode: 'loading', render };
  const presenter = createLoadingPresenter({ document, bus, state });
  try {
    bus.emit('game:loadingProgress', { id: 'gpu-resources', progress: 0.9, label: 'Preparing' });
    registerHardAdmissionGate(R, 'foundry-hall', Promise.reject(Object.assign(new Error('The Foundry hall ran out of GPU memory'),
      { code: 'GPU_OUT_OF_MEMORY' })), { generation: 9, fatal: true });
    await tick();
    state.mode = 'flight';
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    info.render.frame = 11;
    pump(4);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].code, 'GATE_FAILED');
    assert.equal(failures[0].stage, 'foundry-hall');
    assert.match(failures[0].error, /Foundry hall/);
    assert.equal(overlay.classList.contains('hidden'), false, 'the veil stays up on the error screen');
    pump(40);
    assert.equal(failures.length, 1, 'raised exactly once');
  } finally {
    presenter.destroy(); delete globalThis.document; freshGates();
    globalThis.requestAnimationFrame = prevRaf; globalThis.cancelAnimationFrame = prevCancel;
  }
});

test('the hall gate rethrows instead of swallowing, and is registered fatal', () => {
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const body = renderer.slice(renderer.indexOf('async _admitFoundryHallForFlight(set)'));
  const hall = body.slice(0, body.indexOf('_settleLeanManifestProof('));
  assert.match(hall, /throw new Error\('The Foundry hall could not be compiled/);
  assert.match(hall, /throw new Error\('The graphics context was lost while the Foundry hall/);
  assert.doesNotMatch(hall, /return null;\s*\r?\n\s*const started/, 'the missing-renderer early null is now a rejection');
});
