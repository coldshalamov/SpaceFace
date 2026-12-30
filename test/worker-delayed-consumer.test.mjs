import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { FixedStepClock, nextFixedStepDeadline, SIM_DT, CLOCK_WORK_BUDGET_MS, MAX_CLOCK_STEPS, MAX_DEBT_TICKS, MAX_DEBT_SECONDS } from '../src/core/clock.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { laneDomEvent } from '../src/core/simLaneCommands.js';
import { createChaseTrackpad } from '../src/ui/chaseTrackpad.js';
import { buildSimInitParts, createRenderTableExpansionCoordinator, SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { createRenderTable } from '../src/core/renderTable.js';
import { SHIPPED_WEAPONS } from '../src/data/weapons.js';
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

function poseEntities(count) {
  const entities = new Map();
  for (let id = 1; id <= count; id++) {
    entities.set(id, {
      id, occupantGeneration: 1, alive: true, type: 'ship', team: 1, scale: 1,
      pos: { x: id * 10, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
      rot: 0, bank: 0, pitch: 0, angVel: 0,
      hull: 80, hullMax: 100, shield: 10, shieldMax: 50, radius: 2, flags: {},
    });
  }
  return entities;
}

async function fixture(t, { bodies = 142, eventsPerTick = 1, payload,
  journalLimit = workerImports.MAX_UNREAD_EVENT_RECORDS, holdReplies = false,
  stepCostMs = 0, wakeDelays = [], onWake, eventRingCapacity, renderTableCapacity, publishPoses = false,
  poseBodies = 0, allocateRenderExpansion, holdExpansionKinds = null,
  eventFor = id => ({ t: 'fixture:one-shot', p: { id } }) } = {}) {
  let poseHost = null;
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
  const heldExpansion = [];
  let expansionPostFailures = 0;
  let expansionFailureKind = null;
  let laneReceiptFailures = 0;
  let continueHeld = false;
  let restoreCommitted = null; // the worker posts the picture receipt on this turn (635c7809a1)
  let restorePicture = null;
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
      if (reply?.kind?.startsWith('renderTableExpansion') && expansionPostFailures > 0
        && (!expansionFailureKind || reply.kind === expansionFailureKind)) {
        expansionPostFailures--;
        throw new Error('fixture expansion port detached');
      }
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
      if (holdExpansionKinds?.includes(reply.kind)) heldExpansion.push(delivered);
      else if (holdReplies && (reply.kind === 'leanDurable' || reply.kind === 'error')) replies.push(delivered);
      else receive?.(delivered);
    } },
    nowNs: () => BigInt(Math.floor(now * 1e6)),
    // The eval'd adapter strips its imports; workerImports already binds every module name it
    // imports. Only the deterministic host seam and the runtime clock are replaced here.
    // The one fixed-step clock (src/core/clock.js); its wall reading is this harness's own clock.
    FixedStepClock, nextFixedStepDeadline, SIM_DT, CLOCK_WORK_BUDGET_MS, MAX_DEBT_TICKS, MAX_DEBT_SECONDS,
    clockNowMs: () => now,
    loadModelTruthCensus: async () => {},
    createSimHost: ({ onStep, onRestorePicture }) => {
      restorePicture = onRestorePicture;
      const host = { state: { tick: 0, simTime: 0, playerId: 1, entities: poseEntities(poseBodies), entityList: [] },
        registry: { get: () => undefined } };
      host.state.entityList = [...host.state.entities.values()];
      poseHost = host;
      if (publishPoses) {
        host.pendingEvents = [];
        host.journal = { getActiveGeneration: () => 1 };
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
        const committed = restoreCommitted;
        restoreCommitted = null;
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
          events: [...Array.from({ length: active ? eventsPerTick : 0 }, () => eventFor(++eventId)),
            ...(committed == null ? [] : [{ t: 'save:restoreCommitted', p: { continueAdmission: committed } }])],
        };
      }
      return {
        host,
        init: async () => ({}), finalize: async () => ({}), shutdown() {},
        hasPendingDurable: () => false,
        applyPresentationTimeEffects() {}, effectiveTimeScale: () => ownerScale,
        flightStepDiagnostics: () => null, releaseFlightControls() {},
        peekFlightActionReceipts: () => null, acknowledgeFlightActions() {},
        continueAdmissionHeld: () => continueHeld, inspectContinueAdmission: () => null,
        resolveContinueAdmission: (receipt, requested) => {
          if (continueHeld && receipt?.admission === requested && Number.isSafeInteger(receipt.tablePublish)) {
            continueHeld = false;
            return { status: 'accepted' };
          }
          return { status: 'rejected' };
        },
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
  const lane = createSimLaneRuntime({ state, registry: {}, bus, allocateRenderExpansion,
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
        if (message.kind === 'renderTableExpansionReady' && laneReceiptFailures > 0) {
          laneReceiptFailures--;
          throw new Error('fixture lane expansion port detached');
        }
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
    // Inject a message straight into the lane (stale-receipt probes).
    injectToLane(msg) { receive(msg); },
    setPoseBodies(count) {
      const entities = poseEntities(count);
      poseHost.state.entities = entities;
      poseHost.state.entityList = [...entities.values()];
    },
    setCombatBeams(beams) {
      poseHost.state.combat = beams ? { beams } : null;
    },
    setExpansionPostFailures(count, kind = null) { expansionPostFailures = count; expansionFailureKind = kind; },
    failLaneExpansionReceipts(count) { laneReceiptFailures = count; },
    releaseExpansionMessages(kind) {
      const due = heldExpansion.filter(m => !kind || m.kind === kind);
      for (const m of due) heldExpansion.splice(heldExpansion.indexOf(m), 1);
      for (const m of due) receive?.(m);
      return due.length;
    },
    // Drive the worker's real restore-picture seam (the callback the sim host
    // invokes at save:restoreCommitted) with a staged Continue identity.
    stageContinuePicture(admission) {
      const st = poseHost.state;
      const player = st.entities.get(st.playerId);
      continueHeld = true;
      const identity = {
        admission, tick: st.tick, playerId: st.playerId,
        playerGeneration: player.occupantGeneration,
        sectorId: st.world?.currentSectorId, enterSerial: st.world?.enterSerial,
      };
      const receipt = restorePicture(st, identity, poseHost.journal);
      // The restore's own turn carries save:restoreCommitted; a forwarded settings change makes one here.
      restoreCommitted = admission;
      bus.emit('settings:changed', { section: 'controls', key: 'touch', value: {} });
      return receipt;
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

test('LIFE-28 coordinator: allocation failure reports a tagged failure and stale receipts can never activate a candidate', () => {
  const tag = { incarnation: 7, attemptId: 42 };
  const failing = createRenderTableExpansionCoordinator({
    tag: () => tag,
    allocate: () => { throw new Error('candidate allocation refused'); },
  });
  const failed = failing.request({
    kind: 'renderTableExpansionRequest', generation: 1, ...tag,
    needed: { rows: 8192, beams: 128, tether: 4, projectiles: 8192 },
  });
  assert.equal(failed.kind, 'renderTableExpansionFailed');
  assert.equal(failed.generation, 1);
  assert.equal(failed.incarnation, 7);
  assert.equal(failed.attemptId, 42);
  assert.match(failed.error, /allocation refused/);
  assert.equal(failing.pending(), null, 'a failed expansion leaves no candidate behind');
  assert.equal(failing.stats().failures, 1);

  const coordinator = createRenderTableExpansionCoordinator({
    tag: () => tag,
    allocate: need => ({ buffer: new ArrayBuffer(8), capacity: need.rows }),
  });
  assert.equal(coordinator.request({
    generation: 3, incarnation: 999, attemptId: 42, needed: { rows: 10, beams: 1, tether: 1, projectiles: 1 },
  }), null, 'wrong incarnation is rejected');
  assert.equal(coordinator.request({
    generation: 3, incarnation: 7, attemptId: 41, needed: { rows: 10, beams: 1, tether: 1, projectiles: 1 },
  }), null, 'wrong attempt is rejected');
  const ready = coordinator.request({
    generation: 3, ...tag, needed: { rows: 10, beams: 65, tether: 3, projectiles: 5000 },
  });
  assert.equal(ready.kind, 'renderTableExpansionReady');
  assert.equal(ready.descriptor.capacity, 10, 'candidate sized before activation');
  assert.equal(coordinator.request({ generation: 3, ...tag, needed: { rows: 10, beams: 1, tether: 1, projectiles: 1 } }),
    null, 'a same-generation replay cannot displace the single pending candidate');
  // A strictly newer generation proves the worker already resolved gen 3 on its
  // side (its terminal receipt was lost): gen 4 supersedes the orphaned pending.
  const ready4 = coordinator.request({ generation: 4, ...tag, needed: { rows: 11, beams: 1, tether: 1, projectiles: 1 } });
  assert.equal(ready4.kind, 'renderTableExpansionReady');
  assert.equal(ready4.generation, 4);
  assert.equal(coordinator.stats().superseded, 1);
  assert.equal(coordinator.acceptCandidate({ generation: 4, incarnation: 8, attemptId: 42 }), false,
    'stale incarnation ack cannot mark the candidate ready');
  assert.equal(coordinator.acceptCandidate({ generation: 3, ...tag }), false, 'superseded generation ack refused');
  assert.equal(coordinator.pending().acked, false);
  assert.equal(coordinator.activate({ generation: 4, incarnation: 7, attemptId: 99 }), false,
    'stale attempt cannot activate');
  assert.ok(coordinator.pending(), 'pending candidate intact after stale receipts');
  assert.equal(coordinator.acceptCandidate({ generation: 4, ...tag }), true);
  assert.equal(coordinator.activate({ generation: 3, ...tag }), false, 'wrong generation cannot activate');
  assert.equal(coordinator.activate({ generation: 4, ...tag }), true);
  assert.equal(coordinator.pending(), null);
  assert.equal(coordinator.activate({ generation: 4, ...tag }), false, 'replayed activation refused');
  assert.ok(coordinator.stats().staleReceipts >= 4);
});

const expansionOf = d => d.lean.renderTableExpansion;

async function pumpUntil(f, predicate, tries = 40) {
  let diag = f.lane.getDiagnostics();
  let elapsed = 0;
  for (let i = 0; i < tries && !predicate(diag); i++) {
    elapsed += 60;
    await f.until(elapsed);
    f.lane.runner.prepareWithoutAdvance();
    await f.settle();
    diag = f.lane.getDiagnostics();
  }
  return diag;
}

test('LIFE-28: essential overflow holds the last good frame through the real worker/lane, then a tagged expansion activates a complete replacement', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
  });
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  assert.equal(before.poseTable.rows, 3, `the fitting roster publishes: ${JSON.stringify({
    poseTable: before.poseTable, expansion: expansionOf(before),
    leanTable: before.lean?.transport?.table, steps: f.clock.stepCount,
    posts: f.posts.filter(m => m.kind === 'renderTableExpansionRequest').length,
  })}`);
  assert.ok(before.poseTable.tick > 0);
  const goodTick = before.poseTable.tick;

  f.setPoseBodies(6);
  const diag = await pumpUntil(f, d => expansionOf(d).activations === 1, 60);
  assert.equal(diag.error, null);
  assert.equal(expansionOf(diag).activations, 1, 'exactly one tagged activation');
  assert.equal(diag.poseTable.rows, 6, 'the replacement pair carries the full roster');
  assert.ok(diag.poseTable.tick > goodTick, 'publication resumed on the candidate');
});

test('LIFE-28: failed expansion (allocation refused) keeps the former frame usable and reports the failure; stale receipts are rejected', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
    allocateRenderExpansion: () => { throw new Error('injected allocation failure'); },
  });
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  assert.equal(before.poseTable.rows, 3);
  const goodTick = before.poseTable.tick;
  const goodRow = before.poseTable.rows;

  f.setPoseBodies(6);
  await pumpUntil(f, d => expansionOf(d).failures >= 1, 40);
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  const diag = f.lane.getDiagnostics();
  assert.equal(diag.error, null, 'the lane stays usable on the held frame');
  assert.equal(diag.poseTable.tick, goodTick, 'former frame intact: no partial publish advanced it');
  assert.equal(diag.poseTable.rows, goodRow);
  assert.ok(expansionOf(diag).failures >= 1, 'failure is reported, not masked');
  assert.equal(expansionOf(diag).activations, 0);

  // Stale receipts from a wrong incarnation cannot activate anything.
  f.injectToLane({ kind: 'renderTableExpansionCandidate', generation: 1, incarnation: 999999, attemptId: 1 });
  f.send({ kind: 'renderTableExpansionReady', generation: 1, incarnation: 999999, attemptId: 1,
    needed: { rows: 64, beams: 64, tether: 2, projectiles: 4096 } });
  await f.settle();
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  const after = f.lane.getDiagnostics();
  assert.equal(after.poseTable.tick, goodTick, 'stale receipts changed nothing');
  assert.equal(expansionOf(after).staleReceipts, 0, 'the channel drops a foreign incarnation before the lane counts it');
  assert.equal(expansionOf(after).activations, 0);

  // The same receipt under the live tag does arrive, and is refused: nothing is pending for it.
  const { generation, incarnation, attemptId } = f.posts.find(m => m.kind === 'renderTableExpansionRequest');
  f.injectToLane({ kind: 'renderTableExpansionCandidate', generation, incarnation, attemptId });
  assert.equal(expansionOf(f.lane.getDiagnostics()).staleReceipts, 1, 'a settled generation cannot reopen');
});

