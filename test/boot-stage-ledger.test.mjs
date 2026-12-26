// BOOT-STAGE-LEDGER: every launch names the wait a player sits through, times it, and leaves the
// table in the session log. The load card reads the earliest open stage; the ledger stays a typed
// array in flight so a step costs no allocation after its name has a slot.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOOT_MARK_NAMES,
  BOOT_STEP_KINDS,
  BOOT_STEP_TABLE,
  OPENING_ADMISSION_HANDLES,
  bootLedger,
  createBootLedger,
  createLoadSession,
  watchOpeningHandles,
  writeBootMark,
} from '../src/core/loadSession.js';

// The brief's seven literals, spelled out so a typo in the exported constant cannot pass.
const BOOT_MARK_LITERALS = Object.freeze([
  'sf:boot:worker-evaluated',
  'sf:boot:sim-init',
  'sf:boot:new-game-boot',
  'sf:boot:content-fetched',
  'sf:boot:content-decoded',
  'sf:boot:programs-compiled',
  'sf:boot:programs-after-load',
]);

function closeSingletonSpans() {
  for (const name of bootLedger.open()) bootLedger.end(name);
}

test('the ledger records exact start and end times, in begin order, with the stage kind', () => {
  const ledger = createBootLedger(() => 0);
  ledger.begin('plan', 0);
  ledger.end('plan', 10);
  ledger.begin('bodies', 10);
  ledger.end('bodies', 25);
  ledger.begin('programs', 25);
  ledger.end('programs', 70);
  assert.deepEqual(ledger.spans(), [
    { name: 'plan', kind: 'compute', startMs: 0, endMs: 10, ms: 10 },
    { name: 'bodies', kind: 'decode', startMs: 10, endMs: 25, ms: 15 },
    { name: 'programs', kind: 'compile', startMs: 25, endMs: 70, ms: 45 },
  ]);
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
  const session = { promises: { authoredGpuAdmission: pending } };
  const ledger = createBootLedger(() => 5);
  watchOpeningHandles(session, ledger);
  rejectHandle(new Error('admission failed'));
  await pending.catch(() => {});
  await Promise.resolve();
  assert.equal(ledger.label(), null);
  assert.notEqual(ledger.spans()[0].endMs, null);
});

test('one underlying promise shared by two stages records both rows', async () => {
  let resolveHandle;
  const shared = new Promise((resolve) => { resolveHandle = resolve; });
  const session = { promises: { exactPipelineWarmup: shared, openingSubmission: shared } };
  const ledger = createBootLedger(() => 5);
  watchOpeningHandles(session, ledger);
  assert.deepEqual(ledger.open(), ['exactPipelineWarmup', 'openingSubmission']);
  resolveHandle(true);
  await shared;
  await Promise.resolve();
  assert.deepEqual(ledger.open(), []);
  assert.deepEqual(ledger.spans().map((span) => span.name), ['exactPipelineWarmup', 'openingSubmission']);
});

test('aborting a launch closes the stages it still has open and never starts a dead one', () => {
  const session = createLoadSession();
  session.promises.pipelinePrecompile = new Promise(() => {});
  const ledger = createBootLedger(() => 5);
  watchOpeningHandles(session, ledger);
  assert.equal(ledger.label(), 'Compiling shaders');
  session.abort('replaced');
  assert.equal(ledger.label(), null);
  assert.notEqual(ledger.spans()[0].endMs, null, 'the abandoned wait is no longer reported as running');

  const dead = createLoadSession();
  dead.abort('replaced');
  dead.promises.pipelinePrecompile = new Promise(() => {});
  const after = createBootLedger(() => 5);
  watchOpeningHandles(dead, after);
  assert.equal(after.spans().length, 0, 'a dead launch begins no span');
});

