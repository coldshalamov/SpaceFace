// BOOT-STAGE-LEDGER: every launch names the wait a player sits through, times it, and leaves the
// table in the session log. The load card reads the earliest open stage; the ledger stays a typed
// array in flight so a step costs no allocation after its name has a slot.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOOT_MARK_NAMES,
  BOOT_STEP_KINDS,
  BOOT_STEP_TABLE,
  LoadStepError,
  LOAD_STEP_LISTS,
  OPENING_ADMISSION_HANDLES,
  bootLedger,
  createBootLedger,
  createLoadSession,
  load,
  watchOpeningHandles,
  writeBootMark,
} from '../src/core/loadSession.js';

function closeSingletonSpans() {
  for (const name of bootLedger.open()) bootLedger.end(name);
}

test('a three-step load writes three spans in order with their kinds and exact times', async () => {
  let now = 0;
  const ledger = createBootLedger(() => now);
  const hooks = {
    plan: async () => { now = 10; },
    bodies: async () => { now = 25; },
    programs: async () => { now = 70; },
  };
  const result = await load(createLoadSession(), 'swarm', hooks, { ledger });
  assert.deepEqual(result, { ok: true, ran: ['plan', 'bodies', 'programs'] });
  assert.deepEqual(ledger.spans(), [
    { name: 'plan', kind: 'compute', startMs: 0, endMs: 10, ms: 10 },
    { name: 'bodies', kind: 'decode', startMs: 10, endMs: 25, ms: 15 },
    { name: 'programs', kind: 'compile', startMs: 25, endMs: 70, ms: 45 },
  ]);
});

test('a step with no hook still gets its zero-length span so the door lists every step', async () => {
  let now = 3;
  const ledger = createBootLedger(() => now);
  const result = await load(createLoadSession(), 'continue', {}, { ledger });
  assert.deepEqual(result, { ok: true, ran: ['save', 'bodies', 'programs'] });
  assert.deepEqual(ledger.spans().map((span) => [span.name, span.kind]), [
    ['save', 'fetch'], ['bodies', 'decode'], ['programs', 'compile'],
  ]);
  for (const span of ledger.spans()) assert.equal(span.ms, 0);
});

test('a hook that returns false closes its span before load throws LoadStepError', async () => {
  const ledger = createBootLedger(() => 0);
  await assert.rejects(
    load(createLoadSession(), 'swarm', { bodies: async () => false }, { ledger }),
    (error) => {
      assert.ok(error instanceof LoadStepError);
      assert.equal(error.stage, 'bodies');
      return true;
    },
  );
  const body = ledger.spans().find((span) => span.name === 'bodies');
  assert.ok(body);
  assert.notEqual(body.endMs, null, 'the failing step is closed, not left open');
});

test('an abort during a hook closes the running span', async () => {
  const session = createLoadSession();
  const ledger = createBootLedger(() => 0);
  const result = await load(session, 'swarm', {
    plan: async () => { session.abort('test'); throw new Error('stopped'); },
  }, { ledger });
  assert.deepEqual(result, { aborted: true, ran: [] });
  assert.equal(ledger.label(), null);
  assert.notEqual(ledger.spans()[0].endMs, null);
});

test('watchOpeningHandles opens a span while the handle runs and never duplicates it', async () => {
  let resolveHandle;
  const pending = new Promise((resolve) => { resolveHandle = resolve; });
  const session = { promises: { pipelinePrecompile: pending } };
  const ledger = createBootLedger(() => 5);
  watchOpeningHandles(session, ledger);
  assert.equal(ledger.label(), 'Compiling shaders');
  assert.equal(ledger.spans().length, 1);
  assert.equal(ledger.spans()[0].endMs, null, 'an in-flight span reads as open, JSON-safe');
  watchOpeningHandles(session, ledger);
  assert.equal(ledger.spans().length, 1, 'a second scan does not add a second span');
  resolveHandle(true);
  await pending;
  await Promise.resolve();
  assert.equal(ledger.label(), null);
  assert.notEqual(ledger.spans()[0].endMs, null);
});

test('watchOpeningHandles closes the span when the handle rejects', async () => {
  let rejectHandle;
  const pending = new Promise((resolve, reject) => { rejectHandle = reject; });
  const session = { promises: { liveScenePresent: pending } };
  const ledger = createBootLedger(() => 5);
  watchOpeningHandles(session, ledger);
  rejectHandle(new Error('admission failed'));
  await pending.catch(() => {});
  await Promise.resolve();
  assert.equal(ledger.label(), null);
  assert.notEqual(ledger.spans()[0].endMs, null);
});

test('every admission handle and every load step names a kind and a plain label', () => {
  const steps = new Set(OPENING_ADMISSION_HANDLES);
  for (const list of Object.values(LOAD_STEP_LISTS)) for (const step of list) steps.add(step);
  for (const step of steps) {
    const row = BOOT_STEP_TABLE[step];
    assert.ok(row, `${step} has a BOOT_STEP_TABLE row`);
    assert.ok(BOOT_STEP_KINDS.includes(row.kind), `${step} kind is one of ${BOOT_STEP_KINDS.join(', ')}`);
    assert.equal(typeof row.label, 'string');
    assert.ok(row.label.trim().length > 0, `${step} has a non-empty label`);
  }
  assert.equal(Object.keys(BOOT_STEP_TABLE).length, steps.size, 'no stray rows');
});

