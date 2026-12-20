import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { FixedStepClock, nextFixedStepDeadline, SIM_DT, CLOCK_WORK_BUDGET_MS, MAX_CLOCK_STEPS, MAX_DEBT_TICKS, MAX_DEBT_SECONDS } from '../src/core/clock.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { laneDomEvent } from '../src/core/simLaneCommands.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
// Execute the production browser adapter and main transport with a deterministic scheduler.
// Only the authoritative host is replaced: these checks isolate transport pressure from physics
// cost, browser scheduling and hardware. No alternate clock/coalescer implementation is used.
const workerSource = readFileSync(new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url), 'utf8');
const adapterSource = workerSource
  .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*/g, '')
  .replace(/export\s*\{[^}]+\}\s*from\s*['"][^'"]+['"];/g, '')
  .replace(/export\s*\{[^}]+\};/g, '')
  .replace(/export\s+(?=function|const)/g, '')
  // The whole-step debt lives in the worker's one FixedStepClock now; the harness reads it through
  // the same `clock` view it always had.
  + '\nglobalThis.fixture = { clock: Object.create(localClock, { accumulator: { get: () => fixedClock.accumulator },'
  + ' owedTicks: { get: () => fixedClock.owedTicks } }), settled: () => chain };';

// The adapter is evaluated as a classic script, so its imports are stripped above and bound here
// from the real modules, read off its own import lines: a new import in the worker is picked up
// without editing this file. The harness overrides below replace only the host seam and the clock.
const workerImports = {};
for (const match of workerSource.matchAll(/import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];/g)) {
  const namespace = await import(new URL(match[2], new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url)).href);
  const named = match[1].match(/\{([\s\S]*)\}/);
  if (named) {
    for (const part of named[1].split(',')) {
      const [from, to] = part.trim().split(/\s+as\s+/);
      if (from) workerImports[to || from] = namespace[from];
    }
  }
  const lead = match[1].replace(/\{[\s\S]*\}/, '').replace(',', '').trim();
  if (lead && !lead.startsWith('*')) workerImports[lead] = namespace.default;
}

test('closing the title after prepare needs no simulation or storage relay', async () => {
  const posts = [];
  const context = vm.createContext({
    ...workerImports,
    performance,
    self: { postMessage: msg => posts.push(structuredClone(msg)) },
    createSimHost: () => assert.fail('a cancelled launch must not construct a host'),
  });
  vm.runInContext(adapterSource, context);
  context.self.onmessage({ data: { kind: 'prepare', seq: 1 } });
  context.self.onmessage({ data: { kind: 'shutdown', seq: 2 } });
  await context.fixture.settled();
  assert.deepEqual(posts.map(msg => msg.kind), ['boot', 'prepared', 'bye']);
  assert.deepEqual(Object.keys(posts.at(-1)).sort(), ['kind', 'seq']);
});

test('new outcomes cross a lapped picture history before the first presentation ACK', () => {
  const batches = [];
  const context = vm.createContext({
    ...workerImports, performance,
    self: { postMessage(message) {
      if (message.kind === 'requiredCombatOutcomes') batches.push(message.records.map(r => r.sequence));
    } },
    setTimeout: () => 1, clearTimeout() {},
  });
  vm.runInContext(adapterSource, context);
  const { producer, post, ack } = vm.runInContext(
    '({ producer: requiredOutcomes, post: postRequiredCombatOutcomes, ack: releaseRequiredCombatOutcomes })', context);
  producer.reset(1);
  for (let tick = 1; tick <= 10; tick++) {
    assert.ok(producer.capture({ kind: 'entity:killed', tick, payload: { id: tick } }));
    assert.equal(producer.seal({ epoch: 1, coverageTick: tick, gameplayCommit: tick }), 1);
    post();
  }
  assert.deepEqual(batches, Array.from({ length: 10 }, (_, i) => [i + 1]),
    'every new suffix reaches the receiver without replaying earlier cues');
  ack({ epoch: 1, sequence: 7 });
  assert.equal(batches.length, 10, 'partial credit cannot re-send an already posted suffix');
  post(true);
  assert.deepEqual(batches.at(-1), [8, 9, 10], 'a retry still carries every unacknowledged cue');
  ack({ epoch: 1, sequence: 10 });
  assert.equal(producer.pending(), null);
});

