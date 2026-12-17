import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createInputCommandHistory,
  createInputCommandSnapshotQueue,
  createInputCommandSnapshotRecord,
  projectInputCommandRecord,
} from '../src/core/inputCommandSnapshot.js';

function commandInput() {
  return {
    moveX: 0.75,
    moveZ: -0.25,
    turnIntent: 0.5,
    boost: true,
    brake: false,
    fire: true,
    fireGroup: 1,
    autoFire: true,
    aimIntentActive: true,
    deployCountermeasure: true,
    aimWorld: { x: 120, z: -48 },
    aimAngle: 1.25,
    mouseNdc: { x: 0.2, y: -0.4 },
    pointerScreen: { x: 640, y: 360, active: true },
    tetherMode: 'nearest',
    autoTargetVector: {
      active: true,
      screenX: 2,
      screenY: 3,
      worldX: 4,
      worldZ: 5,
      magnitude: 0.8,
    },
    travelDrive: {
      state: 'engaged',
      cap: 240,
      ceiling: 420,
      rampMult: 1.2,
      spoolT: 0.75,
      cooldownT: 0,
      engagedT: 2,
      breakReason: null,
    },
    actions: {
      brake: false,
      cruise: true,
      tetherFire: true,
      tetherCut: false,
      reelDelta: -0.5,
      scanPulse: true,
      bulletTime: true,
      travelBurn: false,
      massline: {
        phase: 'line-control',
        latch: false,
        cut: false,
        lineControl: true,
        lineLength: -0.5,
        reelIn: 0.5,
        payOut: 0,
        orbitDirection: 0.25,
        pump: true,
        buffered: false,
        source: 'keyboard',
      },
    },
  };
}

test('InputCommandSnapshot is immutable, detached, exact-target, and consumed once', () => {
  const queue = createInputCommandSnapshotQueue(2);
  const input = commandInput();
  const record = createInputCommandSnapshotRecord();
  queue.reserve(1, 42, 3);
  queue.capture(1, input, 42);

  input.moveX = -1;
  input.aimIntentActive = false;
  input.aimWorld.x = -999;
  input.actions.scanPulse = false;
  input.actions.massline.phase = 'mutated';
  input.autoTargetVector.worldX = -300;

  let retainedReader = null;
  let retainedToken = 0;
  queue.consume(1, (reader, token) => {
    retainedReader = reader;
    retainedToken = token;
    reader.copyTo(token, record);
    assert.equal(record.sequence, 1);
    assert.equal(record.targetTick, 42);
    assert.equal(record.lifecycleGeneration, 3);
    assert.equal(record.axes.moveX, 0.75);
    assert.equal(record.aimIntentActive, true);
    assert.equal(record.axes.aimWorldX, 120);
    assert.equal(record.actions.scanPulse, true);
    assert.equal(record.massline.phase, 'line-control');
    assert.equal(record.travelDrive.ceiling, 420);
    assert.equal(record.autoTarget.worldX, 4);
    assert.ok(Object.isFrozen(reader));
    assert.throws(() => { reader.read = null; }, TypeError);
  });

  assert.throws(
    () => retainedReader.read(retainedToken, 'metadata', 'sequence'),
    /lease is no longer active/,
  );
  assert.throws(() => queue.consume(1), /is not pending/);
  assert.deepEqual(queue.getDiagnostics(), {
    capacity: 2,
    pending: 0,
    lastReservedSequence: 1,
    lastReservedTargetTick: 42,
    lastConsumedSequence: 1,
    reserveCount: 1,
    capturedCount: 1,
    consumedCount: 1,
    cancelledCount: 0,
    overflowCount: 0,
    orderErrorCount: 1,
    consumerErrorCount: 0,
  });
});

test('InputCommandSnapshot normalizes absent aim intent to false', () => {
  const queue = createInputCommandSnapshotQueue(1);
  const input = commandInput();
  delete input.aimIntentActive;
  const record = createInputCommandSnapshotRecord();

  queue.publish(1, 1, 0, input);
  queue.consume(1, (reader, token) => reader.copyTo(token, record));

  assert.equal(record.aimIntentActive, false);
});

test('expired InputCommandSnapshot lease cannot revive when its ring slot is reused', () => {
  const queue = createInputCommandSnapshotQueue(1);
  let oldReader = null;
  let oldToken = 0;
  queue.publish(1, 1, 0, commandInput());
  queue.consume(1, (reader, token) => {
    oldReader = reader;
    oldToken = token;
  });

  queue.publish(2, 2, 0, commandInput());
  queue.consume(2, (reader, token) => {
    assert.equal(reader.read(token, 'metadata', 'sequence'), 2);
    assert.throws(
      () => oldReader.read(oldToken, 'metadata', 'sequence'),
      /lease is no longer active/,
    );
  });
});

