// S09 — pending load/import/save calls on the presentation lane facade settle
// exactly once when the lane dies, even when the failure lands synchronously
// during registration or posting, and late completions from the dead lane
// never touch the replacement lane. Rig seams mirror the card tests:
// save-worker-rpc-settlement (real bus + installed sink, manual FileReader,
// simLaneRuntime incarnation/closed identity) and quit-dead-worker (tracked
// settlements, gated drain).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { installSimCommandSink, uninstallSimCommandSink, laneCommandSink } from '../src/core/simLaneCommands.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';

const flush = () => new Promise(setImmediate);
const listenerCount = (bus, event) => bus._listeners?.get(event)?.size ?? 0;

function track(promise) {
  const row = { settlements: 0, value: undefined, error: undefined, promise: null };
  row.promise = Promise.resolve(promise).then(
    (value) => { row.settlements++; row.value = value; },
    (error) => { row.settlements++; row.error = error; },
  );
  return row;
}

function makeRig(t, { generation = 7 } = {}) {
  const bus = createBus();
  const state = createGameState(4242);
  if (generation !== undefined) state.render.admissionRunGeneration = generation;
  const identity = { incarnation: 1, closed: false };
  const drain = { calls: 0, rows: [] };
  const ctx = {
    state,
    bus,
    helpers: { drainSaveWriter: async () => { drain.calls++; return drain.rows; } },
    simLaneRuntime: {
      get incarnation() { return identity.incarnation; },
      runner: { isClosed: () => identity.closed },
    },
  };
  const previousSink = laneCommandSink();
  t.after(() => {
    uninstallSimCommandSink();
    if (previousSink) installSimCommandSink(previousSink);
  });
  return { bus, state, ctx, identity, drain, save: createLaneSystemFacade(ctx)('save') };
}

// Lane death as failLane performs it: the runner closes first, then the
// failure fact is emitted on the bus the facade subscribed to.
function switchLane(r, reason = 'sim worker died') {
  r.identity.closed = true;
  r.identity.incarnation += 1;
  r.bus.emit('sim:laneFailed', { error: reason, site: 'night-s09-switch' });
}

function installNewLane(r) {
  const identity = { incarnation: r.identity.incarnation + 1, closed: false };
  const lane = {
    get incarnation() { return identity.incarnation; },
    runner: { isClosed: () => identity.closed },
  };
  r.ctx.simLaneRuntime = lane;
  r.identity = identity;
  return lane;
}

function installReader(t) {
  const original = globalThis.FileReader;
  const readers = [];
  globalThis.FileReader = class {
    readAsText(file) {
      if (file?.throwOnRead) throw new Error('read exploded');
      this.file = file;
      readers.push(this);
    }
  };
  t.after(() => {
    if (original === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = original;
  });
  return readers;
}

// A bus whose sim:laneFailed registration delivers the failure synchronously
// while bus.on(...) is still on the stack (handler added, off fn not yet
// returned to the caller).
function armFailureDuringRegistration(r) {
  const realOn = r.bus.on.bind(r.bus);
  r.bus.on = (event, fn) => {
    const off = realOn(event, fn);
    if (event === 'sim:laneFailed') {
      r.bus.emit('sim:laneFailed', { error: 'sync registration failure' });
    }
    return off;
  };
  return () => { r.bus.on = realOn; };
}

test('(i)+(ii) lane switch settles pending load, durable write, quit and import exactly once', async t => {
  const r = makeRig(t);
  const readers = installReader(t);
  const admissions = [];
  const unhandled = [];
  const onUnhandled = (error) => unhandled.push(error);
  process.on('unhandledRejection', onUnhandled);
  t.after(() => process.removeListener('unhandledRejection', onUnhandled));
  installSimCommandSink((descriptor) => {
    admissions.push(descriptor);
    return new Promise(() => {}); // the sink never answers: only retirement can settle these
  });

  const loadT = track(r.save.load('quick'));
  const writeT = track(r.save.save('quick'));
  const quitT = track(r.save.prepareForQuit());
  const callbacks = [];
  r.save.importFile({ text: '{"fixture":"old"}' }, (ok) => callbacks.push(ok), 'slot');
  const reader = readers.at(-1);
  await flush();

  assert.equal(loadT.settlements, 0);
  assert.equal(writeT.settlements, 0);
  assert.equal(quitT.settlements, 0);
  assert.deepEqual(callbacks, []);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 4, 'one retire subscription per pending call');
  assert.equal(listenerCount(r.bus, 'save:durabilitySettled'), 2);

  switchLane(r);
  await flush();

  assert.equal(loadT.settlements, 1);
  assert.equal(loadT.value, false);
  assert.equal(writeT.settlements, 1);
  assert.deepEqual(writeT.value, { ok: false, reason: 'sim worker died' });
  assert.equal(quitT.settlements, 1);
  assert.deepEqual(quitT.value, { ok: false, reason: 'sim worker died' });
  assert.equal(r.drain.calls, 0, 'a lane-failed quit never reaches the writer drain');
  assert.deepEqual(callbacks, [false], 'import settled at the switch, not at read completion');
  assert.equal(admissions.some((d) => d.op === 'saveImport'), false);
  assert.equal(reader.onload, null, 'reader handlers retired with the import');
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0, 'subscriptions retired with their tokens');
  assert.equal(listenerCount(r.bus, 'save:durabilitySettled'), 0);
  assert.deepEqual(unhandled, []);
});

