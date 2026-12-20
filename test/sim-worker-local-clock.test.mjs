import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

import scenario47a from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SIM_DT } from '../src/core/clock.js';
import { createRenderTable, createRenderTableReader } from '../src/core/renderTable.js';
import { createLiveFlightStep } from '../src/runtime/liveFlightStep.js';
import {
  TELEKINESIS_TIME_SOURCE, TELEKINESIS_SCALE, TELEKINESIS_EASE_IN_MS, TELEKINESIS_EASE_OUT_MS,
} from '../src/data/telekinesis.js';
import { createTimeEffects, readLocalTimeEffectsSnapshot, readTimeEffectScale } from '../src/core/timeEffects.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../src/runtime/combatDrawPacket.js';
import { laneDomEvent } from '../src/core/simLaneCommands.js';
import { createSimLaneJournal } from '../src/core/simLaneJournal.js';
import { createSimEventRingBuffer, SimEventRingConsumer, EVENT_KIND } from '../src/core/simEventRing.js';
import { LEAN_RECORD, restoreLeanPayload } from '../src/core/simGameplayFactChannel.js';
import { drainSimCommandEnvelopes } from '../src/sim/runtime/simCommandChannel.js';

function waitFor(predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (predicate()) { resolve(); return; }
      if (Date.now() >= deadline) {
        reject(new Error('timed out waiting for worker-local clock condition'));
        return;
      }
      setTimeout(poll, 5);
    };
    poll();
  });
}

function makeFixture(t, { helpers, sab = false, onInputCommandSnapshot } = {}) {
  const posts = [];
  let receive = null;
  const bus = createBus();
  const state = {
    entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } },
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1,
  };
  const lane = createSimLaneRuntime({
    state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab },
    // Explicit local mode exercises the browser protocol with a deterministic
    // channel while the default injected/manual path remains directive-driven.
    clockMode: 'worker-local',
    onInputCommandSnapshot,
    channelFactory: () => ({
      post(msg) { posts.push(msg); },
      onMessage(handler) { receive = handler; },
      terminate() {},
    }),
    helpers,
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false } });
  return { lane, posts, state, receive, bus };
}

test('worker-local shared transport keeps input bursts in order', t => {
  const f = makeFixture(t, { sab: true });
  f.state.mode = 'flight';
  f.lane.runner.setClockActive(true);
  for (const code of ['KeyW', 'KeyD', 'KeyJ', 'KeyJ', 'KeyD', 'KeyW']) {
    laneDomEvent({ type: 'keydown', code });
  }
  assert.equal(f.lane.runner.isClosed(), false);
  assert.deepEqual(f.posts.filter(message => message.kind === 'clockCommand')
    .flatMap(message => message.commands.filter(command => command.p?.d?.type === 'keydown')
      .map(command => command.p.d.code)),
  ['KeyW', 'KeyD', 'KeyJ', 'KeyJ', 'KeyD', 'KeyW']);
});

function makeWatchdogFixture(t) {
  let clock = 0;
  const performanceDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    value: { now: () => clock },
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Register restoration before makeFixture registers lane teardown so the
  // lane can still use the mocked clock while its close path runs.
  t.after(() => {
    if (performanceDescriptor) Object.defineProperty(globalThis, 'performance', performanceDescriptor);
    else delete globalThis.performance;
  });
  const fixture = makeFixture(t);
  fixture.state.mode = 'flight';
  return {
    ...fixture,
    advanceWall(ms) { clock += ms; },
    dispatch(ms = 100) {
      clock += ms;
      t.mock.timers.tick(ms);
    },
  };
}

