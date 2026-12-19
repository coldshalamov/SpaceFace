// X14 — runtime ownership across restarts. Every subscription a runtime's init
// pass installs must retire exactly once, even when a destroy hook throws before
// its own unsubscribe, and even when init itself fails part-way. A second runtime
// built on the same bus must then see each handler exactly once, in order.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createBoundRuntime } from '../src/runtime/createBoundRuntime.js';
import { createSystemLifecycle } from '../src/runtime/registryLifecycle.js';

function listenerCount(bus, event = 'probe') {
  return bus._listeners.get(event)?.size ?? 0;
}

function probeSystem(name, log, opts = {}) {
  return {
    name,
    init(ctx) {
      log.push(`init:${name}`);
      this._unsub = ctx.bus.on('probe', () => { log.push(`hit:${name}`); });
      if (opts.throwAfterSubError) throw opts.throwAfterSubError;
    },
    destroy() {
      log.push(`destroy:${name}`);
      if (opts.throwBeforeUnsub) throw new Error(`destroyfail-${name}`);
      this._unsub?.();
      this._unsub = null;
    },
  };
}

function captureConsoleError(fn) {
  const calls = [];
  const original = console.error;
  console.error = (...args) => { calls.push(args); };
  try {
    fn();
  } finally {
    console.error = original;
  }
  return calls;
}

test('sim lane: partial init failure leaves no handlers on a shared bus', () => {
  const bus = createBus();
  const log = [];
  const failure = new Error('initfail-Broken');
  const A = probeSystem('A', log);
  const Broken = probeSystem('Broken', log, { throwAfterSubError: failure });
  const C = probeSystem('C', log);

  assert.throws(
    () => createBoundRuntime({ systems: [A, Broken, C], bus, seed: 1 }),
    (error) => error === failure,
    'the original init failure must reach the caller unchanged',
  );
  assert.equal(listenerCount(bus), 0,
    'subscriptions from the reached prefix must retire with the failed pass');

  const rt2 = createBoundRuntime({ systems: [A, C], bus, seed: 1 });
  log.length = 0;
  bus.emit('probe');
  assert.deepEqual(log, ['hit:A', 'hit:C'],
    'rebuilt runtime sees each handler once, in registration order, with no ghost from the dead pass');
  rt2.dispose();
});

test('sim lane: throwing destroy retires once, logs, and rebuild delivers once', () => {
  const bus = createBus();
  const log = [];
  const A = probeSystem('A', log);
  const B = probeSystem('B', log, { throwBeforeUnsub: true });
  const C = probeSystem('C', log);

  const rt1 = createBoundRuntime({ systems: [A, B, C], bus, seed: 1 });
  const errors = captureConsoleError(() => { rt1.dispose(); rt1.dispose(); });
  assert.deepEqual(log.filter((entry) => entry.startsWith('destroy:')),
    ['destroy:C', 'destroy:B', 'destroy:A'],
    'reverse teardown runs every hook exactly once despite dispose being called twice');
  assert.ok(errors.length >= 1, 'a throwing destroy must be reported, not swallowed silently');
  assert.equal(listenerCount(bus), 0);

  const rt2 = createBoundRuntime({ systems: [A, B, C], bus, seed: 1 });
  log.length = 0;
  bus.emit('probe');
  assert.deepEqual(log, ['hit:A', 'hit:B', 'hit:C']);
  captureConsoleError(() => rt2.dispose());
});

test('presentation lifecycle: throwing destroy still retires its subscription', () => {
  const bus = createBus();
  const log = [];
  const A = probeSystem('A', log);
  const B = probeSystem('B', log, { throwBeforeUnsub: true });
  const C = probeSystem('C', log);

  const lc1 = createSystemLifecycle({ systems: [A, B, C], context: { bus } });
  lc1.init();
  const errors = captureConsoleError(() => { lc1.destroy(); lc1.destroy(); });
  assert.deepEqual(log.filter((entry) => entry.startsWith('destroy:')),
    ['destroy:A', 'destroy:B', 'destroy:C'],
    'every destroy hook runs once; a throw does not stop later teardowns');
  assert.ok(errors.length >= 1, 'a throwing destroy must be reported, not swallowed silently');
  assert.equal(listenerCount(bus), 0,
    'the throwing system handler must retire even though its unsubscribe never ran');

  const lc2 = createSystemLifecycle({ systems: [A, B, C], context: { bus } });
  lc2.init();
  log.length = 0;
  bus.emit('probe');
  assert.deepEqual(log, ['hit:A', 'hit:B', 'hit:C'],
    'rebuilt registry delivers each handler exactly once');
  captureConsoleError(() => lc2.destroy());
});