function packAt(start, tick, records) {
  const scalars = new Float64Array(records.length * 18);
  const kinds = new Uint8Array(records.length);
  records.forEach((record, i) => {
    const offset = i * 18;
    scalars[offset] = tick;
    scalars[offset + 1] = start + i + 1;
    scalars[offset + 2] = record.id;
    scalars[offset + 3] = record.generation || 1;
    scalars[offset + 4] = tick;
    scalars[offset + 5] = record.x || 0;
    kinds[i] = record.kind;
  });
  return { count: records.length, start, end: start + records.length, scalars, kinds,
    typeIndex: new Uint16Array(records.length), typeTable: ['ship'],
    spawnEntityIds: records.filter(r => r.kind === 1).map(r => r.id), sab: false };
}

function info(id, generation = 1, hull = 100) {
  return { entityId: id, occupantGeneration: generation, type: 'ship',
    x: 0, y: 0, z: 0, radius: 1, vitals: { hull }, data: { name: `body-${generation}` } };
}

async function fixture(t, { bodies = 142, eventsPerTick = 1, payload,
  journalLimit = workerImports.MAX_UNREAD_EVENT_RECORDS, holdReplies = false,
  stepCostMs = 0, wakeDelays = [], onWake, eventRingCapacity, renderTableCapacity, publishPoses = false,
  eventFor = id => ({ t: 'fixture:one-shot', p: { id } }) } = {}) {
  let now = 1000;
  let nextTimer = 0;
  let tick = 0;
  let calls = 0;
  let cursor = 0;
  let eventId = 0;
  let holdAcks = true;
  let receive;
  let deliveredAcks = 0;
  let ownerScale = 1;
  let wakes = 0;
  let maxPendingTimers = 0;
  const timers = new Map();
  const batches = [];
  const appliedCommands = [];
  const timerDelays = [];
  const posts = [];
  const spillTransfers = [];
  const heldAcks = [];
  const replies = [];
  const seenEvents = [];
  const seenImpacts = [];
  const state = createGameState(4242);
  const bus = createBus();
  const parts = buildSimInitParts({ eventRingCapacity, renderTableCapacity });
  bus.on('fixture:one-shot', event => seenEvents.push(event.id));
  bus.on('physics:impact', event => seenImpacts.push(event.id));
  const context = vm.createContext({
    ...workerImports,
    MAX_UNREAD_EVENT_RECORDS: journalLimit,
    performance: { now: () => now, timeOrigin: 0 },
    setTimeout(fn, delay) {
      const key = ++nextTimer;
      timers.set(key, { fn, at: now + delay });
      timerDelays.push(delay);
      maxPendingTimers = Math.max(maxPendingTimers, timers.size);
      return key;
    },
    clearTimeout(key) { timers.delete(key); },
    self: { postMessage(reply, transfer = []) {
      // A real worker boundary transfers listed buffers: the sender's view is detached and the
      // receiver gets a structured clone owning the bytes. Spills must take that transferable path.
      const spillBytes = reply?.spill?.bytes ?? null;
      if (spillBytes && !transfer.includes(spillBytes)) {
        throw new Error('worker posted a spill without transferring its buffer');
      }
      const delivered = structuredClone(reply, { transfer });
      if (spillBytes) {
        const detached = spillBytes.byteLength === 0;
        if (!detached) throw new Error('worker spill buffer was copied instead of transferred');
        spillTransfers.push({
          kind: reply.kind,
          sequence: reply.sequence,
          epoch: reply.spill.epoch,
          firstSeq: reply.spill.firstSeq,
          count: reply.spill.count,
          bytes: delivered.spill.bytes.byteLength,
          sourceDetached: detached,
        });
      }
      posts.push(structuredClone(delivered));
      if (holdReplies && (reply.kind === 'leanDurable' || reply.kind === 'error')) replies.push(delivered);
      else receive?.(delivered);
    } },
    nowNs: () => BigInt(Math.floor(now * 1e6)),
    // The eval'd adapter strips its imports; workerImports already binds every module name it
    // imports. Only the deterministic host seam and the runtime clock are replaced here.
    // The one fixed-step clock (src/core/clock.js); its wall reading is this harness's own clock.
    FixedStepClock, nextFixedStepDeadline, SIM_DT, CLOCK_WORK_BUDGET_MS, MAX_DEBT_TICKS, MAX_DEBT_SECONDS,
    clockNowMs: () => now,
    loadModelTruthCensus: async () => {},
    createSimHost: ({ onStep }) => {
      const host = { state: { tick: 0 } };
      if (publishPoses) {
        host.pendingEvents = [];
        host.journal = { getActiveGeneration: () => 0 };
      }
      async function hostTick(message) {
        if (message.steps > 0) batches.push({ steps: message.steps, at: now });
        for (const command of message.commands) appliedCommands.push({ command,
          debt: context.fixture.clock.accumulator, tick });
        tick += message.steps;
        host.state.tick = tick;
        now += message.steps * stepCostMs;
        if (message.steps > 0) calls++;
        const rebuilding = message.commands.some(c => c?.p?.op === 'journalRebuild');
        const active = message.steps > 0;
        const supplied = active || rebuilding ? payload?.({ tick, calls, rebuilding }) || {} : {};
        const records = supplied.records || (active || rebuilding ? Array.from({ length: bodies }, (_, i) => ({
          id: i + 1, kind: calls === 1 || rebuilding ? 1 : 3, x: tick,
        })) : []);
        const pack = packAt(cursor, tick, records);
        cursor = pack.end;
        return { stateTick: tick, simTime: tick / 60, journalStart: pack.start, journalEnd: pack.end, pack,
          journalFullRebuild: supplied.journalFullRebuild,
          completedTick: active ? { tick, simTime: tick / 60, sequence: calls, journalStart: pack.start, journalEnd: pack.end } : null,
          spawnInfos: supplied.spawnInfos || ((active && calls === 1) || rebuilding
            ? Array.from({ length: bodies }, (_, i) => info(i + 1)) : []),
          entityVitals: supplied.entityVitals || (active ? Array.from({ length: bodies }, (_, i) => [i + 1, { hull: 100, rot: tick }]) : []),
          domainUpdates: supplied.domainUpdates || (active ? [{ segs: ['fuel'], v: { current: tick } }] : []),
          events: Array.from({ length: active ? eventsPerTick : 0 }, () => eventFor(++eventId)),
        };
      }
      return {
        host,
        init: async () => ({}), finalize: async () => ({}), shutdown() {},
        hasPendingDurable: () => false,
        applyPresentationTimeEffects() {}, effectiveTimeScale: () => ownerScale,
        flightStepDiagnostics: () => null, releaseFlightControls() {},
        peekFlightActionReceipts: () => null, acknowledgeFlightActions() {},
        continueAdmissionHeld: () => false, inspectContinueAdmission: () => null,
        resolveContinueAdmission: () => ({ status: 'rejected' }),
        async openSimulationTurn(directive) { return { directive, reply: null }; },
        async advanceSimulationTurn(turn) {
          turn.reply = await hostTick(turn.directive);
          if (publishPoses && turn.directive.steps) {
            host.state.simTime = turn.reply.simTime;
            host.pendingEvents = turn.reply.events;
            onStep(host.state, host.journal);
          }
        },
        projectSimulationTurn(turn) { return turn.reply; },
        tick: hostTick,
      };
    },
  });
  vm.runInContext(adapterSource, context);
  const send = message => context.self.onmessage({ data: message });
  const settle = async () => {
    for (;;) {
      const pending = context.fixture.settled();
      await pending;
      if (pending === context.fixture.settled()) break;
    }
  };
  const setOwnerScale = scale => {
    ownerScale = scale;
    state.timeScale = scale;
    // Use the real main command boundary so refreshLocalClockScale sees the changed authority.
    laneDomEvent({ type: 'keydown', code: 'KeyS', pressed: true });
  };
  const lane = createSimLaneRuntime({ state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab: false }, clockMode: 'worker-local',
    // Both clock origins are controlled here: the worker adapter runs on the vm
    // performance clock (timeOrigin 0, now driven by this harness) and the main
    // lane stamps heartbeats from the same fake timebase through this injection.
    // The emitted stamp therefore rides the queue intact — a bad main timestamp
    // cannot be laundered into a passing one by delivery.
    pumpScheduler: { nowMs: () => now, timeOriginMs: 0 },
    channelFactory: () => ({
      simInitParts: parts,
      post(message) {
        if (message.kind === 'clockAck') {
          if (holdAcks) { heldAcks.push(message); return; }
          deliveredAcks++;
        }
        send(message);
      },
      onMessage(handler) { receive = handler; }, terminate() {},
    }),
  });
  await settle();
  await lane.readyPromise;
  lane.runner.setClockActive(true);
  await settle();
  t.after(async () => { lane.close(); await settle(); });
  return {
    state, lane, posts, spillTransfers, seenEvents, seenImpacts, batches, appliedCommands, timerDelays,
    clock: context.fixture.clock,
    send, settle,
    now: () => now,
    skip(ms) { now += Math.max(0, ms); },
    maxPendingTimers: () => maxPendingTimers,
    generatedEvents: () => eventId, deliveredAcks: () => deliveredAcks,
    async until(elapsedMs) {
      const target = 1000 + elapsedMs;
      for (;;) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        if (next[1].wakeAt == null) next[1].wakeAt = next[1].at + (wakeDelays[wakes++] || 0);
        if (next[1].wakeAt > target) break;
        timers.delete(next[0]); now = Math.max(now, next[1].wakeAt); next[1].fn();
        await settle();
        await onWake?.({ clock: context.fixture.clock, lane, state, now, setOwnerScale, settle });
        await settle();
      }
      now = Math.max(now, target);
    },
    // Fire exactly one pending timer turn, whatever is due next. Ordering probes use this
    // to run a worker timer BEFORE a queued heartbeat batch drains (timer-first delivery).
    async stepTimer() {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) return false;
      if (next[1].wakeAt == null) next[1].wakeAt = next[1].at + (wakeDelays[wakes++] || 0);
      timers.delete(next[0]);
      now = Math.max(now, next[1].wakeAt);
      next[1].fn();
      await settle();
      await onWake?.({ clock: context.fixture.clock, lane, state, now, setOwnerScale, settle });
      await settle();
      return true;
    },
    deliverReplies() {
      for (const msg of replies.splice(0)) receive(msg);
    },
    async releaseAcks() {
      holdAcks = false;
      for (const message of heldAcks.splice(0)) { deliveredAcks++; send(message); }
      await settle();
    },
    async sampleHeartbeat(clockSequence, ackJournalEnd, lifecycleGeneration) {
      send({ kind: 'laneHeartbeat', motionSampleId: 1, clockSequence, ackJournalEnd, lifecycleGeneration });
      await settle();
    },
    async pause() {
      lane.runner.setClockActive(false);
      await settle();
    },
    async resume() {
      lane.runner.setClockActive(true);
      await settle();
    },
  };
}