test('recursive InputCommandSnapshot consumption is rejected without corrupting the ring', () => {
  const queue = createInputCommandSnapshotQueue(1);
  queue.publish(1, 1, 0, commandInput());
  const consumerError = queue.consume(1, () => {
    assert.throws(() => queue.consume(1), /order mismatch/);
  });

  assert.equal(consumerError, null);
  assert.equal(queue.getDiagnostics().pending, 0);
  assert.equal(queue.getDiagnostics().consumedCount, 1);
  assert.equal(queue.getDiagnostics().orderErrorCount, 1);
});

test('InputCommandSnapshot reservation rejects target mismatch and rolls back for retry', () => {
  const queue = createInputCommandSnapshotQueue(1);
  queue.reserve(1, 7, 0);
  assert.throws(() => queue.capture(1, commandInput(), 8), /target mismatch/);
  assert.equal(queue.cancel(1), true);

  queue.publish(1, 7, 0, commandInput());
  queue.consume(1);
  assert.equal(queue.getDiagnostics().lastConsumedSequence, 1);
  assert.equal(queue.getDiagnostics().cancelledCount, 1);
});

test('InputCommandSnapshot queue overflow is explicit and target ticks may rewind across restore', () => {
  const queue = createInputCommandSnapshotQueue(1);
  queue.publish(1, 100, 0, commandInput());
  assert.throws(() => queue.reserve(2, 101, 0), /queue overflow/);
  assert.equal(queue.getDiagnostics().overflowCount, 1);
  queue.consume(1);

  queue.publish(2, 4, 1, commandInput());
  queue.consume(2, (reader, token) => {
    assert.equal(reader.read(token, 'metadata', 'targetTick'), 4);
    assert.equal(reader.read(token, 'metadata', 'lifecycleGeneration'), 1);
  });
});

test('the worker publishes commands after input update and before downstream mutation', async () => {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  const host = await createSimTestHost({ seed: 47 });
  try {
    const order = [];
    // Instrumentation only: wrap the real input owner, the real wire boundary
    // (host.tickBoundary, the object the worker turn hands to runtime.step),
    // and the first post-input owner (autoTargetAssist, next in
    // PRODUCTION_UPDATE_ORDER after input). Their real bodies still run.
    const input = host.input;
    const realUpdate = input.update.bind(input);
    input.update = (dt, state) => {
      order.push('input:update');
      realUpdate(dt, state);
      state.input.moveX = 0.5;
      state.input.actions.scanPulse = true;
    };
    const boundary = host.host.tickBoundary;
    const realPublish = boundary.publishInputCommand;
    boundary.publishInputCommand = (published, tick, stamp) => {
      order.push('input:published');
      return realPublish(published, tick, stamp);
    };
    const downstream = host.registry.get('autoTargetAssist');
    assert.ok(downstream && typeof downstream.update === 'function', 'the first post-input owner is live on the worker host');
    const realDownstream = downstream.update.bind(downstream);
    downstream.update = (dt, state) => {
      const result = realDownstream(dt, state);
      order.push('downstream');
      state.input.moveX = -0.9;
      state.input.actions.scanPulse = false;
      return result;
    };
    try {
      // Mirror the parent case's generation: the worker stamps its current
      // lifecycle generation onto the consumed snapshot.
      host.host.lifecycleGeneration = 5;
      const before = host.state.tick;
      const reply = await host.send(1);
      assert.equal(reply.stepsExecuted, 1);
      assert.equal(host.state.tick, before + 1);
      assert.equal(reply.inputPublishes.length, 1);
      assert.equal(reply.inputPublishes[0].actualTick, before + 1);
      const captured = host.host.inputHistory.newest();
      assert.equal(captured.tick, before + 1);
      assert.equal(captured.lifecycleGeneration, 5);
      assert.equal(captured.data.axes.moveX, 0.5);
      assert.equal(captured.data.actions.scanPulse, true);
      // Consumption is the main lane's job (applyLaneInputPublishes in
      // simLaneMain.js publishes each reply row into its snapshot queue and
      // consumes it); replay that consumption here from the reply row so the
      // fourth position in the order is observed, not assumed.
      const queue = createInputCommandSnapshotQueue(1);
      const record = createInputCommandSnapshotRecord();
      const observed = [];
      for (const pub of reply.inputPublishes) {
        queue.publish(1, pub.actualTick, host.host.lifecycleGeneration ?? 0, pub.input);
        queue.consume(1, (reader, token) => {
          order.push('input:consumed');
          reader.copyTo(token, record);
          observed.push({
            sequence: record.sequence,
            targetTick: record.targetTick,
            generation: record.lifecycleGeneration,
            moveX: record.axes.moveX,
            scanPulse: record.actions.scanPulse,
          });
        });
      }
      assert.deepEqual(order, ['input:update', 'input:published', 'downstream', 'input:consumed']);
      assert.deepEqual(observed, [{
        sequence: 1,
        targetTick: before + 1,
        generation: 5,
        moveX: 0.5,
        scanPulse: true,
      }]);
      // The published row was cloned at publish time: the downstream mutation
      // is visible on the live input and absent from the published command.
      assert.equal(host.state.input.moveX, -0.9);
      assert.equal(host.state.input.actions.scanPulse, false);
      assert.equal(reply.inputPublishes[0].input.moveX, 0.5);
      assert.equal(reply.inputPublishes[0].input.actions.scanPulse, true);
    } finally {
      input.update = realUpdate;
      boundary.publishInputCommand = realPublish;
      downstream.update = realDownstream;
    }
    const second = await host.send(1);
    assert.equal(second.stepsExecuted, 1);
    assert.equal(second.inputPublishes.length, 1);
    assert.equal(second.inputPublishes[0].actualTick, host.state.tick);
    assert.ok(second.inputPublishes[0].input.actions, 'the published command carries the live action surface');
  } finally { host.dispose(); }
});