const beamWeaponId = SHIPPED_WEAPONS.find(def => def.id !== 'wpn_incinerator_m').id;
const mkBeams = (n, corrupt = false) => Array.from({ length: n }, (_, i) => ({
  weaponId: beamWeaponId, sourceLife: 1, beamBurst: 1, ownerId: i + 1, beamKey: `${i + 1}:0`,
  from: corrupt ? null : { x: 0, z: 0 }, to: { x: 1, z: 1 },
}));
const expansionRequests = f => f.posts.filter(m => m.kind === 'renderTableExpansionRequest').length;

test('LIFE-28 B1: beams >> cap+1 through the REAL filler activate once in the live lane (no abandon loop)', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
  });
  f.state.mode = 'flight';
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  assert.equal(before.poseTable.rows, 3);
  const goodTick = before.poseTable.tick;
  f.setCombatBeams(mkBeams(200));
  const diag = await pumpUntil(f, d => expansionOf(d).activations === 1, 80);
  assert.equal(diag.error, null);
  assert.equal(expansionOf(diag).activations, 1, 'exactly one tagged activation for 200 beams');
  assert.equal(expansionRequests(f), 1, 'one expansion request: the candidate was sized to the true count');
  assert.equal(diag.poseTable.rows, 3);
  assert.ok(diag.poseTable.tick > goodTick, 'publication resumed on the candidate');
  await pumpUntil(f, () => f.state.render?.combatBeams?.beams?.length === 200, 40);
  assert.equal(f.state.render?.combatBeams?.beams?.length, 200, 'the fed beam group carries all 200 beams');
});