test('a late settlement from an abandoned launch does not close the next launch stage', async () => {
  let resolveFirst;
  const first = new Promise((resolve) => { resolveFirst = resolve; });
  const launch1 = createLoadSession();
  launch1.promises.pipelinePrecompile = first;
  const ledger = createBootLedger(() => 5);
  watchOpeningHandles(launch1, ledger);
  launch1.abort('replaced');
  assert.equal(ledger.label(), null, 'the abandoned wait closed with its launch');

  let resolveSecond;
  const second = new Promise((resolve) => { resolveSecond = resolve; });
  const launch2 = createLoadSession();
  launch2.promises.pipelinePrecompile = second;
  watchOpeningHandles(launch2, ledger);
  assert.equal(ledger.label(), 'Compiling shaders');

  resolveFirst(true);
  await first;
  await Promise.resolve();
  assert.equal(ledger.label(), 'Compiling shaders', 'the next launch stage is still running');
  assert.equal(ledger.spans()[0].endMs, null, 'the abandoned settlement did not truncate it');

  resolveSecond(true);
  await second;
  await Promise.resolve();
  assert.equal(ledger.label(), null);
  launch2.abort('test');
});

test('a second handle for the same stage owns the span, and the older settlement cannot close it', async () => {
  let now = 5;
  let resolveFirst;
  const first = new Promise((resolve) => { resolveFirst = resolve; });
  const session = { promises: { pipelinePrecompile: first } };
  const ledger = createBootLedger(() => now);
  watchOpeningHandles(session, ledger);
  assert.equal(ledger.open().length, 1);
  assert.equal(ledger.spans()[0].startMs, 5);

  now = 9;
  let resolveSecond;
  const second = new Promise((resolve) => { resolveSecond = resolve; });
  session.promises.pipelinePrecompile = second;
  watchOpeningHandles(session, ledger);
  assert.equal(ledger.spans().length, 1, 'the stage keeps one row');
  assert.equal(ledger.spans()[0].startMs, 9, 'the span restarts at the newer handle arrival');
  assert.equal(ledger.spans()[0].endMs, null, 'the newer handle still holds it open');

  resolveFirst(true);
  await first;
  await Promise.resolve();
  assert.equal(ledger.label(), 'Compiling shaders', 'the older settlement does not close the newer wait');
  assert.equal(ledger.spans()[0].endMs, null);

  now = 12;
  resolveSecond(true);
  await second;
  await Promise.resolve();
  assert.equal(ledger.label(), null, 'the newer handle closes the span');
  assert.equal(ledger.spans()[0].endMs, 12);
  assert.equal(ledger.spans()[0].ms, 3);
});

test('the card names the earliest running stage, even after a slot is reused', () => {
  const ledger = createBootLedger(() => 0);
  ledger.begin('bodies', 0);
  ledger.end('bodies', 1);
  ledger.begin('programs', 2);
  ledger.end('programs', 3);
  ledger.begin('programs', 100);
  ledger.begin('bodies', 200);
  assert.equal(ledger.label(), 'Compiling shaders', 'programs has been running longer than bodies');
  ledger.end('programs', 300);
  ledger.end('bodies', 400);
  assert.equal(ledger.label(), null);
});

test('begin open, end never begun, and negative times follow the contract', () => {
  const ledger = createBootLedger(() => 0);
  ledger.begin('bodies', 10);
  ledger.begin('bodies', 20);
  assert.equal(ledger.spans()[0].startMs, 10, 'begin of an open stage is a no-op');
  assert.equal(ledger.end('never-begun', 30), false, 'end of a never-begun stage is a no-op');
  ledger.end('bodies', 40);
  assert.equal(ledger.spans()[0].ms, 30);
  ledger.begin('bodies', -5);
  ledger.end('bodies', 5);
  assert.equal(ledger.spans()[0].startMs, 0, 'a negative start clamps to zero');
  assert.equal(ledger.spans()[0].ms, 5);
});

test('every admission handle and door word names a kind and a plain label', () => {
  // The door's ordered step lists were removed at HEAD (they were an unwired second gate); their
  // vocabulary stays in the table so a stage that owns one of these words still gets a plain label.
  for (const step of [...OPENING_ADMISSION_HANDLES, 'plan', 'sim', 'save', 'bodies', 'programs']) {
    const row = BOOT_STEP_TABLE[step];
    assert.ok(row, `${step} has a BOOT_STEP_TABLE row`);
    assert.ok(BOOT_STEP_KINDS.includes(row.kind), `${step} kind is one of ${BOOT_STEP_KINDS.join(', ')}`);
    assert.equal(typeof row.label, 'string');
    assert.ok(row.label.trim().length > 0, `${step} has a non-empty label`);
  }
});