test('a stepped-but-frozen docked tick still publishes its input snapshot', async () => {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  const host = await createSimTestHost({ seed: 47 });
  try {
    host.state.ui.docked = true;
    const before = { tick: host.state.tick, simTime: host.state.simTime };
    const reply = await host.send(1);
    assert.equal(reply.stepsExecuted, 1);
    assert.equal(host.state.tick, before.tick + 1, 'the consumed step still counts as a step');
    assert.equal(host.state.simTime, before.simTime, 'a frozen step must not advance the simulation clock');
    assert.equal(reply.inputPublishes.length, 1, 'the consumed step still publishes its input snapshot');
  } finally { host.dispose(); }
});

test('a captured reel axis reaches the projected tape frame instead of silently zeroing', () => {
  const queue = createInputCommandSnapshotQueue(1);
  const record = createInputCommandSnapshotRecord();
  // commandInput() carries actions.reelDelta = -0.5 (reel-in) with no massline-group reelDelta —
  // the shape input.js publishes every tick (acts.reelDelta from lineLength or the dedicated axis).
  queue.publish(1, 3, 0, commandInput());
  queue.consume(1, (reader, token) => reader.copyTo(token, record));

  const frame = projectInputCommandRecord(record);
  assert.equal(frame.reelDelta, -0.5,
    'the winch axis the lab tape writes back onto actions.reelDelta must survive projection');
});

test('an input history tape preserves reelDelta through record and toFrames', () => {
  const history = createInputCommandHistory({ tickRate: 60, seconds: 1 });
  history.record(7, commandInput(), { sequence: 1 });
  const reelOut = commandInput();
  reelOut.actions.reelDelta = 0.8;
  reelOut.actions.massline.lineControl = true;
  reelOut.actions.massline.lineLength = 0.8;
  history.record(8, reelOut, { sequence: 2 });

  const frames = history.toFrames();
  assert.equal(frames.length, 2);
  assert.equal(frames[0].tick, 7);
  assert.equal(frames[0].input.reelDelta, -0.5, 'reel-in survives the tape');
  assert.equal(frames[1].input.reelDelta, 0.8, 'pay-out survives the tape');
});