test('worker keeps both physical taps and summed movement around each press in a slow frame', async t => {
  const f = await fixture(t, { bodies: 1 });
  f.state.mode = 'flight';
  f.state.timeScale = 1;
  f.lane.runner.prepareWithoutAdvance(); // initial controller connection is an ordered edge
  for (let i = 0; i < 2; i++) {
    for (let move = 0; move < 6; move++) {
      laneDomEvent({ type:'mousemove', movementX:2, movementY:1, clientX:move, clientY:1 });
      f.lane.runner.prepareWithoutAdvance();
    }
    laneDomEvent({ type:'keydown', code:'KeyF', pressed:true, timeStamp:100 + i * 10 });
    laneDomEvent({ type:'keyup', code:'KeyF', pressed:false, timeStamp:105 + i * 10 });
  }
  await f.settle();
  await f.until(25);
  const hand = f.appliedCommands.map(({command}) => command.p?.d)
    .filter(d => d?.type === 'mousemove' || d?.code === 'KeyF');
  assert.deepEqual(hand.map(d => d.type === 'mousemove' ? d.movementX : d.timeStamp), [12,100,105,12,110,115]);
});

test('the real lane runs at 60 Hz through a blocked display and discards explicitly hidden time', async t => {
  const f = await fixture(t, { bodies: 1 });
  const runner = f.lane.runner;
  f.state.mode = 'flight';
  f.state.timeScale = 1;
  runner.setClockActive(true, 'flight');
  await f.settle();
  runner.heartbeat(f.now());
  await f.until(235);
  assert.equal(f.clock.stepCount, 14, 'no display callbacks for fourteen deadlines');
  runner.heartbeat(f.now());
  await f.settle();
  assert.equal(f.clock.stepCount, 14, 'a heartbeat cannot spend a step');
  await f.until(1001);
  assert.equal(f.clock.stepCount, 60);
  assert.equal(f.clock.shedStepCount, 0);
  await f.pause();
  const paused = f.clock.stepCount;
  f.skip(7500);
  await f.resume();
  runner.heartbeat(f.now());
  await f.settle();
  assert.equal(f.clock.stepCount, paused);
});