test('ready and tick own their columns while live births, visuals and retirements survive scratch reuse', async t => {
  const previousSelf = globalThis.self;
  const posts = [];
  const sent = [];
  globalThis.self = { postMessage(message, transfer = []) {
    const pack = message.initRebuild?.pack ?? message.pack;
    if (pack?.count) sent.push(pack);
    posts.push(structuredClone(message, { transfer }));
  } };
  let worker;
  t.after(async () => {
    if (worker?.simulation) await worker.dispatchDirective({ kind: 'shutdown' });
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });
  // The title normally starts empty. Give this worker a populated world
  // before its first rebuild, keeping the production journal and both send paths.
  const url = new URL('../src/core/wholeSimBrowserWorker.js?journal', import.meta.url);
  const hook = registerHooks({ load(id, context, next) {
    const loaded = next(id, context);
    if (id === url.href) return { ...loaded, source: Buffer.from(loaded.source).toString()
      .replace('laneSimulationService.js', 'laneSimulationService.js?journal')
      + '\nexport { dispatchDirective, simulation, lean };' };
    if (!id.endsWith('/laneSimulationService.js?journal')) return loaded;
    return { ...loaded, source: Buffer.from(loaded.source).toString().replace(
      'const initRebuild = rebuildJournalIfNeeded();', `
      runtime.spawn({ type: 'asteroid', pos: { x: 34, z: 11 } });
      runtime.spawn({ type: 'asteroid', pos: { x: 71, z: 12 } });
      runtime.getHelpers().requestPresentationRebuild('populated-world');
      const initRebuild = rebuildJournalIfNeeded();`) };
  } });
  try { worker = await import(url.href); } finally { hook.deregister(); }
  const send = async data => {
    await worker.dispatchDirective(data);
    assert.equal(posts.find(p => p.kind === 'error')?.message, undefined);
    return posts.at(-1);
  };
  const buffer = createSimEventRingBuffer({ capacity: 1024 });
  const consumer = new SimEventRingConsumer(buffer);
  const ready = await send({ kind: 'init', clockMode: 'worker-local', eventRing: buffer, seed: 4242,
    scenarioContract: structuredClone(scenario47a) });
  const { runtime, state, journal } = worker.simulation.host;
  const helpers = runtime.getHelpers();
  const rebuild = ready.initRebuild;
  const page = createSimLaneJournal();
  assert.equal(page.applyRebuildPack(rebuild), true);
  assert.deepEqual(rebuild.spawnInfos.map(info => info.entityId), rebuild.pack.spawnEntityIds);
  const visit = page.visitRangeSteps(rebuild.start, rebuild.end, {}, () => {}, 1);
  assert.equal(visit.next().done, false);
  const next = runtime.spawn({ type: 'asteroid', pos: { x: 98, z: 41 } });
  helpers.requestPresentationRebuild('replacement');
  const tick = await send({ kind: 'tick', tick: 1, steps: 0, commands: [], ackJournalEnd: rebuild.end });
  assert.equal(tick.kind, 'tickDone');
  assert.equal(tick.journalFullRebuild, true);
  assert.equal(page.applyRebuildPack({ start: tick.journalStart, end: tick.journalEnd, pack: tick.pack }), true);
  assert.throws(() => visit.next(), /not retained/);
  assert.equal(page.hasRange(rebuild.start, rebuild.end), false);
  assert.equal(page.getDiagnostics().retainedSegments, 1);
  assert.equal(sent.length, 2);
  for (const [i, { pack, spawnInfos }] of [rebuild, tick].entries()) {
    assert.equal(pack.count, i + 2);
    assert.deepEqual(spawnInfos.map(info => info.entityId), pack.spawnEntityIds);
    for (const key of ['scalars', 'kinds', 'typeIndex']) {
      assert.equal(sent[i][key].buffer.byteLength, 0, key + ' transferred');
      assert.equal(pack[key].buffer.byteLength, pack.count * ({ scalars: 144, kinds: 1, typeIndex: 2 })[key]);
    }
    for (let j = 0; j < pack.count; j++) {
      assert.equal(pack.scalars[j * 18 + 1], pack.start + j + 1);
      assert.equal(pack.scalars[j * 18 + 2], spawnInfos[j].entityId);
      assert.equal(pack.scalars[j * 18 + 5], spawnInfos[j].x);
    }
  }
  page.discardThrough(tick.journalEnd);
  assert.equal(page.getPendingCount(), 0);
  const retired = rebuild.spawnInfos[0].entityId;
  const generation = journal.getActiveGeneration(retired);
  const born = runtime.spawn({ type: 'ship', pos: { x: 22, z: 5 } });
  state.playerId = next.id;
  helpers.markEntityVisualChanged(next);
  helpers.removeEntity(retired, { immediate: true });
  const live = await send({ kind: 'clockCommand', commandSequence: 1, commands: [] });
  assert.equal(live.kind, 'leanDurable');
  assert.ok(live.spill?.count > 0 && live.spill.firstSeq > 0,
    JSON.stringify({ ring: ready.leanTransport, first: live.spill?.firstSeq, count: live.spill?.count, end: live.ringSeqEnd }));
  assert.equal('pack' in live, false);
  const scratch = worker.lean.publisher.journalScratch;
  const original = scratch.scalars;
  runtime.spawn({ type: 'asteroid', pos: { x: 77, z: 88 } });
  const later = await send({ kind: 'clockCommand', commandSequence: 2, commands: [] });
  assert.equal(scratch.scalars, original);
  assert.equal(later.ringSeqStart, live.ringSeqEnd);
  assert.equal(journal.hasRange(tick.journalEnd, tick.journalEnd + 3), false, 'worker released the published range');
  for (const message of [live, later]) if (message.spill) consumer.acceptSpill(message.spill);
  const records = consumer.drainAll();
  assert.deepEqual(records.map(r => r.seq), Array.from({ length: later.ringSeqEnd }, (_, i) => i));
  const births = records.slice(0, live.ringSeqEnd).filter(r => r.kind === EVENT_KIND.SPAWN)
    .map(r => restoreLeanPayload(r.payload));
  assert.deepEqual(births.map(r => [r.payload.entityId, r.payload.x, r.envelope.jg]),
    [[born.id, 22, journal.getActiveGeneration(born.id)], [next.id, 98, null]]);
  const retirement = records.filter(r => r.type === LEAN_RECORD.RETIRED);
  assert.deepEqual(retirement.map(r => [r.payload.ids, r.payload.generations]), [[[retired], [generation]]]);
  assert.deepEqual(records.filter(r => r.type === LEAN_RECORD.VISUAL).map(r => r.payload.ids), [[next.id]]);
});