test('(iii) late FileReader completion and late import ack after retire touch nothing', async t => {
  const r = makeRig(t);
  const readers = installReader(t);
  const sent = [];
  let ackGate = null;
  installSimCommandSink((descriptor) => {
    sent.push(descriptor);
    ackGate = Promise.withResolvers();
    return ackGate.promise;
  });

  // Retire while the read itself is still gated, then complete it late
  // through the handler references captured before retirement.
  const callbacksA = [];
  r.save.importFile({ text: '{"a":1}' }, (ok) => callbacksA.push(ok), 's1');
  const readerA = readers.at(-1);
  const lateOnload = readerA.onload;
  const lateOnerror = readerA.onerror;
  switchLane(r, 'lane died');
  assert.deepEqual(callbacksA, [false]);
  readerA.result = '{"a":1}';
  lateOnload();
  lateOnerror(new Error('late read failure'));
  await flush();
  assert.deepEqual(callbacksA, [false], 'no second callback from the dead read');
  assert.equal(sent.length, 0, 'no saveImport posted to the successor lane');

  // Retire while the saveImport ack is gated, then deliver a success ack.
  installNewLane(r);
  const callbacksB = [];
  r.save.importFile({ text: '{"b":2}' }, (ok) => callbacksB.push(ok), 's2');
  const readerB = readers.at(-1);
  readerB.result = '{"b":2}';
  readerB.onload();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op, 'saveImport');
  switchLane(r, 'second lane died');
  assert.deepEqual(callbacksB, [false]);
  ackGate.resolve({ ok: true, result: { ok: true, result: true } });
  await flush();
  assert.deepEqual(callbacksB, [false], 'a late success ack cannot flip the retired verdict');
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
});

test('(iv) thrown post settles load, import and durable save once with cleanup complete', async t => {
  const r = makeRig(t);
  const readers = installReader(t);
  installSimCommandSink(() => { throw new Error('sink exploded'); });

  assert.deepEqual(await r.save.save('quick'), { ok: false, reason: 'sink exploded' });
  assert.deepEqual(await r.save.prepareForQuit(), { ok: false, reason: 'sink exploded' });
  assert.equal(r.drain.calls, 0);
  assert.equal(listenerCount(r.bus, 'save:durabilitySettled'), 0);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);

  // The load contract is boolean: a refused post is a false verdict, not a rejection.
  assert.equal(await r.save.load('quick'), false);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);

  // Import post throws inside the read completion.
  const callbacks = [];
  r.save.importFile({ text: '{}' }, (ok) => callbacks.push(ok));
  const reader = readers.at(-1);
  reader.result = '{}';
  reader.onload();
  assert.deepEqual(callbacks, [false]);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);

  // The read itself refuses synchronously.
  const readCallbacks = [];
  r.save.importFile({ throwOnRead: true, text: '{}' }, (ok) => readCallbacks.push(ok));
  assert.deepEqual(readCallbacks, [false]);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
});