test('a worker stall sheds all but four ticks while a display stall sheds none', async t => {
  const f = await fixture(t, { bodies: 1 });
  f.skip(200);
  await f.stepTimer();
  assert.equal(f.clock.stepCount, 4);
  assert.equal(f.clock.shedStepCount, 8);
  await f.until(220);
  assert.equal(f.clock.stepCount, 5, 'no replay of the eight shed ticks');
});

test('an exhausted event journal reports once after the entire final FIFO turn, without waiting', async t => {
  const f = await fixture(t, { bodies: 0, eventsPerTick: 3, journalLimit: 15, holdReplies: true });
  await f.until(200);
  assert.ok(f.clock.stepCount >= 2 && f.clock.stepCount < 12);
  assert.equal(f.clock.stopped, true);
  const errors = f.posts.filter(m => m.kind === 'error');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].journalOverflows, 1);
  assert.match(errors[0].message, /event journal full/);
  f.deliverReplies();
  assert.deepEqual(f.seenEvents, Array.from({ length: f.generatedEvents() }, (_, i) => i + 1));
  assert.equal(f.lane.getDiagnostics().journalOverflows, 1);
  assert.equal(f.lane.runner.isClosed(), true);
});

test('ring overflow crosses the worker boundary as a transferred spill and replays every event in FIFO order', async t => {
  const f = await fixture(t, {
    bodies: 0, eventsPerTick: 24, eventRingCapacity: 1024, holdReplies: true,
  });
  await f.until(200);
  const generated = f.generatedEvents();
  assert.ok(f.clock.stepCount >= 2, 'the held run stepped');
  assert.ok(generated >= 2 * 24, `the held run generated events across ticks (${generated})`);
  const spillPosts = f.posts.filter(m => m.spill);
  assert.ok(spillPosts.length > 0,
    'the ring overflowed and the worker posted transferable spills while replies were held');
  assert.ok(spillPosts.every(m => m.spill.count > 0 && m.spill.bytes.byteLength > 0));
  assert.ok(f.spillTransfers.length > 0);
  assert.ok(f.spillTransfers.every(s => s.sourceDetached && s.bytes > 0 && s.count > 0),
    'every spill crossed the boundary by transfer, detaching the sender buffer');
  const producerRings = f.posts.map(m => m.clockDiagnostics?.lean?.ring).filter(Boolean);
  assert.ok(producerRings.length > 0, 'detail replies carry producer diagnostics');
  const producerRing = producerRings.reduce((a, b) => (b.spilledTotal > a.spilledTotal ? b : a));
  assert.equal(producerRing.capacity, 1024);
  assert.ok(producerRing.ringBytesWritten > 0, 'records filled the ring before it overflowed');
  assert.ok(producerRing.spilledTotal > 0, 'producer diagnostics count the overflow spill');
  assert.equal(producerRing.encodeFailures, 0);

  await f.pause();
  f.deliverReplies();
  await f.settle();
  assert.deepEqual(f.seenEvents, Array.from({ length: generated }, (_, i) => i + 1),
    'every event reached the bus exactly once in FIFO order');
  const diag = f.lane.getDiagnostics();
  assert.equal(diag.error, null);
  assert.equal(diag.journalOverflows, 0);
  assert.ok(diag.lean.transport.spills > 0, 'the lane accepted the ordered spills');
  const ring = diag.lean.transport.ring;
  assert.ok(ring.producerSpilled > 0);
  assert.equal(ring.producerSpilled,
    f.spillTransfers.reduce((sum, s) => sum + s.count, 0), 'every spilled record crossed on a transfer');
  assert.equal(ring.recordsBehind, 0);
  assert.equal(ring.tornReads, 0);
  assert.equal(ring.decodeFailures, 0);
  assert.equal(ring.duplicateDrops, 0);
  assert.equal(ring.staleSpillDrops, 0);
  assert.equal(ring.epochSkippedRecords, 0);
});

