import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { FixedStepClock, nextFixedStepDeadline, SIM_DT, CLOCK_WORK_BUDGET_MS, MAX_DEBT_TICKS, MAX_DEBT_SECONDS } from '../src/core/clock.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { laneDomEvent } from '../src/core/simLaneCommands.js';
import { createPoseTableWriter } from '../src/core/simPoseTable.js';
import { createGameplayFactWriter } from '../src/core/simGameplayFactChannel.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA,
  createCombatDrawPacketWriter,
  createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import {
  postCombatPictureTransfer, rejectCombatPictureSource, stageCombatPictureSource,
} from '../src/runtime/combatPicturePublisher.js';
import { createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { planSwarmTerrainStock } from '../src/systems/swarmArena.js';
import { createRepresentativeCombatActorWriter } from '../src/runtime/representativeCombatActors.js';
import { createAdventurePlacePictureCollector } from '../src/runtime/adventurePlacePicture.js';
import { createAdventureFieldPictureCollector } from '../src/runtime/adventureFieldPicture.js';
import { createAdventureFarPictureCollector } from '../src/runtime/adventureFarPicture.js';
import { createCombatLineAcquisitionWriter } from '../src/runtime/combatLineFrames.js';
import {
  stampCapturedImpactCue,
  createRequiredCombatOutcomeProducer,
  isRequiredCombatOutcome,
} from '../src/runtime/requiredCombatOutcomes.js';
import { ACTIVE_COMBAT_BEAM_CAPACITY } from '../src/runtime/combatBeamFrames.js';
import { writeCommittedCombatFrame } from '../src/runtime/committedCombatFrame.js';
import {
  bindSabEnvelopeChannel,
  encodeReplyForSab,
  sabEnvelopeDrain,
  sabEnvelopePostReply,
  sabEnvelopeReplyHasCapacity,
  sabEnvelopeTryPostReply,
  sabEnvelopeWaitCommand,
  SAB_CMD_SEQ_INDEX,
  SAB_ENV_KIND,
  SAB_REPLY_FREE_INDEX,
  SAB_REPLY_SEQ_INDEX,
  SAB_STRUCTURED_CODEC,
} from '../scripts/lib/simSabEnvelope.mjs';

// Execute the production browser adapter and main transport with a deterministic scheduler.
// Only the authoritative host is replaced: these checks isolate transport pressure from physics
// cost, browser scheduling and hardware. No alternate clock/coalescer implementation is used.
const workerSource = readFileSync(new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url), 'utf8');
const adapterSource = workerSource
  .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*/g, '')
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
  stepCostMs = 0, wakeDelays = [], onWake, eventFor = id => ({ t: 'fixture:one-shot', p: { id } }) } = {}) {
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
  const heldAcks = [];
  const seenEvents = [];
  const seenImpacts = [];
  const state = createGameState(4242);
  const bus = createBus();
  bus.on('fixture:one-shot', event => seenEvents.push(event.id));
  bus.on('physics:impact', event => seenImpacts.push(event.id));
  const context = vm.createContext({
    ...workerImports,
    performance: { now: () => now, timeOrigin: 0 },
    setTimeout(fn, delay) {
      const key = ++nextTimer;
      timers.set(key, { fn, at: now + delay });
      timerDelays.push(delay);
      maxPendingTimers = Math.max(maxPendingTimers, timers.size);
      return key;
    },
    clearTimeout(key) { timers.delete(key); },
    self: { postMessage(reply) { posts.push(structuredClone(reply)); receive?.(structuredClone(reply)); } },
    nowNs: () => BigInt(Math.floor(now * 1e6)),
    bindSabJournalArena: () => null,
    sabFreePackSlot() {},
    // The eval'd adapter strips its imports; inject the real module bindings it expects.
    // The one fixed-step clock (src/core/clock.js); its wall reading is this harness's own clock.
    FixedStepClock, nextFixedStepDeadline, SIM_DT, CLOCK_WORK_BUDGET_MS, MAX_DEBT_TICKS, MAX_DEBT_SECONDS,
    clockNowMs: () => now,
    createPoseTableWriter,
    createGameplayFactWriter,
    COMBAT_DRAW_PACKET_SCHEMA,
    createCombatDrawPacketWriter,
    createSharedCombatDrawPacket,
    postCombatPictureTransfer,
    rejectCombatPictureSource,
    stageCombatPictureSource,
    createProjectileDrawWriter,
    SWARM_RULESET,
    planSwarmTerrainStock,
    createRepresentativeCombatActorWriter,
    createAdventurePlacePictureCollector,
    createAdventureFieldPictureCollector,
    createAdventureFarPictureCollector,
    createCombatLineAcquisitionWriter,
    stampCapturedImpactCue,
    createRequiredCombatOutcomeProducer,
    isRequiredCombatOutcome,
    ACTIVE_COMBAT_BEAM_CAPACITY,
    writeCommittedCombatFrame,
    bindSabEnvelopeChannel,
    encodeReplyForSab,
    sabEnvelopeDrain,
    sabEnvelopePostReply,
    sabEnvelopeReplyHasCapacity,
    sabEnvelopeTryPostReply,
    sabEnvelopeWaitCommand,
    SAB_CMD_SEQ_INDEX,
    SAB_ENV_KIND,
    SAB_REPLY_FREE_INDEX,
    SAB_REPLY_SEQ_INDEX,
    SAB_STRUCTURED_CODEC,
    loadModelTruthCensus: async () => {},
    createSimHost: () => {
      const host = { state: { tick: 0 } };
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
        drainStorageOps: () => [], hasPendingDurable: () => false, reclaimLaneStorage() {},
        applyPresentationTimeEffects() {}, effectiveTimeScale: () => ownerScale,
        flightStepDiagnostics: () => null, releaseFlightControls() {},
        peekFlightActionReceipts: () => null, acknowledgeFlightActions() {},
        continueAdmissionHeld: () => false, inspectContinueAdmission: () => null,
        resolveContinueAdmission: () => ({ status: 'rejected' }),
        async openSimulationTurn(directive) { return { directive, reply: null }; },
        async advanceSimulationTurn(turn) { turn.reply = await hostTick(turn.directive); },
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
    state, lane, posts, seenEvents, seenImpacts, batches, appliedCommands, timerDelays, clock: context.fixture.clock,
    send,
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

test('delayed consumer keeps cheap worker ticking with one latest scalar row per body and ordered events', async t => {
  const f = await fixture(t);
  await f.until(1000);
  assert.ok(f.clock.stepCount >= 59, 'one second of worker time advances at fixed-step cadence without presentation ACKs');
  assert.equal(f.clock.shedStepCount, 0);
  assert.ok(f.posts.filter(p => p.kind === 'clockTick').length <= 4,
    'replies may pipeline only up to the bounded outstanding window before coalescing resumes');
  assert.equal(f.deliveredAcks(), 0, 'the fixture did not secretly release a consumer ACK');
  assert.equal(f.clock.sentAwaitingAck, true);
  assert.equal(f.clock.backpressured, false);
  assert.equal(f.clock.latestReply.clockDiagnostics.retainedVitals, 142);
  assert.equal(f.clock.latestReply.clockDiagnostics.retainedDomainUpdates, 1);
  assert.ok(f.clock.durableCount < 250, 'repeated scalar snapshots do not consume the durable backlog allowance');
  const newestTick = f.clock.stepCount;
  await f.pause();
  await f.releaseAcks();
  assert.equal(f.state.entities.get(1).rot, newestTick);
  assert.equal(f.state.fuel.current, newestTick);
  assert.deepEqual(f.seenEvents, Array.from({ length: f.generatedEvents() }, (_, i) => i + 1));
  assert.equal(f.clock.sentAwaitingAck, false);
  assert.equal(f.lane.getDiagnostics().error, null);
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

test('true one-shot backlog remains bounded and its pressure is reported before ACK recovery', async t => {
  const f = await fixture(t, {
    eventsPerTick: 300,
    eventFor: id => id % 300 === 1
      ? { t: 'fixture:one-shot', p: { id } }
      : { t: 'physics:impact', p: { id, playerInvolved: false } },
    payload: ({ tick }) => ({
      spawnInfos: Array.from({ length: 200 }, (_, i) => info(9000 + tick * 200 + i)),
    }),
  });
  f.lane.runner.heartbeat();
  await f.until(1000);
  assert.equal(f.clock.backpressured, true, 'durable pressure is still reported while rows retain');
  assert.ok(f.clock.durableCount >= 4096,
    `the durable queue must reach the pressure flag: ${f.clock.durableCount}`);
  assert.equal(f.clock.latestReply.clockDiagnostics.backpressured, true, 'diagnostics reflect pressure after merging');
  assert.equal(f.clock.backpressureEpisodes, 1);
  const stepsDuringPressure = f.clock.stepCount;
  await f.until(1600);
  assert.ok(f.clock.stepCount > stepsDuringPressure,
    'a stopped consumer cannot stop authoritative flight while durable rows retain');
  await f.pause();
  await f.releaseAcks();
  assert.deepEqual(f.seenEvents, Array.from({ length: f.generatedEvents() / 300 }, (_, i) => i * 300 + 1),
    'the durable one-shots all arrive in order');
  assert.ok(f.seenImpacts.every((v, i) => i === 0 || v > f.seenImpacts[i - 1]),
    'ambient impacts are delivered in order and without duplicates');
  const shedImpacts = f.generatedEvents() - f.seenEvents.length - f.seenImpacts.length;
  assert.ok(shedImpacts > 0, 'the worker actually sheds stale ambient impacts');
  assert.equal(f.lane.getDiagnostics().workerClockLastDiagnostics.shedEvents, shedImpacts);
  assert.ok(f.lane.getDiagnostics().workerClockLastDiagnostics.backpressureEpisodes >= 1);
  assert.ok(f.clock.backpressureTotalMs > 0);
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('a heartbeat recovers a lost reply credit without waiting for a journal rebuild', async t => {
  const f = await fixture(t, { bodies: 4 });
  await f.until(500);
  const applied = f.posts.filter(message => message.kind === 'clockTick').at(-1);
  assert.ok(applied);
  // 173afdeea4: the reply window is 2 in flight (was 4) — replies stop flooding a busy main.
  assert.equal(f.clock.unackedSequences.length, 2);
  assert.equal(f.deliveredAcks(), 0);
  assert.equal(f.state.tick, applied.stateTick);
  assert.ok(f.clock.stepCount > f.state.tick, 'authoritative motion outlasted the reply window');

  await f.sampleHeartbeat(applied.clockSequence, applied.journalEnd, 1);
  assert.equal(f.clock.unackedSequences.length, 2, 'a stale lifecycle cannot release current credits');
  await f.sampleHeartbeat(applied.clockSequence + 1, applied.journalEnd, 0);
  assert.equal(f.clock.unackedSequences.length, 2, 'a future watermark cannot release current credits');
  await f.sampleHeartbeat(applied.clockSequence, applied.journalEnd, 0);
  await f.until(600);
  assert.ok(f.state.tick > applied.stateTick, 'the next pose arrives without the watchdog');
  assert.equal(f.clock.staleAckRecoveries, 0);
  assert.equal(f.deliveredAcks(), 0);
});

test('delayed reply respects reused entity lives and ancestor domain reset order', async t => {
  const updates = [
    [],
    [{ segs: ['combat', 'attachments'], v: { byId: { old: { state: 'active' } } } }],
    [{ segs: ['combat', 'attachments', 'byId', 'old'], v: { state: 'broken' } }],
    [{ segs: ['combat', 'attachments'], v: null }],
    [{ segs: ['combat', 'attachments'], v: {} }],
    [{ segs: ['combat', 'attachments', 'byId', 'stale'], v: { state: 'active' } }],
    [{ segs: ['combat', 'attachments'], v: null }],
    [{ segs: ['combat', 'attachments'], v: {} }],
    [{ segs: ['combat', 'attachments', 'byId', 'fresh'], v: { state: 'active' } }],
  ];
  const f = await fixture(t, { bodies: 0, payload: ({ calls }) => {
    const records = calls === 1 ? [{ kind: 1, id: 7, generation: 1 }]
      : calls === 2 ? [{ kind: 3, id: 7, generation: 1, x: -20 }]
      : calls === 3 ? [{ kind: 2, id: 7, generation: 1 }]
      : calls === 4 ? [{ kind: 1, id: 7, generation: 2 }]
      : calls === 5 ? [{ kind: 3, id: 7, generation: 2, x: 50 }]
      : calls === 6 ? [{ kind: 1, id: 8, generation: 1 }]
      : calls === 7 ? [{ kind: 2, id: 8, generation: 1 }] : [];
    return { records, domainUpdates: updates[calls - 1] || [],
      spawnInfos: calls === 1 ? [info(7, 100, 10)] : calls === 4 ? [info(7, 101, 80)] : calls === 6 ? [info(8)] : [],
      entityVitals: calls <= 2 ? [[7, { hull: 9 }]] : [],
    };
  } });
  await f.until(40);
  const old = f.state.entities.get(7);
  await f.until(200);
  await f.pause();
  await f.releaseAcks();
  const fresh = f.state.entities.get(7);
  assert.notEqual(fresh, old);
  assert.equal(old.alive, false);
  assert.equal(fresh.occupantGeneration, 101);
  assert.equal(fresh.hull, 80, 'old-life vitals cannot overwrite the replacement spawn');
  assert.equal(fresh.pos.x, 50, 'only the newest journal generation supplies the pose');
  assert.equal(f.state.entities.has(8), false, 'a coalesced spawn followed by retire is not resurrected');
  assert.deepEqual(f.state.combat.attachments, { byId: { fresh: { state: 'active' } } });
  assert.deepEqual(f.seenEvents, Array.from({ length: f.generatedEvents() }, (_, i) => i + 1));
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

test('recoverable late worker wakes retain debt and catch up through bounded yielded batches', async t => {
  let injectedAtTick = null;
  const f = await fixture(t, { bodies: 4, stepCostMs: 4,
    wakeDelays: [1000 / 30, ...Array(19).fill(0), 1000 / 30],
    onWake: ({ clock }) => {
      if (injectedAtTick === null && clock.accumulator >= 1 / 60) {
        injectedAtTick = clock.stepCount;
        laneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true });
      }
    },
  });
  await f.until(1000);
  // ONE WORLD CLOCK: delays within the 3-tick debt cap catch up in <= 2-step yielded turns with
  // no legacy clock dilation, while input still interleaves before carried debt drains.
  assert.ok(f.clock.stepCount >= 55, 'recoverable scheduling delays within the debt cap catch up without losing steps');
  assert.equal(f.clock.shedStepCount, 0, 'debt within the 3-tick hard cap is carried, never discarded');
  assert.equal('dilation' in f.clock, false, 'legacy clock dilation is deleted');
  assert.ok(f.batches.every(batch => batch.steps <= 2), 'catch-up stays bounded to at most two steps per turn');
  assert.ok(f.timerDelays.some(delay => delay === 0), 'remaining whole-step debt gets a prompt yielded task');
  // Two bounded timers: the fixed-step clock and the stale-ACK watchdog. The
  // assertion still fails on timer-queue growth.
  assert.ok(f.maxPendingTimers() <= 2);
  assert.notEqual(injectedAtTick, null, 'input was injected while whole-step debt remained');
  const input = f.appliedCommands.find(row => row.command?.p?.d?.code === 'KeyW');
  assert.ok(input && input.tick <= injectedAtTick + 2 && input.debt > 0,
    'input interleaves on the yielded catch-up turn while debt is still draining');
  await f.pause();
  await f.releaseAcks();
  assert.deepEqual(f.seenEvents, Array.from({ length: f.generatedEvents() }, (_, i) => i + 1));
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('intrinsically overloaded worker carries bounded debt without growing a timer queue or claiming 60 Hz', async t => {
  const f = await fixture(t, { bodies: 4, stepCostMs: 39 });
  await f.until(1000);
  await f.until(2000);
  assert.ok(f.clock.stepCount < 70, '39 ms authoritative steps cannot become 60 Hz through scheduler accounting');
  // ONE WORLD CLOCK: sustained overload sheds excess debt past the 3-tick hard cap rather than
  // banking a backlog or running the deleted legacy dilation loop.
  assert.ok(f.clock.shedStepCount > 0, 'sustained overload sheds excess debt past the 3-tick cap');
  assert.equal('dilation' in f.clock, false, 'legacy clock dilation is deleted');
  assert.ok(f.clock.accumulator >= 0 && f.clock.accumulator <= 3 / 60 + 1e-12);
  assert.ok(f.batches.every(batch => batch.steps <= 2));
  assert.ok(f.maxPendingTimers() <= 2, 'clock timer plus stale-ACK watchdog, no queue growth');
  assert.equal(f.clock.backpressured, false, 'this fixture isolates clock overload from consumer pressure');
  await f.pause();
  await f.releaseAcks();
  assert.deepEqual(f.seenEvents, Array.from({ length: f.generatedEvents() }, (_, i) => i + 1));
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('pause discards whole old debt and resume does not charge the hidden wall interval', async t => {
  let paused = false;
  let pausedSteps = 0;
  const f = await fixture(t, { bodies: 4, stepCostMs: 3, wakeDelays: [1000 / 30],
    onWake: async ({ clock, lane, settle }) => {
      if (!paused && clock.accumulator >= 1 / 60) {
        paused = true;
        pausedSteps = clock.stepCount;
        lane.runner.setClockActive(false);
        await settle();
        assert.ok(clock.accumulator < 1 / 60);
      }
    },
  });
  await f.until(10000);
  assert.equal(paused, true, 'pause fired while whole-step debt was pending');
  assert.equal(f.clock.stepCount, pausedSteps);
  await f.resume();
  await f.until(10100);
  assert.ok(f.clock.stepCount - pausedSteps >= 5 && f.clock.stepCount - pausedSteps <= 7);
  assert.equal(f.clock.shedStepCount, 0, 'the hidden interval is excluded, not reported as overload');
  assert.ok(f.maxPendingTimers() <= 2, 'clock timer plus stale-ACK watchdog, no queue growth');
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

test('a late presentation gap is observable without discarding owed simulation time', async t => {
  const f = await fixture(t, { bodies: 4 });
  await f.releaseAcks();
  f.lane.runner.heartbeat();
  await f.until(100);
  f.send({ kind: 'laneHeartbeat', sentAtMs: 1100, clockKind: 'performance' });

  f.skip(1900);
  assert.equal(await f.stepTimer(), true);
  const anchorBefore = f.clock.anchorMs;
  const owedBefore = f.clock.owedTicks;
  const shedBefore = f.clock.shedStepCount;
  assert.ok(shedBefore > 0, 'the ordinary debt cap handled the late worker turn');

  f.send({ kind: 'laneHeartbeat', sentAtMs: 2200, clockKind: 'performance' });
  assert.equal(f.clock.heartbeatSilences, 1);
  assert.equal(f.clock.heartbeatSilenceMs, 100);
  assert.equal(f.clock.anchorMs, anchorBefore, 'observation cannot reset simulation time');
  assert.equal(f.clock.owedTicks, owedBefore);
  assert.equal(f.clock.shedStepCount, shedBefore);
  await f.until(f.now() - 1000 + 100);
  assert.ok(f.lane.getDiagnostics().workerClockLastDiagnostics.heartbeatSilences >= 1);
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