test('LIFE-28 I2: a throwing beam filler holds the former frame with one bounded expansion attempt', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
  });
  f.state.mode = 'flight';
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  const goodTick = before.poseTable.tick;
  f.setCombatBeams(mkBeams(10, true));
  await pumpUntil(f, d => expansionOf(d).failures >= 1, 40);
  await f.until(f.now() - 1000 + 600);
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  const diag = f.lane.getDiagnostics();
  assert.equal(diag.error, null, 'the lane stays usable on the held frame');
  assert.equal(diag.poseTable.tick, goodTick, 'former frame held while the filler throws');
  assert.ok(expansionOf(diag).failures >= 1, 'the failure is reported');
  assert.equal(expansionOf(diag).activations, 0);
  assert.equal(expansionRequests(f), 1, 'bounded: one request, no allocate/abandon loop at the same sizes');
});

test('LIFE-28 I3: candidate reader-construction failure frees the lane pending generation', async t => {
  let allocCalls = 0;
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
    allocateRenderExpansion: need => {
      allocCalls++;
      return allocCalls === 1 ? { buffer: new ArrayBuffer(8) }
        : createRenderTable({
          capacity: need.rows, beamCapacity: need.beams,
          tetherCapacity: need.tether, projectileCapacity: need.projectiles,
        });
    },
  });
  f.state.mode = 'flight';
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  assert.equal(before.poseTable.rows, 3);
  f.setPoseBodies(6);
  await pumpUntil(f, d => expansionOf(d).failures >= 1, 40);
  const failedDiag = f.lane.getDiagnostics();
  assert.equal(expansionOf(failedDiag).pendingGeneration, -1,
    'reader-construction failure clears coordinator pending instead of wedging every later request');
  assert.equal(failedDiag.poseTable.rows, 3, 'former frame intact through the failure');
  f.setPoseBodies(7);
  const diag = await pumpUntil(f, d => expansionOf(d).activations === 1, 60);
  assert.equal(expansionOf(diag).activations, 1, 'a later, larger expansion still activates');
  assert.equal(diag.poseTable.rows, 7);
});