// Drive the worker's own handlers at controlled wake times. Only the world
// step is synthetic so the same three ships stay in range across both runs.
for (const transfer of [false, true]) test(`worker-local ${transfer ? 'transfer' : 'shared'} pace and deadlines follow committed flight`, async t => {
  const previousSelf = globalThis.self;
  const previousPerformance = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  const table = transfer ? null : createRenderTable({ capacity: 8 });
  const reader = createRenderTableReader(table, { transfer });
  const posts = [];
  globalThis.self = { postMessage: msg => posts.push(msg) };
  t.after(() => {
    Object.defineProperty(globalThis, 'performance', previousPerformance);
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });
  const url = new URL('../src/core/wholeSimBrowserWorker.js?pace-' + transfer, import.meta.url);
  const hook = registerHooks({ load(id, context, next) {
    const loaded = next(id, context);
    if (id !== url.href) return loaded;
    return { ...loaded, source: Buffer.from(loaded.source).toString() + `
      export { dispatchDirective, cancelLocalClockWake, runLocalClockTick, publishCombatDraw };
      export const host = new Proxy({}, {
        get(_, prop) { return simulation?.host?.[prop]; },
        set(_, prop, value) { if (simulation?.host) simulation.host[prop] = value; return true; },
      });
      export const effectiveTimeScale = () => simulation?.effectiveTimeScale();
    ` };
  } });
  let worker;
  try { worker = await import(url.href); } finally { hook.deregister(); }
  const page = {};
  const effects = createTimeEffects(page);
  const send = async msg => {
    await worker.dispatchDirective({ lifecycleGeneration: 0, timeEffectsSnapshot: readLocalTimeEffectsSnapshot(page), ...msg });
    worker.cancelLocalClockWake();
    assert.equal(posts.find(p => p.kind === 'error')?.message, undefined);
  };
  await send({ kind: 'init', profile: 'production', seed: 4242, clockMode: 'worker-local',
    timeScale: 1, renderTable: table, combatDrawTransport: transfer ? 'transfer' : 'shared',
    scenarioContract: structuredClone(scenario47a) });
  try {
    const { host } = worker;
    const { state } = host;
    const origin = performance.timeOrigin;
    let now = 1000, scans = 0;
    Object.defineProperty(globalThis, 'performance', { configurable: true, value: { timeOrigin: origin, now: () => now } });
    const ships = [1, 2, 3, 4].map(id => ({ id, type: 'ship', alive: true, team: id === 1 ? 0 : 1,
      pos: { x: (id - 1) * 300, z: 0 }, data: { encounter: true } }));
    state.mode = 'flight';
    state.playerId = 1;
    for (const ship of ships) state.entities.set(ship.id, ship);
    state.entityIndex.shipLike = { [Symbol.iterator]() { scans++; return ships.values(); } };
    const startTick = state.tick;
    let stepCalls = 0, freezeAtCall = -1;
    host.liveStep = createLiveFlightStep({
      step(dt) {
        stepCalls++;
        if (stepCalls === freezeAtCall) return 'keepalive';
        state.tick++; state.simTime += dt; return 'gameplay';
      },
      currentTick: () => state.tick, nativeCompleted: () => true,
      publish: commits => worker.publishCombatDraw(state, commits),
    });
    // Transfer-mode ack control for the lost-ack regression below: 'ack'
    // is the ordinary one-transfer-per-ack cadence, 'drop-next' accepts one
    // transfer and loses its ack, 'hold' accepts without acking.
    let poseAckMode = 'ack';
    let lastPoseSequence = 0;
    let lastPoseBuffer = null;
    let droppedPoseSequence = 0;
    let droppedPoseBuffer = null;
    const wake = async ms => {
      now += ms;
      await worker.runLocalClockTick();
      for (const msg of posts.splice(0)) {
        if (msg.kind !== 'poseTable') continue;
        assert.ok(reader.acceptTransfer(msg.buffer));
        assert.equal(msg.sequence, lastPoseSequence + 1, 'pose transfers post once per sequence, no duplicates');
        lastPoseSequence = msg.sequence;
        lastPoseBuffer = msg.buffer;
        if (poseAckMode === 'hold') continue;
        if (poseAckMode === 'drop-next') {
          poseAckMode = 'ack';
          droppedPoseSequence = msg.sequence;
          droppedPoseBuffer = msg.buffer;
          continue;
        }
        self.onmessage({ data: { kind: 'poseTableAck', sequence: msg.sequence, buffer: msg.buffer } });
      }
      worker.effectiveTimeScale();
      worker.effectiveTimeScale();
      assert.equal(scans, state.tick - startTick, 'one crowd scan per commit including catch-up, none per query');
      return reader.latest().slot;
    };
    await send({ kind: 'clockControl', active: true });
    assert.equal(await wake(5), null);
    const close = (actual, expected, tolerance = 1e-7) =>
      assert.ok(Math.abs(actual - expected) < tolerance, `${actual} vs ${expected}`);
    const settle = async target => {
      const until = now + 500;
      let last = reader.latest().slot?.deadlineMs;
      while (now < until) {
        const slot = await wake(5);
        if (!slot || slot.deadlineMs === last) continue;
        if (last) close(slot.deadlineMs - last, SIM_DT * 1000 / slot.rate, 0.001);
        last = slot.deadlineMs;
        if (Math.abs(slot.rate - target) < 1e-8) return;
      }
      assert.fail(`no settled ${target} tick within 500 ms`);
    };
    await settle(0.88);
    ships[3].pos.x = 901;
    await settle(1);
    ships[3].pos.x = 900;
    await settle(0.88);

    effects.set(TELEKINESIS_TIME_SOURCE, { scale: TELEKINESIS_SCALE,
      easeMs: TELEKINESIS_EASE_IN_MS, releaseEaseMs: TELEKINESIS_EASE_OUT_MS });
    await send({ kind: 'clockCommand', commands: [] });
    for (let i = 0; i < 90; i++) await wake(10);
    const slow = await wake(560);
    close(slow.rate, 0.03);
    const before = slow.tick;
    await send({ kind: 'clockCommand', commands: [{ t: 'dom', seq: 1, p: { d: { type: 'mouseup', button: 0 } } }] });
    const early = await wake(0);
    assert.equal(early.tick, before + 1);
    close(early.deadlineMs, origin + now, 0.001);
    close(early.rate, 0.03);
    assert.equal((await wake(500)).tick, before + 1, 'early credit was spent exactly once');
    assert.equal((await wake(56)).tick, before + 2);
    effects.clear(TELEKINESIS_TIME_SOURCE);
    await send({ kind: 'clockCommand', commands: [] });
    await settle(0.88);
    ships[3].pos.x = 901;
    await settle(1);

    // A frozen keepalive step in the middle of a turn still consumes its
    // scheduled slot: the next gameplay slot reads its own stamp, two
    // crossings after the previous slot, not the frozen step's stamp.
    freezeAtCall = stepCalls + 2;
    const frozenBefore = reader.latest().slot;
    await wake(70);
    assert.ok(stepCalls >= freezeAtCall + 1, 'the turn ran past the frozen step');
    const frozenPair = reader.bracket(frozenBefore.simTime + 1.5 * SIM_DT);
    assert.equal(frozenPair.slotA.tick, frozenBefore.tick + 1);
    assert.equal(frozenPair.slotB.tick, frozenBefore.tick + 2);
    const frozenSpacing = frozenPair.slotB.deadlineMs - frozenPair.slotA.deadlineMs;
    assert.ok(frozenSpacing > SIM_DT * 1000 * 1.5 && frozenSpacing < SIM_DT * 1000 * 2.5,
      `the slot after the frozen step reads its own stamp (spacing ${frozenSpacing}ms)`);
    freezeAtCall = -1;

    await send({ kind: 'clockControl', active: false });
    const paused = state.tick;
    await wake(800);
    assert.equal(state.tick, paused);
    await send({ kind: 'clockControl', active: true });
    const resumed = await wake(17);
    assert.equal(resumed.tick, paused + 1);
    const base = resumed.deadlineMs;
    await wake(250);
    // A work-budget yield can split the four steps across several tasks.
    for (let i = 0; i < 3 && state.tick < paused + 5; i++) await wake(0);
    assert.equal(state.tick, paused + 5);
    const newest = reader.latest().slot;
    close(newest.deadlineMs, base + 250, 0.001);
    for (let i = 0; i < 3; i++) {
      const pair = reader.bracket(newest.simTime - (i + 0.5) * SIM_DT);
      close(pair.slotB.deadlineMs - pair.slotA.deadlineMs, SIM_DT * 1000, 0.001);
      assert.equal(pair.slotB.tick, newest.tick - i);
    }

    if (transfer) {
      // Lost-ack recovery: accept one transfer, drop its ack, keep stepping.
      // Poses freeze inside the bounded budget (single-flight preserved, no
      // per-tick repost spam), then resume on a newest-suffix repost under a
      // fresh sequence; a stale ack must not clear the replacement flight.
      poseAckMode = 'drop-next';
      for (let i = 0; i < 50 && !droppedPoseSequence; i++) await wake(17);
      assert.ok(droppedPoseSequence > 0, 'a pose transfer posted whose ack could be dropped');
      const droppedTick = reader.latest().slot.tick;
      poseAckMode = 'hold';
      for (let i = 0; i < 3; i++) await wake(17);
      assert.equal(reader.latest().slot.tick, droppedTick,
        'poses stay frozen while the lost ack is inside its budget');
      assert.equal(lastPoseSequence, droppedPoseSequence,
        'no repost before the bounded step budget expires');
      for (let i = 0; i < 400 && lastPoseSequence <= droppedPoseSequence; i++) await wake(17);
      assert.ok(lastPoseSequence > droppedPoseSequence,
        'poses resume within the bounded step budget after a lost ack');
      assert.ok(reader.latest().slot.tick > droppedTick, 'reader advanced on the reposted suffix');
      assert.ok(state.tick - droppedTick <= 40,
        `recovery landed within budget (resumed ${state.tick - droppedTick} steps after the lost ack)`);
      self.onmessage({ data: { kind: 'poseTableAck', sequence: droppedPoseSequence, buffer: droppedPoseBuffer } });
      const heldSequence = lastPoseSequence;
      for (let i = 0; i < 3; i++) await wake(17);
      assert.equal(lastPoseSequence, heldSequence, 'stale ack did not clear the replacement flight');
      poseAckMode = 'ack';
      self.onmessage({ data: { kind: 'poseTableAck', sequence: heldSequence, buffer: lastPoseBuffer } });
      for (let i = 0; i < 10; i++) await wake(17);
      assert.ok(lastPoseSequence > heldSequence, 'normal ack cadence resumed after recovery');
    }
  } finally {
    await worker.dispatchDirective({ kind: 'shutdown' });
  }
});