test('(iv) a throwing FileReader constructor still settles the import callback', async t => {
  const r = makeRig(t);
  const original = globalThis.FileReader;
  globalThis.FileReader = class {
    constructor() { throw new Error('reader unavailable'); }
  };
  t.after(() => {
    if (original === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = original;
  });
  installSimCommandSink(() => Promise.resolve({ ok: true, result: { ok: true, result: true } }));
  const callbacks = [];
  r.save.importFile({ text: '{}' }, (ok) => callbacks.push(ok));
  assert.deepEqual(callbacks, [false]);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
});

test('(v) lane failure during durable registration settles, posts nothing, leaks no subscription', async t => {
  const r = makeRig(t);
  const admissions = [];
  installSimCommandSink((descriptor) => {
    admissions.push(descriptor);
    return Promise.resolve({ ok: true, result: { ok: true, pending: true } });
  });
  const disarm = armFailureDuringRegistration(r);
  try {
    assert.deepEqual(await r.save.save('quick'), { ok: false, reason: 'sync registration failure' });
  } finally { disarm(); }
  assert.equal(admissions.length, 0, 'nothing posted to the dead lane');
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0, 'subscription retired with its token');
  assert.equal(listenerCount(r.bus, 'save:durabilitySettled'), 0);
});

test('(v) lane failure during load registration settles false and posts nothing', async t => {
  const r = makeRig(t);
  const admissions = [];
  installSimCommandSink((descriptor) => {
    admissions.push(descriptor);
    return Promise.resolve({ ok: true, result: { ok: true, result: true } });
  });
  const disarm = armFailureDuringRegistration(r);
  try {
    assert.equal(await r.save.load('quick'), false);
  } finally { disarm(); }
  assert.equal(admissions.length, 0);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
});

test('(v) lane failure during import registration settles before any read starts', async t => {
  const r = makeRig(t);
  const readers = installReader(t);
  const sent = [];
  installSimCommandSink((descriptor) => {
    sent.push(descriptor);
    return Promise.resolve({ ok: true, result: { ok: true, result: true } });
  });
  const disarm = armFailureDuringRegistration(r);
  const callbacks = [];
  try {
    r.save.importFile({ text: '{}' }, (ok) => callbacks.push(ok));
  } finally { disarm(); }
  assert.deepEqual(callbacks, [false]);
  assert.equal(readers.length, 0, 'the read never started on the dead lane');
  assert.equal(sent.length, 0);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
});

test('(v) lane failure synchronously during posting settles each facade once', async t => {
  const r = makeRig(t);
  const readers = installReader(t);

  // Durable: the sink fails the lane inside the post itself.
  installSimCommandSink(() => {
    r.identity.closed = true;
    r.bus.emit('sim:laneFailed', { error: 'died at post' });
    return new Promise(() => {});
  });
  assert.deepEqual(await r.save.prepareForQuit(), { ok: false, reason: 'died at post' });
  assert.equal(r.drain.calls, 0);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
  assert.equal(listenerCount(r.bus, 'save:durabilitySettled'), 0);

  // Load: failure inside the post, ack never arrives.
  r.identity.closed = false;
  assert.equal(await r.save.load('quick'), false);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);

  // Import: failure inside the saveImport post, then a success ack arrives
  // anyway — the retired verdict stands.
  r.identity.closed = false;
  installSimCommandSink(() => {
    r.identity.closed = true;
    r.bus.emit('sim:laneFailed', { error: 'died at import post' });
    return Promise.resolve({ ok: true, result: { ok: true, result: true } });
  });
  const callbacks = [];
  r.save.importFile({ text: '{}' }, (ok) => callbacks.push(ok));
  const reader = readers.at(-1);
  reader.result = '{}';
  reader.onload();
  await flush();
  assert.deepEqual(callbacks, [false]);
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
});