test('LIFE-27: a delayed spill prefix is not overtaken by newer publishes, then applies exactly once', async t => {
  const f = await fixture(t, {
    bodies: 0, eventsPerTick: 24, eventRingCapacity: 1024, holdReplies: true, publishPoses: true,
  });
  await f.until(200);
  const generated = f.generatedEvents();
  assert.ok(generated >= 48, `the held run generated events across newer publishes (${generated})`);
  const durableSeqs = f.posts.filter(m => m.kind === 'leanDurable').map(m => m.sequence).filter(s => s > 0);
  assert.ok(durableSeqs.length > 0, 'durable turns were published while their replies were held');
  const heldDiag = f.lane.getDiagnostics();
  assert.equal(heldDiag.lean.transport.lastPostApplied, 0,
    'no durable post applied while the prefix replies are held');
  assert.equal(heldDiag.lean.transport.closedThroughSeq, null,
    'no turn closed ahead of its delayed prefix');
  assert.equal(f.lane.runner.readFrameTicks({}).count, 0,
    'the live presentation clock cannot select an unconsumed picture');

  await f.pause();
  f.deliverReplies();
  await f.settle();
  assert.deepEqual(f.seenEvents, Array.from({ length: generated }, (_, i) => i + 1),
    'every delayed event applied exactly once in FIFO order');
  assert.equal(new Set(f.seenEvents).size, f.seenEvents.length, 'no duplicate acknowledgement-side replay');
  const diag = f.lane.getDiagnostics();
  assert.equal(diag.lean.transport.lastPostApplied, Math.max(...durableSeqs),
    'the last required durable sequence applied');
  assert.equal(diag.lean.transport.durablesApplied, durableSeqs.length,
    'each durable post applied exactly once');
  const history = f.lane.runner.readFrameTicks({});
  assert.ok(history.count > 0 && history.ticks[0].tick > 0,
    'the same worker publications become selectable after their prefix, with no extra step');
  assert.ok(diag.lean.transport.closedThroughSeq !== null, 'the closed prefix advanced after delivery');
  assert.equal(diag.error, null);
});