test('a live lane with observer copies disabled records only executed ticks', async () => {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  const host = await createSimTestHost({ seed: 47, initExtra: { shipInputSnapshots: false } });
  try {
    const history = host.host.inputHistory;
    const start = host.state.tick;
    const n = history.recorded;
    await host.send(0);
    assert.equal(history.recorded, n);
    const reply = await host.send(3);
    assert.equal(reply.inputPublishes, undefined);
    assert.deepEqual(history.toFrames().slice(-3).map(f => f.tick), [start + 1, start + 2, start + 3]);
    assert.equal(history.recorded, n + 3);
    assert.equal(history.newest().data.axes.aimAngle, history.toFrames().at(-1).input.aimAngle);

    const down = { kind: 'domEvent', d: { type: 'mousedown', button: 0 } };
    const up = { kind: 'domEvent', d: { type: 'mouseup', button: 0 } };
    await host.send(0, down, up, down);
    await host.send(0);
    assert.equal(history.recorded, n + 3);
    await host.send(3);
    assert.deepEqual(history.toFrames().slice(-3).map(f => f.input.fire), [true, false, true]);
    await host.send(1);
    assert.equal(history.newest().data.fire, true, 'hold continues after the queued edges');
    await host.send(1, up);
    assert.equal(history.newest().data.fire, false);
    await host.send(0, down, up, down, up);
    await host.send(1);
    await host.send(3);
    assert.deepEqual(history.toFrames().slice(-4).map(f => f.input.fire), [true, false, true, false]);
  } finally {
    host.dispose();
  }
});

test('wrapped history preserves exact commands, releases overwritten events and owns its readbacks', () => {
  const history = createInputCommandHistory({ capacity: 2 });
  const input = commandInput();
  const queue = createInputCommandSnapshotQueue(1);
  const expected = createInputCommandSnapshotRecord();
  queue.publish(1, 2, 3, input);
  queue.consume(1, (reader, token) => reader.copyTo(token, expected));
  history.record(1, input, { events: [{ sequence: 1 }] });
  history.record(2, input, { keys: { F: true }, events: [{ sequence: 9 }, { sequence: 4 }], authored: { aimAngle: -1.2 } });
  input.actions.massline.phase = null;
  history.record(3, input);
  assert.equal(history.read(1), null);
  const prior = history.read(2);
  assert.deepEqual(prior.data, { ...expected, sequence: 0, targetTick: 0, lifecycleGeneration: 0 });
  prior.data.axes.moveX = -99;
  prior.events.length = 0;
  assert.equal(history.oldest().data.axes.moveX, expected.axes.moveX);
  assert.equal(history.newest().data.massline.phase, null);
  assert.deepEqual(history.toEvents(), [{ sequence: 4, tick: 2 }, { sequence: 9, tick: 2 }]);
  assert.equal(history.toFrames()[0].input.aimAngle, -1.2);
  history.clear();
  assert.equal(history.newest(), null);
  assert.deepEqual(history.toTape(), { events: [], frames: [] });
});

test('a lane input snapshot records the reply run identity and resolved sequence', async t => {
  const { createBus } = await import('../src/core/eventBus.js');
  const { createSimLaneRuntime } = await import('../src/core/simLaneMain.js');
  const { buildSimInitParts } = await import('../src/runtime/simWorkerChannel.js');
  const { createLeanWorkerHarness } = await import('../scripts/test-kit/leanWorkerHarness.mjs');
  const observed = [];
  const posts = [];
  let receive = null;
  const state = {
    mode: 'flight', timeScale: 1, tick: 0, simTime: 0, entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } }, meta: { seed: 1 }, ui: { screenStack: [] }, render: {}, input: {},
  };
  const parts = buildSimInitParts({ sab: false });
  const lane = createSimLaneRuntime({
    state, registry: {}, bus: createBus(), clockMode: 'worker-local', helpers: {},
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    onInputCommandSnapshot(reader, token) {
      const record = createInputCommandSnapshotRecord();
      reader.copyTo(token, record);
      observed.push({
        sequence: record.sequence, targetTick: record.targetTick,
        lifecycleGeneration: record.lifecycleGeneration, moveX: record.axes.moveX,
      });
    },
    channelFactory: () => ({
      simInitParts: parts, terminate() {},
      post(message) { posts.push(message); },
      onMessage(handler) { receive = handler; },
    }),
  });
  t.after(() => lane.close());
  const worker = createLeanWorkerHarness({ init: posts[0], host: null });
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: worker.ready });
  const input = commandInput();
  input._activitySeq = 7;
  worker.publish({
    commandSequence: 1, stateTick: 4, simTime: 4 / 60, lifecycleGeneration: 5,
    inputPublishes: [{ actualTick: 4, inputSeq: 7, inputWallMs: 12, input }], inputPublishCount: 1,
  }, { deliver: receive });
  assert.deepEqual(observed, [{
    sequence: 1, targetTick: 4, lifecycleGeneration: 5, moveX: 0.75,
  }]);
});