test('(vi) repeated failure, late receipts and late read events settle exactly once, silently', async t => {
  const r = makeRig(t);
  const readers = installReader(t);
  const admissions = [];
  installSimCommandSink((descriptor) => {
    admissions.push(descriptor);
    return new Promise(() => {});
  });
  const warnings = [];
  const errors = [];
  const originalWarn = console.warn;
  const originalError = console.error;
  console.warn = (...args) => warnings.push(args);
  console.error = (...args) => errors.push(args);
  try {
    const writeT = track(r.save.save('quick'));
    const loadT = track(r.save.load('quick'));
    const callbacks = [];
    r.save.importFile({ text: '{}' }, (ok) => callbacks.push(ok));
    const reader = readers.at(-1);
    const lateOnload = reader.onload;
    const lateOnerror = reader.onerror;
    const writeToken = admissions.find((d) => d.op === 'saveWrite').args.token;

    switchLane(r, 'first failure');
    switchLane(r, 'second failure');
    r.bus.emit('sim:laneFailed', { error: 'third failure' });
    r.bus.emit('save:durabilitySettled', { token: writeToken, ok: true });
    reader.result = '{}';
    lateOnload();
    lateOnerror(new Error('late'));
    await flush();

    assert.equal(writeT.settlements, 1);
    assert.deepEqual(writeT.value, { ok: false, reason: 'first failure' });
    assert.equal(loadT.settlements, 1);
    assert.equal(loadT.value, false);
    assert.deepEqual(callbacks, [false]);
    assert.equal(r.drain.calls, 0);
    assert.deepEqual(warnings, [], 'no duplicate logs on repeated failure');
    assert.deepEqual(errors, [], 'no duplicate logs on repeated failure');
    assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
    assert.equal(listenerCount(r.bus, 'save:durabilitySettled'), 0);
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }
});

test('(vii) success paths are unchanged for durable receipts, load and import verdicts', async t => {
  const r = makeRig(t);
  const readers = installReader(t);
  const importArgs = [];
  installSimCommandSink((descriptor) => {
    if (descriptor.op === 'saveLoad') {
      return Promise.resolve(descriptor.args.slot === 'good'
        ? { ok: true, result: { ok: true, result: true } }
        : { ok: true, result: { ok: true, result: false } });
    }
    if (descriptor.op === 'saveImport') {
      importArgs.push(descriptor.args);
      return Promise.resolve({ ok: true, result: { ok: true, result: true } });
    }
    if (descriptor.op === 'saveWrite' || descriptor.op === 'savePrepareQuit') {
      const receipt = { token: descriptor.args.token, ok: true, reason: null };
      queueMicrotask(() => r.bus.emit('save:durabilitySettled', receipt));
      return Promise.resolve({ ok: true, result: { ok: true, pending: true } });
    }
    return Promise.resolve({ ok: true, result: { ok: true } });
  });

  assert.equal(await r.save.load('good'), true);
  assert.equal(await r.save.load('missing'), false);

  const write = await r.save.save('quick');
  assert.equal(write.ok, true);
  assert.match(write.token, /^save-durable-/);
  const quit = await r.save.prepareForQuit();
  assert.equal(quit.ok, true);
  assert.equal(r.drain.calls, 1, 'only the matching successful receipt drains the writer');

  const runImport = async (ack) => {
    installSimCommandSink(() => Promise.resolve(ack));
    const callbacks = [];
    r.save.importFile({ text: '{}' }, (ok) => callbacks.push(ok), 'dest');
    const reader = readers.at(-1);
    reader.result = '{}';
    reader.onload();
    await flush();
    return callbacks;
  };
  assert.deepEqual(await runImport({ ok: true, result: { ok: true, result: true } }), [true]);
  assert.deepEqual(await runImport({ ok: true, result: true }), [true], 'legacy boolean owner result still accepted');
  assert.deepEqual(await runImport({ ok: true, result: { ok: true, result: false } }), [true], 'before-code verdict ignores inner result:false: ack.result?.ok===true suffices (before src/runtime/laneSystemFacades.js:196-197)');
  assert.deepEqual(await runImport({ ok: true }), [false], 'a bare ack is never a completed import');
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
  assert.equal(listenerCount(r.bus, 'save:durabilitySettled'), 0);
});