test('LIFE-28 B2: Continue pressed during a candidate expansion completes with the correct picture', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
    holdExpansionKinds: ['renderTableExpansionCandidate'],
  });
  f.state.mode = 'flight';
  f.state.timeScale = 1;
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  const goodTick = before.poseTable.tick;
  f.state.render ??= {};
  f.state.render.admissionRunGeneration = 7;
  f.state.render.continueAdmission = {
    admission: 7, receipt: null, picture: null, submittedFrame: 1, uncoveredFrame: 1,
  };
  f.lane.runner.setClockActive(true);
  await f.settle();
  await f.until(f.now() - 1000 + 120);
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  // Expansion starts; the candidate ack is held so the candidate exists
  // worker-side (publishing into its private descriptor) but cannot activate.
  f.setPoseBodies(6);
  await pumpUntil(f, () => f.posts.some(m => m.kind === 'renderTableExpansionCandidate'), 60);
  assert.ok(f.posts.some(m => m.kind === 'renderTableExpansionCandidate'),
    'candidate ack was posted (and held): a candidate is mid-expansion');
  // Continue is pressed now: the sealed restore publishes while admission holds
  // autonomous stepping. It must land in the ACTIVE descriptor.
  const receipt = f.stageContinuePicture(7);
  assert.ok(Number.isSafeInteger(receipt.tablePublish), 'restore receipt names a publish');
  await f.settle();
  // Even with the ack released, activation stays suppressed while the admission
  // receipt is unmatched; the match against the active reader then completes.
  f.releaseExpansionMessages('renderTableExpansionCandidate');
  await f.settle();
  for (let i = 0; i < 5 && !f.state.render.continueAdmission.picture; i++) {
    f.lane.runner.prepareWithoutAdvance();
    await f.settle();
  }
  const matched = f.lane.getDiagnostics();
  assert.equal(expansionOf(matched).activations, 0, 'no activation while the admission receipt was unmatched');
  const picture = f.state.render.continueAdmission.picture;
  assert.ok(picture, 'the Continue picture matched (no admission deadlock)');
  assert.equal(picture.tablePublish, receipt.tablePublish, 'picture is the active-writer restore publish');
  assert.equal(picture.tableEpoch, receipt.tableEpoch);
  assert.equal(picture.tick, receipt.tick);
  assert.equal(picture.playerGeneration, receipt.playerGeneration);
  // Admission opens through the lane ready path; stepping resumes and the
  // candidate (still building) activates normally afterwards.
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  const diag = await pumpUntil(f, d => expansionOf(d).activations === 1, 80);
  assert.equal(diag.error, null);
  assert.equal(expansionOf(diag).activations, 1, 'expansion completes after admission opens');
  assert.equal(diag.poseTable.rows, 6, 'the replacement pair carries the full roster');
  assert.ok(diag.poseTable.tick > goodTick);
});