test('begin and end write the stage marks, and writeBootMark accepts only its seven names', () => {
  const recorded = [];
  const originalMark = globalThis.performance.mark;
  try {
    globalThis.performance.mark = (name) => { recorded.push(String(name)); };
    const ledger = createBootLedger(() => 0);
    ledger.begin('bodies', 1);
    ledger.end('bodies', 2);
    assert.deepEqual([...BOOT_MARK_NAMES], BOOT_MARK_LITERALS,
      'the exported list matches the brief verbatim');
    for (const name of BOOT_MARK_LITERALS) assert.equal(writeBootMark(name), true, name);
    assert.equal(writeBootMark('sf:boot:nope'), false);
  } finally {
    globalThis.performance.mark = originalMark;
  }
  assert.deepEqual(recorded, [
    'sf:boot:step-bodies-start',
    'sf:boot:step-bodies-end',
    ...BOOT_MARK_LITERALS,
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

test('the presenter starts the ledger watch from its frame loop, before the wait ends', async () => {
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
  const session = createLoadSession();
  let resolveHandle;
  session.promises.pipelinePrecompile = new Promise((resolve) => { resolveHandle = resolve; });
  const bus = createBus();
  const presenter = createLoadingPresenter({ document, bus, state: { render: { loadSession: session } } });
  const stage = { id: 'authored-visuals', progress: 0.5 };
  try {
    bus.emit('game:loadingProgress', stage);
    assert.equal(label.textContent, 'Compiling shaders', 'the frame loop watches the live session and names its wait');
    resolveHandle(true);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(label.textContent, plainStageLabel(stage), 'the card returns to the phase word when the wait settles');
  } finally {
    closeSingletonSpans();
    presenter.destroy();
    session.abort('test');
  }
});

test('pipeline legs are separate stages, so shader time is never charged with the rest', () => {
  // LOAD-16: root enumeration, texture upload, shadow warming and shader compile each own a
  // named span. None of them is the legacy pipelinePrecompile/exactPipelineWarmup handle.
  const legs = ['root-enumeration', 'texture-upload', 'shadow-warm', 'shader-compile'];
  for (const leg of legs) {
    const row = BOOT_STEP_TABLE[leg];
    assert.ok(row, `${leg} has a BOOT_STEP_TABLE row`);
    assert.equal(typeof row.label, 'string');
    assert.ok(row.label.trim().length > 0, `${leg} has a plain label`);
  }
  assert.equal(BOOT_STEP_TABLE['root-enumeration'].kind, 'compute');
  assert.equal(BOOT_STEP_TABLE['texture-upload'].kind, 'upload');
  assert.equal(BOOT_STEP_TABLE['shadow-warm'].label, 'Warming the lights');
  assert.notEqual(BOOT_STEP_TABLE['shader-compile'], BOOT_STEP_TABLE.pipelinePrecompile,
    'shader compile is its own span, not the whole pipeline handle');
  const ledger = createBootLedger(() => 0);
  ledger.begin('root-enumeration', 0);
  ledger.end('root-enumeration', 30);
  ledger.begin('texture-upload', 30);
  ledger.end('texture-upload', 80);
  ledger.begin('shader-compile', 80);
  ledger.end('shader-compile', 200);
  ledger.begin('shadow-warm', 200);
  ledger.end('shadow-warm', 260);
  const spans = Object.fromEntries(ledger.spans().map((span) => [span.name, span]));
  assert.equal(spans['root-enumeration'].ms, 30);
  assert.equal(spans['texture-upload'].ms, 50);
  assert.equal(spans['shader-compile'].ms, 120, 'compile time excludes enumeration and upload');
  assert.equal(spans['shadow-warm'].ms, 60);
  ledger.begin('texture-upload', 300);
  assert.equal(ledger.label(), 'Loading pictures', 'the card names the upload leg while it runs');
  ledger.end('texture-upload', 340);
  assert.equal(ledger.label(), null);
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