test('worker-local deadline scheduling keeps cadence across async tick work', async () => {
  const hadSelf = Object.prototype.hasOwnProperty.call(globalThis, 'self');
  const previousSelf = globalThis.self;
  globalThis.self = { postMessage() {} };
  try {
    const worker = await import(`../src/core/wholeSimBrowserWorker.js?clock-deadline-${Date.now()}`);
    const interval = 1000 / 60;
    let now = 0;
    let deadline = worker.nextLocalClockDeadline(0, now, interval);
    const timers = [];
    const arm = () => {
      deadline = worker.nextLocalClockDeadline(deadline, now, interval);
      timers.push({ at: now + Math.max(0, deadline - now) });
    };

    // The first deadline is one fixed step from activation. Firing it advances
    // the next deadline before the authoritative async work begins.
    assert.ok(Math.abs(deadline - interval) < 1e-9);
    now = deadline;
    deadline = worker.nextLocalClockDeadline(deadline, now, interval);
    assert.ok(Math.abs(deadline - interval * 2) < 1e-9);

    // Model the measured ~9.5 ms host tick. The next wake is the remaining
    // portion of the fixed interval, rather than another full 16.67 ms after
    // the tick completes.
    now += 9.5;
    arm();
    assert.ok(timers.at(-1).at - now < interval / 2,
      'work duration must shorten the next timer delay');
    assert.ok(Math.abs(timers.at(-1).at - interval * 2) < 1e-9);

    // A delayed callback skips missed deadlines once, preserving the bounded
    // hitch/shedding policy instead of creating a zero-delay timer spin.
    now = 100;
    deadline = worker.nextLocalClockDeadline(deadline, now, interval);
    assert.ok(deadline > now);
    assert.ok(deadline - now <= interval + 1e-9);
  } finally {
    if (hadSelf) globalThis.self = previousSelf;
    else delete globalThis.self;
  }
});