test('LIFE-28 I1: abandon-after-pair-ready reverts the lane to the active reader', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
    holdExpansionKinds: ['renderTableExpansionCandidate', 'renderTableExpansionFailed'],
  });
  f.state.mode = 'flight';
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  assert.equal(before.poseTable.rows, 3);
  const startSteps = f.clock.stepCount;
  f.setPoseBodies(6);
  // Pump worker ticks only (no lane prepare): the candidate (cap 6) publishes a
  // complete adjacent pair into its private descriptor.
  for (let elapsed = 17; elapsed <= 17 * 30; elapsed += 17) {
    await f.until(elapsed);
    if (f.posts.some(m => m.kind === 'renderTableExpansionCandidate')
      && f.clock.stepCount >= startSteps + 5) break;
  }
  assert.ok(f.posts.some(m => m.kind === 'renderTableExpansionCandidate'), 'candidate ack posted (held)');
  // Occupancy spikes past even the candidate: it abandons on its next tick and
  // posts Failed (held, so the lane has not seen the abandonment yet).
  f.setPoseBodies(7);
  for (let elapsed = 17; elapsed <= 17 * 30; elapsed += 17) {
    await f.until(f.now() - 1000 + 17);
    if (f.posts.some(m => m.kind === 'renderTableExpansionFailed')) break;
  }
  assert.ok(f.posts.some(m => m.kind === 'renderTableExpansionFailed'), 'abandon posted Failed (held)');
  f.setPoseBodies(3);
  // Release only the ack: the lane sees a pair-ready candidate and activates,
  // exactly the race window. The worker counts that activation stale.
  f.releaseExpansionMessages('renderTableExpansionCandidate');
  await f.settle();
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  const activated = f.lane.getDiagnostics();
  assert.equal(expansionOf(activated).activations, 1, 'lane activated on the pair before seeing Failed');
  const deadTick = activated.poseTable.tick;
  assert.equal(activated.poseTable.rows, 6, 'lane is (wrongly, briefly) on the candidate pair');
  // The held Failed now arrives: the lane must revert to the active reader the
  // worker kept, not stay diverged on the dead candidate.
  f.releaseExpansionMessages('renderTableExpansionFailed');
  await f.settle();
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  const reverted = f.lane.getDiagnostics();
  assert.ok(expansionOf(reverted).reverts >= 1, 'lane reverted to the active reader');
  const diag = await pumpUntil(f, d => d.poseTable.tick > deadTick && d.poseTable.rows === 3, 60);
  assert.ok(diag.poseTable.tick > deadTick, 'the active writer publishes again through the reverted reader');
  assert.equal(diag.poseTable.rows, 3);
  assert.equal(diag.error, null);
});

test('LIFE-28 I4: a thrown worker expansion post retries boundedly and still activates', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
  });
  f.state.mode = 'flight';
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  assert.equal(before.poseTable.rows, 3);
  f.setExpansionPostFailures(1);
  f.setPoseBodies(6);
  const diag = await pumpUntil(f, d => expansionOf(d).activations === 1, 60);
  assert.equal(expansionOf(diag).activations, 1, 'the retried request activated the candidate');
  assert.equal(expansionRequests(f), 1, 'the request was delivered exactly once by the retry');
  assert.equal(diag.poseTable.rows, 6);
});

test('LIFE-28 I4: permanently failing expansion posts drop boundedly, then a healed port re-asks', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
  });
  f.state.mode = 'flight';
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  const goodTick = before.poseTable.tick;
  assert.equal(before.poseTable.rows, 3);
  f.setExpansionPostFailures(1000);
  f.setPoseBodies(6);
  await f.until(f.now() - 1000 + 3000);
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  const heldDiag = f.lane.getDiagnostics();
  assert.equal(heldDiag.poseTable.tick, goodTick, 'former frame held while posts fail');
  assert.equal(expansionRequests(f), 0, 'no request ever landed while the port threw');
  const workerExpansion = f.posts.filter(m => m.clockDiagnostics?.lean?.renderExpansion).at(-1)?.clockDiagnostics?.lean?.renderExpansion;
  assert.ok(workerExpansion?.postDrops >= 1,
    `bounded drops are reported (worker expansion: ${JSON.stringify(workerExpansion)})`);
  f.setExpansionPostFailures(0);
  const diag = await pumpUntil(f, d => expansionOf(d).activations === 1, 80);
  assert.equal(expansionOf(diag).activations, 1, 'after the port heals the worker re-asks and activates');
  assert.equal(diag.poseTable.rows, 6);
});

test('LIFE-28 I4: a dropped candidate ack re-posts after the port heals and activates', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, poseBodies: 3,
  });
  f.state.mode = 'flight';
  const before = await pumpUntil(f, d => d.poseTable.rows === 3 && d.poseTable.tick > 0);
  assert.equal(before.poseTable.rows, 3);
  const goodTick = before.poseTable.tick;
  // Throw only on the candidate ack, across its whole bounded retry window.
  // The Request still lands, so a healthy candidate is created and publishes;
  // only its ack is lost (the sub-path the earlier I4 tests throw past).
  f.setExpansionPostFailures(100, 'renderTableExpansionCandidate');
  f.setCombatBeams(mkBeams(200));
  await f.until(f.now() - 1000 + 3000);
  f.lane.runner.prepareWithoutAdvance();
  await f.settle();
  const heldDiag = f.lane.getDiagnostics();
  assert.equal(expansionOf(heldDiag).activations, 0, 'no activation while the candidate ack is dropped');
  assert.equal(expansionRequests(f), 1, 'the healthy candidate came from the one landed request');
  const workerExpansion = f.posts.filter(m => m.clockDiagnostics?.lean?.renderExpansion).at(-1)?.clockDiagnostics?.lean?.renderExpansion;
  assert.ok(workerExpansion?.postDrops >= 1,
    `the ack exhausted its bounded retries (worker expansion: ${JSON.stringify(workerExpansion)})`);
  assert.ok((workerExpansion?.candidateGeneration ?? -1) >= 0,
    'the candidate is still current: a dropped ack, not a dead candidate');
  // Heal: the next candidate publish must re-post the ack (acked was reset on
  // drop), opening the lane's ack gate for the SAME candidate.
  f.setExpansionPostFailures(0);
  const diag = await pumpUntil(f, d => expansionOf(d).activations === 1, 80);
  assert.equal(diag.error, null);
  assert.equal(expansionOf(diag).activations, 1, 'the healed ack activated the same candidate');
  assert.equal(expansionRequests(f), 1, 'no re-ask: the healthy candidate was never orphaned');
  assert.equal(diag.poseTable.rows, 3);
  const advanced = await pumpUntil(f, d => d.poseTable.tick > goodTick, 20);
  assert.ok(advanced.poseTable.tick > goodTick,
    `lane kept reading the live candidate after the ack healed (tick ${advanced.poseTable.tick} > held ${goodTick})`);
});