test('(viii) after the switch, old-token completions do not touch the new lane', async t => {
  const r = makeRig(t);
  const readers = installReader(t);
  const oldCalls = [];
  installSimCommandSink((descriptor) => {
    oldCalls.push(descriptor);
    return new Promise(() => {});
  });
  const oldWrite = track(r.save.save('quick'));
  const oldCallbacks = [];
  r.save.importFile({ text: '{"old":1}' }, (ok) => oldCallbacks.push(ok), 'old-slot');
  const oldReader = readers.at(-1);
  const oldOnload = oldReader.onload;
  const oldToken = oldCalls.find((d) => d.op === 'saveWrite').args.token;
  switchLane(r, 'old lane died');
  await flush();
  assert.equal(oldWrite.settlements, 1);
  assert.deepEqual(oldWrite.value, { ok: false, reason: 'old lane died' });
  assert.deepEqual(oldCallbacks, [false]);

  const newLane = installNewLane(r);
  assert.equal(r.ctx.simLaneRuntime, newLane);
  const newCalls = [];
  installSimCommandSink((descriptor) => {
    newCalls.push(descriptor);
    if (descriptor.op === 'savePrepareQuit') {
      const receipt = { token: descriptor.args.token, ok: true, reason: null };
      queueMicrotask(() => r.bus.emit('save:durabilitySettled', receipt));
      return Promise.resolve({ ok: true, result: { ok: true, pending: true } });
    }
    if (descriptor.op === 'saveLoad') return Promise.resolve({ ok: true, result: { ok: true, result: true } });
    if (descriptor.op === 'saveImport') return Promise.resolve({ ok: true, result: { ok: true, result: true } });
    return Promise.resolve({ ok: true });
  });

  // The old lane's late receipt and late read completion arrive while the
  // new lane's quit is pending: neither may settle or reach it.
  const newQuit = track(r.save.prepareForQuit());
  r.bus.emit('save:durabilitySettled', { token: oldToken, ok: true });
  oldReader.result = '{"old":1}';
  oldOnload();
  await newQuit.promise;
  assert.equal(newQuit.settlements, 1);
  assert.equal(newQuit.value.ok, true);
  assert.notEqual(newQuit.value.token, oldToken);
  assert.equal(r.drain.calls, 1, 'only the new lane receipt drained the writer');

  assert.equal(await r.save.load('fresh'), true);
  const newCallbacks = [];
  r.save.importFile({ text: '{"new":1}' }, (ok) => newCallbacks.push(ok), 'new-slot');
  const newReader = readers.at(-1);
  newReader.result = '{"new":1}';
  newReader.onload();
  await flush();
  assert.deepEqual(newCallbacks, [true]);
  assert.deepEqual(oldCallbacks, [false], 'the retired import callback never fires again');
  assert.equal(oldWrite.settlements, 1);
  assert.equal(oldCalls.some((d) => d.op === 'saveImport'), false, 'old read never posted');
  assert.equal(newCalls.some((d) => d.args?.slot === 'old-slot'), false, 'new lane saw none of the old calls');
  assert.equal(r.ctx.simLaneRuntime, newLane, 'facade state still points at the new lane');
  assert.equal(listenerCount(r.bus, 'sim:laneFailed'), 0);
  assert.equal(listenerCount(r.bus, 'save:durabilitySettled'), 0);
});