test('a production transferable worker acknowledges its combat packet schema at boot', async () => {
  const previousSelf = globalThis.self;
  const replies = [];
  globalThis.self = { postMessage: reply => replies.push(reply) };
  const send = data => globalThis.self.onmessage({ data });
  try {
    await import(`../src/core/wholeSimBrowserWorker.js?combat-ready-${Date.now()}`);
    send({
      kind: 'init', seq: 'combat-ready', profile: 'production', clockMode: 'worker-local',
      combatDrawTransport: 'transfer', timeScale: 0, seed: 4242, settings: {},
      scenarioContract: structuredClone(scenario47a),
    });
    await waitFor(() => replies.some(reply => reply.seq === 'combat-ready'));
    const ready = replies.find(reply => reply.seq === 'combat-ready');
    assert.equal(ready.kind, 'ready', ready.message);
    assert.equal(ready.combatDrawPackets, COMBAT_DRAW_PACKET_SCHEMA);
  } finally {
    if (globalThis.self?.onmessage) {
      send({ kind: 'shutdown', seq: 'combat-ready-shutdown' });
      await waitFor(() => replies.some(reply => reply.seq === 'combat-ready-shutdown'));
    }
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  }
});



test('worker-local flight watches completed work even if the page was blocked', t => {
  const f = makeWatchdogFixture(t);
  f.lane.runner.setClockActive(true);
  laneDomEvent({ type: 'keydown', code: 'KeyW', key: 'w', repeat: false });
  assert.equal(f.lane.getDiagnostics().workerClockCommandInFlight, true);
  f.advanceWall(15000);
  f.dispatch(10000);
  assert.equal(f.lane.runner.isClosed(), false, 'a delayed timer cannot prove the worker is dead');
  const ping = f.posts.at(-1);
  assert.equal(ping.kind, 'lanePing');
  f.receive({ kind: 'lanePong', id: ping.id, progress: 0 });
  const diagnostics = f.lane.getDiagnostics();
  assert.equal(f.lane.runner.isClosed(), true);
  assert.match(diagnostics.error, /flight made no progress/);
  assert.equal(diagnostics.closeCauseMessage, diagnostics.error);
  assert.equal(diagnostics.closeCauseSite, diagnostics.errorSite);
  assert.throws(() => f.lane.runner.stepOnce(), /flight made no progress/);
});