test('begin and end write the stage marks, and writeBootMark accepts only its eight names', () => {
  const recorded = [];
  const originalMark = globalThis.performance.mark;
  try {
    globalThis.performance.mark = (name) => { recorded.push(String(name)); };
    const ledger = createBootLedger(() => 0);
    ledger.begin('bodies', 1);
    ledger.end('bodies', 2);
    for (const name of BOOT_MARK_NAMES) assert.equal(writeBootMark(name), true, name);
    assert.equal(writeBootMark('sf:boot:nope'), false);
  } finally {
    globalThis.performance.mark = originalMark;
  }
  assert.deepEqual(recorded, [
    'sf:boot:step-bodies-start',
    'sf:boot:step-bodies-end',
    ...BOOT_MARK_NAMES,
  ]);
});

test('the session log carries the boot table even before the first frame is recorded', async () => {
  closeSingletonSpans();
  const { ensureHitchRecorder } = await import('../src/core/hitchRecorder.js');
  const frameTruth = {
    events: [],
    noteEvent(kind, detail) { this.events.push({ kind, ...detail }); },
    exportJSON() { return { schema: 'spaceface.frameTruth.v1', columns: { wallMs: [] }, events: [], summary: {} }; },
  };
  const state = { frameTruth, entities: new Map(), entityList: [], entityIndex: { ships: [] } };
  const recorder = ensureHitchRecorder(state, { frameTruth, windowTarget: null, nowMs: () => 1000, devTooling: false });
  bootLedger.begin('bodies', 100);
  bootLedger.end('bodies', 150);
  try {
    const report = recorder.ringReport('read');
    assert.equal(report.frames, 0);
    const span = report.boot.spans.find((row) => row.name === 'bodies');
    assert.ok(span, 'the begun and ended stage is in the report');
    assert.equal(span.kind, 'decode');
    assert.equal(span.ms, 50);
    const written = recorder.writeRing('test');
    assert.ok(written, 'a page with stage spans writes its log even with an empty frame ring');
    assert.ok(written.boot.spans.some((row) => row.name === 'bodies' && row.kind === 'decode'));
  } finally {
    closeSingletonSpans();
  }
});

test('the load card names the open stage, then falls back to the phase word', async () => {
  closeSingletonSpans();
  const { createBus } = await import('../src/core/eventBus.js');
  const { createLoadingPresenter, plainStageLabel } = await import('../src/ui/loadingPresenter.js');
  const el = () => {
    const classes = new Set();
    return {
      textContent: '', style: {}, dataset: {}, attributes: new Map(), parentNode: null,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
    };
  };
  const overlay = el(), label = el(), detail = el(), bar = el(), pct = el(), row = el();
  pct.parentNode = row;
  overlay.classList.add('hidden');
  overlay.style.display = 'none';
  const nodes = new Map([
    ['[data-loading-label]', label], ['[data-loading-detail]', detail],
    ['[data-loading-progress]', bar], ['[data-loading-pct]', pct],
  ]);
  const document = {
    defaultView: { performance: { now: () => 0 } },
    getElementById: (id) => (id === 'boot-overlay' ? overlay : null),
    querySelector: (selector) => nodes.get(selector) || null,
  };
  const bus = createBus();
  const presenter = createLoadingPresenter({ document, bus });
  const stage = { id: 'authored-visuals', progress: 0.5 };
  try {
    bus.emit('game:loadingProgress', stage);
    assert.equal(label.textContent, plainStageLabel(stage), 'no open stage keeps the phase word');

    bootLedger.begin('bodies', 0);
    assert.equal(label.textContent, 'Loading ships', 'an open stage renames the card without a new phase');
    bus.emit('game:loadingProgress', { ...stage, progress: 0.6 });
    assert.equal(label.textContent, 'Loading ships', 'show prefers the running stage');

    bootLedger.end('bodies', 10);
    assert.equal(label.textContent, plainStageLabel(stage), 'the card returns to the phase word when the stage ends');
  } finally {
    closeSingletonSpans();
    presenter.destroy();
  }
});

test('the ledger keeps one slot per name and drops a 33rd distinct name without throwing', () => {
  let now = 0;
  const ledger = createBootLedger(() => now);
  for (let i = 0; i < 10; i++) {
    for (const name of ['plan', 'bodies', 'programs']) {
      ledger.begin(name);
      now += 1;
      ledger.end(name);
      now += 1;
    }
  }
  assert.equal(ledger.spans().length, 3, 'reused names keep three slots, not thirty');
  for (let i = 0; i < 40; i++) ledger.begin(`extra-${i}`, i);
  assert.equal(ledger.spans().length, 32, 'capacity is fixed at 32 spans and overflow is dropped');
  assert.doesNotThrow(() => ledger.spans());
});