test('continuous production heartbeats keep worker congestion as honest catch-up debt', async t => {
  const f = await fixture(t, { bodies: 4 });
  await f.releaseAcks();
  f.lane.runner.heartbeat();
  await f.until(100);
  assert.ok(f.clock.stepCount >= 5);

  // Block the worker event loop for 1.4 s of fake time while the main thread keeps
  // producing frames. In the real browser those beats queue behind the blocked worker;
  // deliver that queued batch afterwards with their original production stamps.
  const stepsBefore = f.clock.stepCount;
  const shedBefore = f.clock.shedStepCount;
  f.skip(1400);
  const endAt = f.now();
  let lastSent = f.clock.lastHeartbeatSentAtMs;
  assert.ok(lastSent > 0);
  for (let sentAt = lastSent + 1000 / 60; sentAt <= endAt; sentAt += 1000 / 60) {
    f.send({ kind: 'laneHeartbeat', sentAtMs: sentAt, clockKind: 'performance' });
    lastSent = sentAt;
  }
  await f.releaseAcks();

  assert.equal(f.clock.heartbeatSilences, 0,
    'continuously produced beats describe worker congestion, not presentation silence');
  assert.ok(f.clock.lastHeartbeatProductionGapMs <= 20,
    `the queued production stream stayed at frame cadence (gap ${f.clock.lastHeartbeatProductionGapMs})`);

  await f.until(f.now() - 1000 + 50);
  assert.ok(f.clock.stepCount > stepsBefore, 'the worker resumes stepping after its event loop unblocks');
  assert.ok(f.clock.shedStepCount > shedBefore,
    'the 1.4 s congestion interval remains bounded catch-up debt instead of being silently deleted');
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('a retained spawn omitted by a later full rebuild cannot resurrect after the rebuild', async t => {
  const f = await fixture(t, { bodies: 0, payload: ({ calls, rebuilding }) => ({
    records: calls <= 3 || rebuilding ? [{ kind: 1, id: calls === 2 && !rebuilding ? 8 : 7, generation: 1 }] : [],
    spawnInfos: calls <= 3 || rebuilding ? [info(calls === 2 && !rebuilding ? 8 : 7)] : [],
    entityVitals: [], domainUpdates: [], journalFullRebuild: calls === 3 || rebuilding,
  }) });
  await f.until(200);
  await f.pause();
  await f.releaseAcks();
  assert.equal(f.state.entities.has(7), true);
  assert.equal(f.state.entities.has(8), false);
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('intrinsically overloaded worker carries bounded debt without growing a timer queue or claiming 60 Hz', async t => {
  const f = await fixture(t, { bodies: 4, stepCostMs: 39 });
  await f.until(1000);
  await f.until(2000);
  assert.ok(f.clock.stepCount < 70, '39 ms authoritative steps cannot become 60 Hz through scheduler accounting');
  // This host has no display owner. Its autonomous clock keeps bounded debt.
  assert.ok(f.clock.shedStepCount > 0, 'sustained overload sheds excess debt past the fixed-step cap');
  assert.equal('dilation' in f.clock, false, 'legacy clock dilation is deleted');
  assert.ok(f.clock.accumulator >= 0 && f.clock.accumulator <= MAX_DEBT_SECONDS + 1e-12);
  assert.ok(f.batches.every(batch => batch.steps <= MAX_CLOCK_STEPS));
  assert.ok(f.maxPendingTimers() <= 2, 'clock timer plus stale-ACK watchdog, no queue growth');
  assert.equal(f.clock.backpressured, false, 'this fixture isolates clock overload from consumer pressure');
  await f.pause();
  await f.releaseAcks();
  assert.deepEqual(f.seenEvents, Array.from({ length: f.generatedEvents() }, (_, i) => i + 1));
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('an overdue timer steps before delayed presentation heartbeats arrive', async t => {
  const f = await fixture(t, { bodies: 4 });
  await f.releaseAcks();
  f.lane.runner.heartbeat();
  await f.until(100);
  assert.ok(f.clock.stepCount >= 5);

  // The worker event loop blocks for 1.2 s while the main thread keeps producing frames.
  f.skip(1200);
  const congestedUntil = f.now();
  const beats = [];
  for (let sentAt = 1000 + 1000 / 60; sentAt <= congestedUntil; sentAt += 1000 / 60) beats.push(sentAt);
  const stale = beats.filter(sentAt => congestedUntil - sentAt > 1000);
  const fresh = beats.filter(sentAt => congestedUntil - sentAt <= 1000);
  assert.ok(stale.length > 10 && fresh.length > 10, 'the batch has both stale and current production');

  // Timer-first: one overdue fixed-step timer fires before any queued beat is consumed.
  assert.equal(await f.stepTimer(), true, 'an overdue clock timer is pending');
  assert.ok(f.clock.shedStepCount > 0, 'the worker accounts for debt beyond its cap');
  const timerSteps = f.clock.stepCount;
  const timerAnchor = f.clock.anchorMs;
  assert.ok(timerSteps > 6, 'the timer runs without a fresh producer stamp');

  for (const sentAt of [...stale, ...fresh]) {
    f.send({ kind: 'laneHeartbeat', sentAtMs: sentAt, clockKind: 'performance' });
  }
  assert.equal(f.clock.anchorMs, timerAnchor, 'queued beats cannot move the simulation anchor');
  assert.equal(f.clock.heartbeatSilences, 0, 'frame-cadence gaps confirm no silence');
  await f.until(f.now() - 1000 + 40);
  assert.ok(f.clock.stepCount > timerSteps, 'the worker continues draining bounded debt');
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('an explicit pause discards hidden wall time before the clock reactivates', async t => {
  const f = await fixture(t, { bodies: 4 });
  await f.releaseAcks();
  f.lane.runner.heartbeat();
  await f.until(100);
  assert.ok(f.clock.stepCount >= 5);

  await f.pause();
  f.skip(3000); // hidden for three seconds: no frames, no beats, by design
  await f.resume();

  const stepsAtResume = f.clock.stepCount;
  const shedAtResume = f.clock.shedStepCount;
  await f.until(f.now() - 1000 + 100);
  assert.ok(f.clock.stepCount - stepsAtResume >= 5 && f.clock.stepCount - stepsAtResume <= 6,
    'explicit reactivation resumes at live cadence without accumulating paused time');
  assert.equal(f.clock.shedStepCount, shedAtResume);
  f.lane.runner.heartbeat();
  assert.equal(f.clock.heartbeatSilences, 0);
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('a receipt-only heartbeat clears the incompatible diagnostic timestamp', async t => {
  const f = await fixture(t, { bodies: 4 });
  await f.releaseAcks();
  f.lane.runner.heartbeat();
  await f.until(100);
  f.send({ kind: 'laneHeartbeat', sentAtMs: 1100, clockKind: 'performance' });
  assert.ok(f.clock.lastHeartbeatSentAtMs > 0, 'a stamped baseline is established');

  // The stream switches to unstamped legacy beats at a slow but live cadence.
  for (let elapsed = 200; elapsed <= 1400; elapsed += 200) {
    f.send({ kind: 'laneHeartbeat' });
    await f.until(elapsed);
  }
  assert.equal(f.clock.lastHeartbeatSentAtMs, 0, 'the incompatible format clears the stamp baseline');
  assert.ok(f.clock.stepCount > 70, 'the clock stays autonomous across diagnostic formats');
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('missing presentation heartbeats leave active fixed-step flight running', async t => {
  const f = await fixture(t, { bodies: 4 });
  await f.releaseAcks();
  f.lane.runner.heartbeat();
  await f.until(100);
  const stepsBefore = f.clock.stepCount;
  await f.until(1800);
  assert.ok(f.clock.stepCount - stepsBefore >= 100,
    'the active worker continues fixed-step flight throughout presentation silence');
  assert.equal(f.clock.shedStepCount, 0);
  assert.equal(f.lane.getDiagnostics().error, null);
});