test('active worker-local commands wait for the next timer tick', { timeout: 60000 }, async () => {
  // This is the bounded queue contract for the next worker-clock repair. An
  // active presentation command must join the next real fixed-step tick; it
  // must not force a second zero-step whole-host pack on the worker chain.
  // The assertion is intentionally red until that source change lands.
  const hadSelf = Object.prototype.hasOwnProperty.call(globalThis, 'self');
  const previousSelf = globalThis.self;
  const workerReplies = [];
  const mainPosts = [];
  let receive = null;
  const workerSelf = {
    postMessage(message) {
      workerReplies.push(message);
      queueMicrotask(() => { if (receive) receive(message); });
    },
  };
  globalThis.self = workerSelf;
  let lane = null;
  try {
    await import(`../src/core/wholeSimBrowserWorker.js?active-command-queue-${Date.now()}`);
    const workerOnMessage = workerSelf.onmessage;
    assert.equal(typeof workerOnMessage, 'function');
    const state = createGameState(4242);
    state.timeScale = 0;
    lane = createSimLaneRuntime({
      state,
      registry: {},
      bus: createBus(),
      flags: { lane: 'worker', warnings: [], sab: false },
      clockMode: 'worker-local',
      helpers: {
        scenarioContract: structuredClone(scenario47a),
        scenarioContractPath: 'src/data/scenarios/47a.scenario.json',
        scenarioContractHash: 'active-command-queue-fixture',
        raycastToPlane(_ndc, hit) {
          hit.x = 42;
          hit.z = -7;
          return hit;
        },
      },
      channelFactory: () => ({
        post(message) {
          mainPosts.push(message);
          workerOnMessage({ data: message });
        },
        onMessage(handler) { receive = handler; },
        terminate() {},
      }),
    });
    await lane.readyPromise;
    const initialClockReplies = workerReplies.filter((reply) => reply.kind === 'clockTick').length;
    const generation = 1;
    workerOnMessage({ data: {
      kind: 'clockControl',
      seq: 'active-queue-control',
      active: true,
      generation,
      lifecycleGeneration: 0,
      timeScale: 1,
    } });
    workerOnMessage({ data: {
      kind: 'clockCommand',
      seq: 'active-queue-command',
      commandSequence: 1,
      commands: [{
        t: 'dom',
        seq: 1,
        p: { d: { type: 'cursorProjection', x: 42, z: -7 } },
      }],
      steps: 0,
      ackJournalEnd: 0,
      ackClockSequence: 0,
      generation,
      lifecycleGeneration: 0,
      timeScale: 1,
    } });
    // A microtask turn is enough for the forced command path to publish. The
    // worker timer is ~16.67 ms, so it cannot explain a reply in this window.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(
      workerReplies.filter((reply) => reply.kind === 'clockTick').length,
      initialClockReplies,
      'active commands are queued for the next timer tick instead of forcing a zero-step host tick',
    );
    workerOnMessage({ data: {
      kind: 'clockControl',
      seq: 'active-queue-stop',
      active: false,
      generation: generation + 1,
      lifecycleGeneration: 0,
      timeScale: 1,
    } });
    await new Promise((resolve) => setTimeout(resolve, 5));
  } finally {
    try { lane?.close(); } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (hadSelf) globalThis.self = previousSelf;
    else delete globalThis.self;
  }
});