test('presentation lifecycle: partial-init rollback retires subscribed-then-threw handlers', () => {
  const bus = createBus();
  const log = [];
  const failure = new Error('initfail-Broken');
  const A = probeSystem('A', log);
  const Broken = probeSystem('Broken', log, { throwAfterSubError: failure, throwBeforeUnsub: true });

  const lc1 = createSystemLifecycle({ systems: [A, Broken], context: { bus } });
  captureConsoleError(() => {
    assert.throws(() => lc1.init(), (error) => error === failure);
  });
  assert.equal(listenerCount(bus), 0,
    'rollback must retire the throwing system handler even though its destroy also threw');

  const lc2 = createSystemLifecycle({ systems: [A], context: { bus } });
  lc2.init();
  log.length = 0;
  bus.emit('probe');
  assert.deepEqual(log, ['hit:A'], 'the dead pass handler must never fire again');
  lc2.destroy();
});

test('presentation lifecycle: async partial init rejects with the original error and retires all', async () => {
  const bus = createBus();
  const log = [];
  const failure = new Error('async-initfail');
  const A = probeSystem('A', log);
  const Broken = probeSystem('Broken', log, { throwAfterSubError: failure, throwBeforeUnsub: true });

  const lifecycle = createSystemLifecycle({ systems: [A, Broken], context: { bus } });
  const errors = [];
  const original = console.error;
  console.error = (...args) => { errors.push(args); };
  try {
    await assert.rejects(lifecycle.initAsync(), (error) => error === failure);
  } finally {
    console.error = original;
  }
  assert.equal(listenerCount(bus), 0);
  bus.emit('probe');
  assert.deepEqual(log.filter((entry) => entry.startsWith('hit:')), []);
});

test('nested dispatch and registration order survive a rebuild', () => {
  const bus = createBus();
  const log = [];
  const outer = {
    name: 'outer',
    init(ctx) {
      ctx.bus.on('outer-ev', () => {
        log.push('outer-1');
        ctx.bus.emit('inner-ev');
        log.push('outer-1-after');
      });
      ctx.bus.on('outer-ev', () => { log.push('outer-2'); });
    },
    destroy() {},
  };
  const inner = {
    name: 'inner',
    init(ctx) { ctx.bus.on('inner-ev', () => { log.push('inner-1'); }); },
    destroy() {},
  };

  const rt1 = createBoundRuntime({ systems: [outer, inner], bus, seed: 1 });
  bus.emit('outer-ev');
  assert.deepEqual(log, ['outer-1', 'inner-1', 'outer-1-after', 'outer-2']);
  rt1.dispose();

  const rt2 = createBoundRuntime({ systems: [outer, inner], bus, seed: 1 });
  log.length = 0;
  bus.emit('outer-ev');
  assert.deepEqual(log, ['outer-1', 'inner-1', 'outer-1-after', 'outer-2'],
    'second runtime preserves nested dispatch and listener order byte-for-byte');
  rt2.dispose();
});

test('async boot leaves subscriptions installed between system initializers with their owner', async () => {
  const bus = createBus();
  const lifecycle = createSystemLifecycle({
    context: { bus }, systems: [probeSystem('first', []), probeSystem('second', [])],
  });
  let hits = 0;
  await lifecycle.initAsync({ onProgress({ completed }) {
    if (completed === 1) bus.on('probe', () => hits++);
  } });
  lifecycle.destroy();
  bus.emit('probe');
  assert.equal(hits, 1);
  assert.equal(listenerCount(bus), 1);
});