test('LIFE-28 I4: a thrown lane expansion receipt retries from the frame pump and activates', async t => {
  const f = await fixture(t, {
    bodies: 0, publishPoses: true, renderTableCapacity: 4, poseBodies: 3,
  });
  f.state.mode = 'flight';
  const before = await pumpUntil(f, d => d.poseTable.rows === 3);
  assert.equal(before.poseTable.rows, 3);
  f.failLaneExpansionReceipts(1);
  f.setPoseBodies(6);
  const diag = await pumpUntil(f, d => expansionOf(d).activations === 1, 80);
  assert.equal(expansionOf(diag).activations, 1, 'the retried Ready receipt reached the worker');
  assert.ok(expansionOf(diag).receiptPostFailures >= 1, 'the lane counted the thrown receipt post');
  assert.equal(diag.poseTable.rows, 6);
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
  await f.pause();
  await f.releaseAcks();
  assert.deepEqual(f.seenEvents, Array.from({ length: f.generatedEvents() }, (_, i) => i + 1));
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('the page reports only clock readings the worker sent', async t => {
  const f = await fixture(t, { bodies: 4 });
  await f.until(400);
  const sent = f.posts.filter(post => post.kind === 'leanDurable' && post.clockDiagnostics).at(-1);
  const shown = f.lane.getDiagnostics().workerClockLastDiagnostics;
  assert.ok(shown.steps > 0, 'the page holds a reading from a running clock');
  assert.deepEqual(Object.keys(shown).filter(key => !(key in sent.clockDiagnostics)), []);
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

// ---- LIFE-34 staged candidate -------------------------------------------------

function fakeHostAdapter(record, name, { failPost = false } = {}) {
  const adapter = {
    name, posts: [], terminated: false, messageHandler: null, errorHandler: null,
    post(message) {
      record.push(`post:${name}:${message.kind}`);
      if (failPost) throw new Error('allocation refused');
      adapter.posts.push(message);
    },
    onMessage(handler) { adapter.messageHandler = handler; return () => { adapter.messageHandler = null; }; },
    onError(handler) { adapter.errorHandler = handler; return () => { adapter.errorHandler = null; }; },
    terminate() { adapter.terminated = true; record.push(`terminate:${name}`); },
  };
  return adapter;
}

function stubLaneBuild(built) {
  return (options, channel) => {
    built.push(channel);
    const runner = { isClosed: () => false, close() {} };
    return {
      incarnation: channel.incarnation, attemptId: channel.attemptId, runner, journal: {},
      readyPromise: Promise.resolve(), close() {},
    };
  };
}

test('LIFE-34: one pending attempt slot supersedes B before the next attempt and never exceeds A+B', async () => {
  const record = [];
  const host = new SimWorkerHost(null);
  const first = fakeHostAdapter(record, 'a1');
  const c1 = host.start({ channel: first });
  assert.equal(host.attemptId, 1);
  assert.deepEqual(host.pendingAttempt, { attemptId: 1, kind: 'prewarm', incarnation: c1.incarnation });
  // A repeated prewarm joins the same attempt instead of minting another.
  assert.equal(host.start({ channel: fakeHostAdapter(record, 'unused') }), c1);
  assert.equal(host.attemptId, 1);

  const second = fakeHostAdapter(record, 'a2');
  const c2 = host.stageCandidate({ channel: second }, 'continue');
  assert.equal(first.terminated, true, 'superseded candidate is released');
  assert.ok(record.indexOf('terminate:a1') < record.indexOf('post:a2:prepare'),
    'supersession releases B before the next attempt posts anything');
  assert.equal(host.pendingAttempt.attemptId, 2);
  assert.equal(c2.attemptId, 2);

  // An obsolete ready from the superseded incarnation settles nothing.
  c1.receive({ kind: 'ready', seq: 'sim-init-title' });
  assert.equal(c1.simInitReadyResult(), null);
  assert.equal(host.pendingAttempt.attemptId, 2, 'the live candidate is untouched');

  // Title adoption promotes the pending candidate through the same slot.
  const built = [];
  const facade = host.adopt({}, stubLaneBuild(built));
  assert.equal(built[0], c2, 'adopt builds the lane on the staged candidate');
  assert.equal(host.pendingAttempt, null, 'promotion consumes the slot');
  assert.equal(facade.attemptId, 2);
  assert.equal(facade.incarnation, c2.incarnation);

  // A live world plus at most one candidate: staging again releases only B.
  const third = fakeHostAdapter(record, 'a3');
  const c3 = host.stageCandidate({ channel: third }, 'retry');
  assert.equal(second.terminated, false, 'the live lane channel is never superseded');
  assert.equal(host.pendingAttempt.attemptId, 3);
  assert.equal([c2, c3].filter(channel => !channel.terminated && !channel.closed).length, 2,
    'never more than two simulation incarnations including standby');
  const fourth = fakeHostAdapter(record, 'a4');
  host.stageCandidate({ channel: fourth }, 'retry');
  assert.equal(third.terminated, true);
  assert.equal(second.terminated, false);
  assert.equal(host.pendingAttempt.attemptId, 4, 'attempt ids stay monotonic across supersession');
  host.dispose();
  assert.equal(fourth.terminated, true);
  assert.equal(second.terminated, true);
  assert.equal(host.pendingAttempt, null);
});

test('LIFE-34: a rejected allocation terminates the candidate and frees the slot', () => {
  const record = [];
  const host = new SimWorkerHost(null);
  const bad = fakeHostAdapter(record, 'bad', { failPost: true });
  assert.throws(() => host.stageCandidate({ channel: bad }, 'continue'), /allocation refused/);
  assert.equal(bad.terminated, true, 'the rejected candidate owns no incarnation');
  assert.equal(host.pendingAttempt, null, 'the slot is free for the next attempt');
  assert.equal(host.attemptId, null);
  const good = fakeHostAdapter(record, 'good');
  const channel = host.stageCandidate({ channel: good }, 'retry');
  assert.equal(host.pendingAttempt.attemptId, 2, 'the rejected allocation still consumed its attempt id');
  assert.equal(channel.attemptId, 2);
  host.dispose();
});

test('LIFE-34: a candidate worker failure leaves the live lane facade untouched', async () => {
  const record = [];
  const host = new SimWorkerHost(null);
  const built = [];
  const facade = host.adopt({ channel: fakeHostAdapter(record, 'live') }, stubLaneBuild(built));
  const candidateAdapter = fakeHostAdapter(record, 'candidate');
  const candidate = host.stageCandidate({ channel: candidateAdapter }, 'continue');
  candidateAdapter.errorHandler(new Error('worker died'));
  assert.equal(candidate.terminated, false, 'failure alone does not terminate the candidate');
  assert.equal(host.adopt({}, stubLaneBuild(built)), facade, 'active world keeps its facade');
  assert.equal(built.length, 1, 'no second lane is built over the failure');
  host.stageCandidate({ channel: fakeHostAdapter(record, 'next') }, 'retry');
  assert.equal(candidate.terminated, true, 'the failed candidate is released by supersession');
  host.dispose();
});

test('LIFE-34: freeze holds A at its completed tick, suppresses controls, resume applies the next command once', async t => {
  const f = await fixture(t, { bodies: 1 });
  f.state.mode = 'flight';
  f.state.timeScale = 1;
  await f.until(120);
  const runner = f.lane.runner;
  assert.equal(runner.isCandidateFrozen(), false);
  let contact;
  const pad = createChaseTrackpad(laneDomEvent, { subscribe(read) { contact = read; } });
  const pair = (x, dx = 10, dy = 0) => [{ id: 1, x: x - dx, y: -dy }, { id: 2, x: x + dx, y: dy }];
  pad.tick('precision', f.now());
  contact(pair(0));
  contact(pair(15));
  pad.tick('precision', f.now());
  runner.prepareWithoutAdvance();
  await f.settle();
  await f.until(160);
  const gestures = () => f.appliedCommands.map(({ command }) => command.p?.d)
    .filter(d => d?.type === 'chaseStick').map(d => [d.turn, d.pitch, d.roll, d.cancel]);
  assert.deepEqual(gestures(), [[1, 0, 0, false]], 'the original pilot is holding a turn');
  const tickAtFreeze = f.state.tick;
  const receipt = runner.freezeForCandidate();
  await f.settle();
  assert.ok(receipt.tick > 0, 'receipt names a completed tick');
  assert.equal(receipt.tick, tickAtFreeze, 'receipt names the exact halted tick');
  assert.equal(receipt.tick, f.state.tick, 'no step completes behind the freeze past the receipt');
  assert.equal(receipt.commandSequence, f.lane.getDiagnostics().workerClockLastAppliedCommandSequence,
    'receipt confirms exactly the commands main had applied at the freeze');
  assert.equal(receipt.incarnation, f.lane.getDiagnostics().incarnation);
  assert.equal(receipt.attemptId, f.lane.getDiagnostics().attemptId);
  assert.equal(receipt.clockActive, false);
  assert.equal(runner.isCandidateFrozen(), true);
  assert.equal(f.lane.getDiagnostics().candidateFrozen, true);

  const frozenTick = f.state.tick;
  const frozenSteps = f.clock.stepCount;
  const frozenEntities = f.state.entities;
  const pointerFrame = f.state.render?.flightPointer;
  contact(pair(-15));
  pad.tick('precision', f.now());
  contact(pair(0, 6, 8)); // Centre both axes in the rejected twist, then lift.
  contact([]);
  contact([]);
  pad.tick('precision', f.now());
  laneDomEvent({ type: 'keydown', code: 'KeyF', pressed: true, timeStamp: 500 });
  runner.prepareWithoutAdvance();
  await f.settle();
  await f.until(320);
  const frozenPress = f.appliedCommands.map(({ command }) => command.p?.d)
    .filter(d => d?.code === 'KeyF' && d?.timeStamp === 500);
  assert.equal(frozenPress.length, 0, 'no control reaches the frozen world');
  assert.equal(f.state.tick, frozenTick, 'tick holds while the candidate stages');
  assert.equal(f.clock.stepCount, frozenSteps, 'no step runs behind the freeze');
  assert.equal(f.state.entities, frozenEntities, 'A keeps its world mirror');
  assert.equal(f.state.render?.flightPointer, pointerFrame, 'A keeps its presented frame pointer');
  assert.equal(runner.isClosed(), false, 'A is kept, not closed');

  assert.equal(runner.resumeFromCandidate(), true, 'resume restores the pre-freeze clock request');
  assert.equal(runner.isCandidateFrozen(), false);
  laneDomEvent({ type: 'keydown', code: 'KeyF', pressed: true, timeStamp: 600 });
  runner.prepareWithoutAdvance();
  runner.heartbeat(f.now());
  await f.settle();
  await f.until(420);
  assert.ok(f.state.tick > frozenTick, 'tick continues from the frozen step, never replays');
  const resumed = f.appliedCommands.map(({ command }) => command.p?.d)
    .filter(d => d?.code === 'KeyF' && d?.timeStamp === 600);
  assert.equal(resumed.length, 1, 'the next command after resume applies exactly once');
  assert.deepEqual(gestures().slice(1), [[0, 0, 0, true]],
    'the old pilot can release during staging without accepting steering or a roll');
});

test('LIFE-34B I1: clock requests during freeze never step behind it and resume restores the latest request', async t => {
  const f = await fixture(t, { bodies: 1 });
  f.state.mode = 'flight';
  f.state.timeScale = 1;
  await f.until(120);
  const runner = f.lane.runner;

  // A veil-lift/graphics active request lands while frozen: recorded, not
  // posted — the worker clock stays stopped behind the freeze.
  runner.freezeForCandidate();
  await f.settle();
  const frozenTick = f.state.tick;
  const frozenSteps = f.clock.stepCount;
  assert.equal(runner.setClockActive(true), false, 'the active request records intent without waking the worker');
  assert.equal(f.lane.getDiagnostics().workerClockRequested, false);
  runner.prepareWithoutAdvance();
  await f.settle();
  await f.until(320);
  assert.equal(f.state.tick, frozenTick, 'no step runs behind the freeze');
  assert.equal(f.clock.stepCount, frozenSteps);
  assert.equal(runner.resumeFromCandidate(), true, 'resume restores the latest (active) request');
  runner.heartbeat(f.now());
  await f.settle();
  await f.until(520);
  assert.ok(f.state.tick > frozenTick, 'tick continues after resume');

  // A pause lands while frozen: it wins over the pre-freeze active request.
  await f.settle();
  runner.freezeForCandidate();
  await f.settle();
  const heldTick = f.state.tick;
  const heldSteps = f.clock.stepCount;
  assert.equal(runner.setClockActive(false), false);
  assert.equal(runner.resumeFromCandidate(), false, 'resume restores the latest (paused) request');
  await f.settle();
  await f.until(720);
  assert.equal(f.state.tick, heldTick, 'resume never un-pauses behind the player pause');
  assert.equal(f.clock.stepCount, heldSteps);
  runner.setClockActive(true);
  runner.heartbeat(f.now());
  await f.settle();
  await f.until(920);
  assert.ok(f.state.tick > heldTick, 'an explicit active request after resume runs again');
});

test('LIFE-34B I2: pre-freeze ring contents do not execute after the stop and the receipt is exact', async t => {
  const f = await fixture(t, { bodies: 1 });
  f.state.mode = 'flight';
  f.state.timeScale = 1;
  await f.until(120);
  await f.settle();
  const runner = f.lane.runner;
  const tick0 = f.state.tick;
  const steps0 = f.clock.stepCount;
  const cmd0 = f.lane.getDiagnostics().workerClockLastAppliedCommandSequence;

  // A motion control sits in the envelope ring unflushed at the freeze.
  laneDomEvent({ type: 'mousemove', clientX: 321, clientY: 123, timeStamp: 700 });
  const receipt = runner.freezeForCandidate();
  await f.settle();
  assert.equal(receipt.tick, tick0, 'receipt names the exact halted tick');
  assert.equal(receipt.commandSequence, cmd0, 'receipt names the exact halted command sequence');
  assert.equal(f.state.tick, tick0);
  assert.equal(f.clock.stepCount, steps0, 'no step executes after the stop');
  assert.equal(f.lane.getDiagnostics().workerClockLastAppliedCommandSequence, cmd0);
  const queued = f.appliedCommands.map(({ command }) => command.p?.d)
    .filter(d => d?.timeStamp === 700);
  assert.equal(queued.length, 0, 'ring contents queued before the freeze never execute behind the stop');

  assert.equal(runner.resumeFromCandidate(), true);
  await f.settle();
  await f.until(320);
  const resumed = f.appliedCommands.map(({ command }) => command.p?.d)
    .filter(d => d?.timeStamp === 700);
  assert.equal(resumed.length, 1, 'the queued control applies exactly once on resume');
});