test('TX01 local-clock worker applies camera/timeEffects without discarded receipts; default drain keeps them', async t => {
  const envelopes = [
    { t: 'camera', seq: 11, p: { zoom: 61, focusX: 7, focusZ: 9, tilt: 55 } },
    { t: 'timeEffects', seq: 12, p: { generation: 0, revision: 1, requests: { 'tx01:slow': { scale: 0.25 } } } },
  ];

  // Default drain (the explicit tick path) retains both acks and applied rows.
  const defaultState = createGameState(4242);
  const defaultDrain = drainSimCommandEnvelopes(structuredClone(envelopes), { state: defaultState });
  assert.deepEqual(defaultDrain.commandAcks, [
    { t: 'camera', ok: true },
    { t: 'timeEffects', ok: true },
  ]);
  assert.deepEqual(defaultDrain.applied, [
    { seq: 11, t: 'camera' },
    { seq: 12, t: 'timeEffects' },
  ]);
  assert.equal(defaultState.camera.zoom, 61);
  assert.equal(readTimeEffectScale(defaultState, 'tx01:slow'), 0.25);

  // Local-clock drain applies the same envelopes but allocates no receipts.
  const localState = createGameState(4242);
  const localDrain = drainSimCommandEnvelopes(structuredClone(envelopes), { state: localState, localClock: true });
  assert.deepEqual(localDrain.commandAcks, []);
  assert.deepEqual(localDrain.applied, []);
  assert.equal(localState.camera.zoom, 61);
  assert.equal(readTimeEffectScale(localState, 'tx01:slow'), 0.25);

  // The live worker-local fixture: a hand-only batch, then a mixed batch.
  const previousSelf = globalThis.self;
  const posts = [];
  globalThis.self = { postMessage: msg => posts.push(msg) };
  t.after(() => {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });
  const url = new URL(`../src/core/wholeSimBrowserWorker.js?tx01-${Date.now()}`, import.meta.url);
  const hook = registerHooks({ load(id, context, next) {
    const loaded = next(id, context);
    if (id !== url.href) return loaded;
    return { ...loaded, source: Buffer.from(loaded.source).toString() + `
      export { dispatchDirective, cancelLocalClockWake, simulation };
    ` };
  } });
  let worker;
  try { worker = await import(url.href); } finally { hook.deregister(); }
  const send = async msg => {
    const before = posts.length;
    await worker.dispatchDirective({ lifecycleGeneration: 0, ...msg });
    worker.cancelLocalClockWake();
    assert.equal(posts.find(p => p.kind === 'error')?.message, undefined);
    return posts.slice(before);
  };
  try {
    await send({ kind: 'init', profile: 'production', seed: 4242, clockMode: 'worker-local',
      timeScale: 1, scenarioContract: structuredClone(scenario47a) });
    const state = worker.simulation.host.state;

    const handPosts = await send({ kind: 'clockCommand', commandSequence: 1, commands: envelopes });
    assert.equal(state.camera.zoom, 61, 'hand-only camera envelope applied');
    assert.equal(state.camera.focusX, 7);
    assert.equal(readTimeEffectScale(state, 'tx01:slow'), 0.25, 'hand-only timeEffects envelope applied');
    const handDurables = handPosts.filter(m => m.kind === 'leanDurable');
    assert.equal(handDurables.length, 1, 'hand-only forced turn settles once on the durable channel');
    assert.deepEqual(handDurables.flatMap(m => m.commandAcks || []), [],
      'no camera/timeEffects acks are allocated onto the durable reply');
    assert.equal(handDurables.at(-1).commandSequence, 1);

    const mixedPosts = await send({ kind: 'clockCommand', commandSequence: 2, commands: [
      { t: 'timeEffects', seq: 21, p: { generation: 0, revision: 2, requests: { 'tx01:slow': { scale: 0.5 } } } },
      { t: 'camera', seq: 22, p: { zoom: 62, focusX: 8 } },
      { t: 'settings', seq: 23, p: { path: 'settings.ui.tx01A', value: 1 } },
      { t: 'nav', seq: 24, p: { waypoint: { x: 3, z: 4 } } },
      { t: 'settings', seq: 25, p: { path: 'settings.ui.tx01B', value: 2 } },
    ] });
    assert.equal(readTimeEffectScale(state, 'tx01:slow'), 0.5, 'mixed timeEffects envelope applied in order');
    assert.equal(state.camera.zoom, 62, 'mixed camera envelope applied in order');
    assert.equal(state.settings.ui.tx01A, 1);
    assert.deepEqual(state.nav.waypoint, { x: 3, z: 4 });
    assert.equal(state.settings.ui.tx01B, 2);
    const mixedDurables = mixedPosts.filter(m => m.kind === 'leanDurable');
    assert.equal(mixedDurables.length, 1, 'mixed batch settles once');
    assert.deepEqual(mixedDurables.flatMap(m => m.commandAcks || []), [{ t: 'nav', ok: true }],
      'durable nav ack retained; camera/timeEffects receipts never allocated');
    assert.deepEqual(mixedDurables.flatMap(m => m.settingsAcks || []).map(a => [a.path, a.ok]),
      [['settings.ui.tx01A', true], ['settings.ui.tx01B', true]],
      'durable settings acks retained in wire order');
    assert.equal(mixedDurables.at(-1).commandSequence, 2);
  } finally {
    await worker.dispatchDirective({ kind: 'shutdown' }).catch(() => {});
  }
});


